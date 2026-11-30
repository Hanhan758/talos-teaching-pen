import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import WebSocket, { WebSocketServer } from "ws";
import { SPEECH_SOCKET_PATH } from "../../shared/speech";
import { createSecretSource } from "../credentials";
import { createOpenAITranscribeProvider } from "./openai-transcribe";
import { createQwenRealtimeProvider, resolveQwenUrl, type QwenRealtimeConfig } from "./qwen-realtime";
import { createSegmenter, encodeWav } from "./segmenter";
import { attachSpeechSocket, isLocalOrigin } from "./speech-socket";
import type { SpeechHandlers, SpeechProvider } from "./speech-provider";

const secrets = createSecretSource({ QWEN_KEY: "secret-k" }, async () => {
  throw new Error("no keychain");
});

function recorder() {
  const log: string[] = [];
  const handlers: SpeechHandlers = {
    state: (s) => log.push(`state:${s}`),
    text: (t, final) => log.push(`${final ? "final" : "partial"}:${t}`),
    error: (m) => log.push(`error:${m}`),
  };
  return { log, handlers };
}

const until = async (check: () => boolean, ms = 2000) => {
  const t0 = Date.now();
  while (!check()) {
    if (Date.now() - t0 > ms) throw new Error("等待超时");
    await new Promise((r) => setTimeout(r, 5));
  }
};

/** 静音 + 一段响声 + 静音 的 16k PCM */
function tone(ms: number, amp: number): Int16Array {
  const n = (16_000 * ms) / 1000;
  return Int16Array.from({ length: n }, (_, i) => Math.round(amp * Math.sin(i / 3)));
}
const joined = (...parts: Int16Array[]) => {
  const out = new Int16Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) (out.set(p, o), (o += p.length));
  return out;
};

describe("分句与 WAV", () => {
  it("按停顿切句，保留开口前一点，丢掉太短的噪声", () => {
    const seg = createSegmenter();
    const speech = joined(tone(400, 0), tone(600, 4000), tone(800, 0));
    const pushed = seg.push(speech.subarray(0, 9000));
    expect(pushed.started).toBe(true);
    const rest = seg.push(speech.subarray(9000));
    const all = [...pushed.segments, ...rest.segments];
    expect(all).toHaveLength(1);
    expect(all[0].length).toBeGreaterThan(16_000 * 0.6);
    expect(rest.speaking).toBe(false);
    const blip = createSegmenter();
    expect(blip.push(joined(tone(100, 4000), tone(800, 0))).segments).toHaveLength(0);
    const open = createSegmenter();
    open.push(tone(500, 4000));
    expect(open.flush()).toHaveLength(1);
    expect(open.flush()).toHaveLength(0);
    const long = createSegmenter({ maxSegmentMs: 1000 });
    expect(long.push(tone(2500, 4000)).segments.length).toBeGreaterThanOrEqual(2);
  });

  it("WAV 头", () => {
    const wav = encodeWav(Int16Array.from([1, -1]), 16_000);
    const view = new DataView(wav.buffer);
    expect(new TextDecoder().decode(wav.slice(0, 4))).toBe("RIFF");
    expect(view.getUint32(24, true)).toBe(16_000);
    expect(view.getUint32(40, true)).toBe(4);
    expect(view.getInt16(46, true)).toBe(-1);
  });
});

