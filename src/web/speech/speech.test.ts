import { embeddedInHarness, MIC_BRIDGE, openParentMic } from "./parent-mic";
import { createChunker, downsampleToInt16 } from "./pcm";
import { socketUrl, startServerWakeListener, type SocketLike } from "./server-speech";
import { commandAfterWakeWord } from "./web-speech";

describe("唤醒词", () => {
  it("取出唤醒词后的指令，去掉句末标点，认同音字", () => {
    expect(commandAfterWakeWord("画板，画一匹马。")).toBe("画一匹马");
    expect(commandAfterWakeWord("嗯画版画个圆！")).toBe("画个圆");
    expect(commandAfterWakeWord("画板画板 新开一页")).toBe("新开一页");
    expect(commandAfterWakeWord("画板。")).toBeNull();
    expect(commandAfterWakeWord("今天讲注意力")).toBeNull();
  });
});

describe("PCM 处理", () => {
  it("48k 降到 16k 并量化", () => {
    const out = downsampleToInt16(Float32Array.from([1, 1, 1, -1, -1, -1, 0.5, 0.5, 0.5, 2, 2, 2]), 48_000);
    expect(Array.from(out)).toEqual([32767, -32768, 16384, 32767]);
    expect(downsampleToInt16(new Float32Array(2), 16_000)).toHaveLength(2);
    expect(() => downsampleToInt16(new Float32Array(2), 8000)).toThrow();
  });

  it("攒够 100ms 再发，不丢样本（44.1k 非整数倍）", () => {
    const sent: Int16Array[] = [];
    const chunker = createChunker(44_100, 100, (p) => sent.push(p));
    for (let i = 0; i < 100; i++) chunker.push(new Float32Array(128).fill(0.1));
    const total = sent.reduce((n, p) => n + p.length, 0);
    expect(sent.length).toBeGreaterThan(1);
    expect(Math.abs(total - (12_800 * 16_000) / 44_100)).toBeLessThan(1600 + 2);
    expect(sent[0][0]).toBe(Math.round(0.1 * 0x7fff));
  });
});

describe("后端语音监听", () => {
  function fakeSocket() {
    const sent: unknown[] = [];
    const s: SocketLike & { sent: unknown[] } = {
      binaryType: "blob", readyState: 0, sent,
      send: (d) => void sent.push(d),
      close() {
        this.readyState = 3;
      },
      onopen: null, onmessage: null, onclose: null, onerror: null,
    };
    return s;
  }
  const log: string[] = [];
  const handlers = {
    onCommand: (c: string) => log.push(`cmd:${c}`),
    onHeard: (t: string, f: boolean) => log.push(`${f ? "heard" : "hearing"}:${t}`),
    onError: (m: string) => log.push(`err:${m}`),
    onState: (s: string) => log.push(`state:${s}`),
  };
  beforeEach(() => (log.length = 0));

  it("地址随页面协议", () => {
    expect(socketUrl({ protocol: "http:", host: "127.0.0.1:5334" })).toBe("ws://127.0.0.1:5334/api/speech/stream");
    expect(socketUrl({ protocol: "https:", host: "x" })).toBe("wss://x/api/speech/stream");
  });

  it("连上后开麦送音频，最终结果里有唤醒词才下指令，停止时关麦关连接", async () => {
    const socket = fakeSocket();
    let feed: ((p: Int16Array) => void) | null = null;
    let micStopped = 0;
    const listener = startServerWakeListener("ws://x", handlers, {
      openSocket: () => socket,
      openMic: async (cb) => ((feed = cb), { stop: () => void micStopped++ }),
    });
    expect(socket.binaryType).toBe("arraybuffer");
    socket.readyState = 1;
    socket.onopen!();
    await Promise.resolve();
    feed!(Int16Array.from([1, 2]));
    expect((socket.sent[0] as ArrayBuffer).byteLength).toBe(4);
    const msg = (e: unknown) => socket.onmessage!({ data: JSON.stringify(e) });
    msg({ type: "state", state: "listening" });
    msg({ type: "text", text: "画板画", final: false });
    msg({ type: "text", text: "画板，画一匹马。", final: true });
    msg({ type: "text", text: "随便说说", final: true });
    msg({ type: "error", message: "额度不足" });
    socket.onmessage!({ data: "garbage" });
    listener.stop();
    listener.stop();
    expect(log).toEqual([
      "state:connecting", "state:listening", "hearing:画板画", "heard:画板，画一匹马。", "cmd:画一匹马", "heard:随便说说", "err:额度不足", "state:closed",
    ]);
    expect(socket.sent.at(-1)).toBe(JSON.stringify({ type: "stop" }));
    expect(micStopped).toBe(1);
  });

  it("麦克风打不开、连接出错都提示并收尾", async () => {
    const socket = fakeSocket();
    startServerWakeListener("ws://x", handlers, { openSocket: () => socket, openMic: async () => { throw new Error("拒绝授权"); } });
    socket.readyState = 1;
    socket.onopen!();
    await new Promise((r) => setTimeout(r, 0));
    expect(log).toContain("err:打不开麦克风：拒绝授权");
    expect(log.at(-1)).toBe("state:closed");

    log.length = 0;
    const broken = fakeSocket();
    startServerWakeListener("ws://x", handlers, { openSocket: () => broken, openMic: async () => ({ stop() {} }) });
    broken.onerror!();
    broken.onclose!();
    expect(log).toEqual(["state:connecting", "err:连不上本机后端的语音通道", "state:closed"]);

    const late = fakeSocket();
    let lateStopped = 0;
    let release: () => void = () => {};
    const l = startServerWakeListener("ws://x", handlers, {
      openSocket: () => late,
      openMic: () => new Promise((r) => (release = () => r({ stop: () => void lateStopped++ }))),
    });
    late.onopen!();
    l.stop();
    release();
    await new Promise((r) => setTimeout(r, 0));
    expect(lateStopped).toBe(1);
  });
});

