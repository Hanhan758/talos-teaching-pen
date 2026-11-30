// 嵌在 DeepSeek Harness 里时，宿主只允许它自己的主页面用麦克风，嵌入的画板页面会被拒绝。
// 这时由插件在宿主主页面录音，经 postMessage 把原始采样传进来；这里按普通麦克风流一样切块。
import type { MicStream } from "./mic-stream";
import { createChunker } from "./pcm";

export const MIC_BRIDGE = {
  start: "tp-mic-start",
  stop: "tp-mic-stop",
  started: "tp-mic-started",
  audio: "tp-mic-audio",
  error: "tp-mic-error",
} as const;

export interface BridgeWindow {
  parent: { postMessage(message: unknown, targetOrigin: string): void };
  addEventListener(type: "message", fn: (ev: MessageEvent) => void): void;
  removeEventListener(type: "message", fn: (ev: MessageEvent) => void): void;
}

/** 页面是否由 Harness 插件嵌入（插件给 iframe 地址加 ?host=dsh） */
export function embeddedInHarness(search: string, framed: boolean): boolean {
  return framed && new URLSearchParams(search).get("host") === "dsh";
}

export function openParentMic(onChunk: (pcm: Int16Array) => void, win: BridgeWindow, timeoutMs = 15_000): Promise<MicStream> {
  return new Promise((resolve, reject) => {
    let chunker: ReturnType<typeof createChunker> | null = null;
    let rate = 0;
    let settled = false;
    let stopped = false;
    const stop = () => {
      if (stopped) return;
      stopped = true;
      win.removeEventListener("message", onMessage);
      clearTimeout(timer);
      win.parent.postMessage({ type: MIC_BRIDGE.stop }, "*");
    };
    const fail = (message: string) => {
      stop();
      if (!settled) {
        settled = true;
        reject(new Error(message));
      }
    };
    function onMessage(ev: MessageEvent) {
      // 只认宿主页面发来的消息
      if (ev.source !== win.parent) return;
      const data = ev.data as { type?: string; sampleRate?: number; samples?: Float32Array; message?: string } | null;
      if (!data || typeof data.type !== "string") return;
      if (data.type === MIC_BRIDGE.started && !settled) {
        settled = true;
        clearTimeout(timer);
        resolve({ stop });
      } else if (data.type === MIC_BRIDGE.error) {
        fail(data.message || "宿主不允许使用麦克风");
      } else if (data.type === MIC_BRIDGE.audio && settled && !stopped && data.samples instanceof Float32Array && data.sampleRate) {
        if (data.sampleRate !== rate) {
          rate = data.sampleRate;
          chunker = createChunker(rate, 100, onChunk);
        }
        chunker!.push(data.samples);
      }
    }
    const timer = setTimeout(() => fail("宿主没有回应麦克风请求（插件可能需要更新）"), timeoutMs);
    win.addEventListener("message", onMessage);
    win.parent.postMessage({ type: MIC_BRIDGE.start }, "*");
  });
}