describe("千问 Realtime（屈原协议）", () => {
  const base: QwenRealtimeConfig = { transcriptionModel: "qwen3-asr-flash-realtime", useQuyuanSettings: false, connectTimeoutMs: 2000 };
  const quyuan = async () => ({ workspaceId: "ws1", region: "cn-beijing", model: "qwen3.5-omni-flash-realtime" });

  it("按屈原设置拼地址", async () => {
    await expect(resolveQwenUrl({ ...base, useQuyuanSettings: true }, quyuan)).resolves.toBe(
      "wss://ws1.cn-beijing.maas.aliyuncs.com/api-ws/v1/realtime?model=qwen3.5-omni-flash-realtime",
    );
    await expect(resolveQwenUrl({ ...base, url: "wss://x/y" }, quyuan)).resolves.toBe("wss://x/y");
    await expect(resolveQwenUrl({ ...base, workspaceId: "w", region: "cn-hangzhou", model: "m" }, quyuan)).resolves.toContain("w.cn-hangzhou");
    await expect(resolveQwenUrl(base, quyuan)).rejects.toThrow(/workspaceId/);
  });

  let wss: WebSocketServer;
  let url: string;
  let received: Record<string, unknown>[];
  let auth: string | undefined;
  beforeEach(async () => {
    received = [];
    wss = new WebSocketServer({ port: 0, host: "127.0.0.1" });
    await new Promise((r) => wss.once("listening", r));
    url = `ws://127.0.0.1:${(wss.address() as AddressInfo).port}/rt`;
    wss.on("connection", (ws, req) => {
      auth = req.headers.authorization;
      ws.on("message", (d) => {
        const msg = JSON.parse(String(d));
        received.push(msg);
        if (msg.type === "session.update") ws.send(JSON.stringify({ type: "session.updated" }));
        if (msg.type === "input_audio_buffer.append" && received.filter((m) => m.type === "input_audio_buffer.append").length === 2) {
          ws.send(JSON.stringify({ type: "input_audio_buffer.speech_started" }));
          ws.send(JSON.stringify({ type: "conversation.item.input_audio_transcription.delta", item_id: "a", delta: "画板" }));
          ws.send(JSON.stringify({ type: "conversation.item.input_audio_transcription.delta", item_id: "a", delta: "画马" }));
          ws.send(JSON.stringify({ type: "input_audio_buffer.speech_stopped" }));
          ws.send(JSON.stringify({ type: "conversation.item.input_audio_transcription.completed", item_id: "a", transcript: "画板，画一匹马。" }));
          ws.send(JSON.stringify({ type: "error", error: { message: "额度不足" } }));
        }
      });
      ws.send(JSON.stringify({ type: "session.created" }));
    });
  });
  afterEach(() => new Promise((r) => wss.close(r)));

  it("先发转写会话设置，连上前的音频缓存后按 base64 发出，转出部分与最终文字", async () => {
    const provider = createQwenRealtimeProvider({ ...base, url, apiKey: { env: "QWEN_KEY" }, headers: { "X-Test": "1" } }, { secrets, quyuanSettings: quyuan });
    expect(provider.id).toBe("qwen-realtime:qwen3-asr-flash-realtime");
    const { log, handlers } = recorder();
    const stream = provider.open(handlers);
    stream.pushAudio(Buffer.from([1, 2, 3, 4]));
    stream.pushAudio(Buffer.alloc(0));
    await until(() => log.includes("state:listening"));
    stream.pushAudio(Buffer.from([5, 6]));
    await until(() => log.some((l) => l.startsWith("error:")));
    expect(auth).toBe("Bearer secret-k");
    const update = received[0] as { type: string; session: { input_audio_transcription: { model: string }; turn_detection: { create_response: boolean } } };
    expect(update.type).toBe("session.update");
    expect(update.session.input_audio_transcription.model).toBe("qwen3-asr-flash-realtime");
    expect(update.session.turn_detection.create_response).toBe(false);
    expect(received.slice(1).map((m) => m.audio)).toEqual([Buffer.from([1, 2, 3, 4]).toString("base64"), Buffer.from([5, 6]).toString("base64")]);
    expect(log).toEqual([
      "state:connecting", "state:listening", "state:hearing", "partial:画板", "partial:画板画马", "state:transcribing",
      "final:画板，画一匹马。", "state:listening", "error:额度不足",
    ]);
    stream.close();
    stream.close();
    expect(log.at(-1)).toBe("state:closed");
    stream.pushAudio(Buffer.from([1]));
  });

  it("取不到密钥、连接超时、对方断开都报错并关闭", async () => {
    const noKey = recorder();
    createQwenRealtimeProvider({ ...base, url, apiKey: { env: "NOPE" } }, { secrets, quyuanSettings: quyuan }).open(noKey.handlers);
    await until(() => noKey.log.includes("state:closed"));
    expect(noKey.log[1]).toMatch(/NOPE/);

    const silent = new WebSocketServer({ port: 0, host: "127.0.0.1" });
    await new Promise((r) => silent.once("listening", r));
    const slow = recorder();
    createQwenRealtimeProvider({ ...base, url: `ws://127.0.0.1:${(silent.address() as AddressInfo).port}`, connectTimeoutMs: 50 }, { secrets, quyuanSettings: quyuan }).open(slow.handlers);
    await until(() => slow.log.includes("state:closed"));
    expect(slow.log.join()).toMatch(/超时/);

    const dropped = recorder();
    silent.on("connection", (ws) => ws.close());
    createQwenRealtimeProvider({ ...base, url: `ws://127.0.0.1:${(silent.address() as AddressInfo).port}` }, { secrets, quyuanSettings: quyuan }).open(dropped.handlers);
    await until(() => dropped.log.includes("state:closed"));
    expect(dropped.log.join()).toMatch(/断开/);
    await new Promise((r) => silent.close(r));
  });

  it("用屈原设置时默认用屈原模块的密钥", async () => {
    const asked: unknown[] = [];
    const spy = { get: async (spec: unknown) => (asked.push(spec), "k"), describe: () => "" };
    const { log, handlers } = recorder();
    const stream = createQwenRealtimeProvider({ ...base, url, useQuyuanSettings: true }, { secrets: spy, quyuanSettings: quyuan }).open(handlers);
    await until(() => log.includes("state:listening"));
    expect(asked).toEqual([{ quyuan: true }]);
    stream.close();
  });
});