describe("宿主代录麦克风", () => {
  function fakeHost() {
    const listeners = new Set<(ev: MessageEvent) => void>();
    const posted: unknown[] = [];
    const parent = { postMessage: (m: unknown) => void posted.push(m) };
    const win = {
      parent,
      addEventListener: (_t: "message", fn: (ev: MessageEvent) => void) => void listeners.add(fn),
      removeEventListener: (_t: "message", fn: (ev: MessageEvent) => void) => void listeners.delete(fn),
    };
    const reply = (data: unknown, source: unknown = parent) => listeners.forEach((fn) => fn({ data, source } as MessageEvent));
    return { win, posted, reply, listeners };
  }

  it("只在 Harness 嵌入时启用", () => {
    expect(embeddedInHarness("?host=dsh", true)).toBe(true);
    expect(embeddedInHarness("?host=dsh", false)).toBe(false);
    expect(embeddedInHarness("", true)).toBe(false);
  });

  it("请宿主开麦，收到的采样降到 16k 后成块交出，停止时通知宿主", async () => {
    const host = fakeHost();
    const chunks: Int16Array[] = [];
    const pending = openParentMic((p) => chunks.push(p), host.win);
    expect(host.posted).toEqual([{ type: MIC_BRIDGE.start }]);
    host.reply({ type: MIC_BRIDGE.audio, sampleRate: 48_000, samples: new Float32Array(4800) }); // 开始前的忽略
    host.reply({ type: MIC_BRIDGE.started }, {}); // 别的来源忽略
    host.reply(null);
    host.reply({ type: MIC_BRIDGE.started });
    const mic = await pending;
    host.reply({ type: MIC_BRIDGE.audio, sampleRate: 48_000, samples: new Float32Array(4800).fill(0.5) });
    host.reply({ type: MIC_BRIDGE.audio, sampleRate: 48_000, samples: [1, 2] });
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toHaveLength(1600);
    mic.stop();
    mic.stop();
    expect(host.posted.at(-1)).toEqual({ type: MIC_BRIDGE.stop });
    expect(host.listeners.size).toBe(0);
  });

  it("宿主拒绝或不回应时报错", async () => {
    const denied = fakeHost();
    const p = openParentMic(() => {}, denied.win);
    denied.reply({ type: MIC_BRIDGE.error, message: "Permission denied" });
    await expect(p).rejects.toThrow("Permission denied");
    const silent = fakeHost();
    await expect(openParentMic(() => {}, silent.win, 10)).rejects.toThrow(/没有回应/);
    expect(silent.posted.at(-1)).toEqual({ type: MIC_BRIDGE.stop });
  });
});