describe("通用整段转写（OpenAI 兼容）", () => {
  it("每句发一次 multipart 请求，按顺序出最终文字", async () => {
    const calls: { url: string; auth: string | null; form: FormData }[] = [];
    let n = 0;
    const fakeFetch = async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), auth: new Headers(init?.headers).get("authorization"), form: init?.body as FormData });
      n++;
      if (n === 2) return new Response("busy", { status: 429 });
      return Response.json({ text: n === 1 ? " 画板，画个圆 " : "" });
    };
    const provider = createOpenAITranscribeProvider(
      { baseUrl: "https://asr.example/v1/", model: "whisper-1", language: "zh", prompt: "画板", apiKey: { env: "QWEN_KEY" }, timeoutMs: 1000 },
      { secrets, fetch: fakeFetch as never },
    );
    const { log, handlers } = recorder();
    const stream = provider.open(handlers);
    const utterance = Buffer.from(joined(tone(200, 0), tone(500, 4000), tone(800, 0)).buffer);
    stream.pushAudio(utterance);
    stream.pushAudio(utterance);
    stream.pushAudio(utterance);
    await until(() => calls.length === 3 && log.filter((l) => l === "state:listening").length === 4);
    expect(calls[0].url).toBe("https://asr.example/v1/audio/transcriptions");
    expect(calls[0].auth).toBe("Bearer secret-k");
    expect(calls[0].form.get("model")).toBe("whisper-1");
    expect(calls[0].form.get("prompt")).toBe("画板");
    expect(log).toContain("final:画板，画个圆");
    expect(log.some((l) => /429/.test(l))).toBe(true);
    stream.close();
    expect(log.at(-1)).toBe("state:closed");
    stream.pushAudio(utterance);
  });
});

describe("语音通道 /api/speech/stream", () => {
  let server: Server;
  let port: number;
  let provider: SpeechProvider | null;
  const pushed: number[] = [];
  let closedStreams = 0;

  beforeEach(async () => {
    pushed.length = 0;
    closedStreams = 0;
    provider = {
      id: "fake",
      open(h) {
        h.state("listening");
        return {
          pushAudio: (pcm) => {
            pushed.push(pcm.length);
            h.text("画板，画个圆", true);
            h.error("小问题");
          },
          close: () => void closedStreams++,
        };
      },
    };
    server = createServer((_req, res) => res.end());
    attachSpeechSocket(server, () => provider);
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    port = (server.address() as AddressInfo).port;
  });
  afterEach(() => new Promise((r) => server.close(r)));

  const open = (origin?: string, path = SPEECH_SOCKET_PATH) => new WebSocket(`ws://127.0.0.1:${port}${path}`, { headers: origin ? { origin } : {} });

  it("只认本机来源", () => {
    expect(isLocalOrigin(undefined)).toBe(true);
    expect(isLocalOrigin("http://127.0.0.1:5334")).toBe(true);
    expect(isLocalOrigin("http://localhost:5334")).toBe(true);
    expect(isLocalOrigin("https://evil.example")).toBe(false);
    expect(isLocalOrigin("not a url")).toBe(false);
  });

  it("音频转给识别服务，事件以 JSON 发回，stop 后关闭", async () => {
    const ws = open("http://127.0.0.1:5334");
    const events: Record<string, unknown>[] = [];
    ws.on("message", (d) => events.push(JSON.parse(String(d))));
    await new Promise((r) => ws.once("open", r));
    ws.send("not json");
    ws.send(Buffer.from([0, 1, 2, 3]));
    await until(() => events.length === 3);
    expect(events).toEqual([
      { type: "state", state: "listening", provider: "fake" },
      { type: "text", text: "画板，画个圆", final: true },
      { type: "error", message: "小问题" },
    ]);
    expect(pushed).toEqual([4]);
    ws.send(JSON.stringify({ type: "stop" }));
    await new Promise((r) => ws.once("close", r));
    await until(() => closedStreams === 1);
  });

  it("外来网页被拒；没配语音服务时说明原因", async () => {
    const evil = open("https://evil.example");
    await expect(new Promise((_, reject) => evil.once("error", reject))).rejects.toThrow(/403/);
    provider = null;
    const ws = open();
    const msg = await new Promise<string>((r) => ws.once("message", (d) => r(String(d))));
    expect(JSON.parse(msg).message).toMatch(/浏览器自带/);
  });
});
