// /api/speech/stream：浏览器麦克风音频经这里转给配置的识别服务。只接受本机页面的连接。
import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import WebSocket, { WebSocketServer } from "ws";
import { SPEECH_SOCKET_PATH, type SpeechServerEvent } from "../../shared/speech";
import type { SpeechProvider } from "./speech-provider";

const MAX_FRAME_BYTES = 64 * 1024;
const SILENT_CHECK_BYTES = 32_000 * 3;
const SILENT_PEAK = 60;

export function isLocalOrigin(origin: string | undefined): boolean {
  if (!origin) return true;
  try {
    const host = new URL(origin).hostname;
    return host === "127.0.0.1" || host === "localhost" || host === "[::1]" || host === "::1";
  } catch {
    return false;
  }
}

export function attachSpeechSocket(server: Server, getProvider: () => SpeechProvider | null, log: (m: string) => void = () => {}): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME_BYTES });
  server.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    if ((req.url ?? "").split("?")[0] !== SPEECH_SOCKET_PATH) return;
    if (!isLocalOrigin(req.headers.origin)) {
      socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => serve(ws));
  });

  function serve(ws: WebSocket) {
    const emit = (event: SpeechServerEvent) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(event));
    const provider = getProvider();
    if (!provider) {
      emit({ type: "error", message: "后端没有配置语音识别服务（当前是浏览器自带识别）" });
      ws.close();
      return;
    }
    log(`语音连接打开：${provider.id}`);
    let audioBytes = 0;
    let peak = 0;
    let warnedSilent = false;
    const stream = provider.open({
      state: (state) => emit({ type: "state", state, provider: provider.id }),
      text: (text, final) => {
        if (final) log(`识别到：${text}`);
        emit({ type: "text", text, final });
      },
      error: (message) => {
        log(`语音识别出错：${message}`);
        emit({ type: "error", message });
      },
    });
    ws.on("message", (data, isBinary) => {
      if (isBinary) {
        const pcm = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
        audioBytes += pcm.length;
        for (let i = 0; i + 1 < pcm.length; i += 2) peak = Math.max(peak, Math.abs(pcm.readInt16LE(i)));
        // 收了 3 秒还几乎没有声音：多半是麦克风选错或被静音，提醒一次
        if (!warnedSilent && audioBytes >= SILENT_CHECK_BYTES && peak < SILENT_PEAK) {
          warnedSilent = true;
          log(`麦克风几乎没有声音（最大音量 ${peak}）`);
          emit({ type: "error", message: "麦克风几乎没有声音：请检查系统设置里的输入设备和音量" });
        }
        return stream.pushAudio(pcm);
      }
      try {
        if (JSON.parse(String(data)).type === "stop") ws.close();
      } catch {
        // 忽略看不懂的文本帧
      }
    });
    ws.on("close", () => {
      stream.close();
      // 只记时长和最大音量，用来判断麦克风有没有真的送来声音；不记录内容
      log(`语音连接关闭：收到 ${(audioBytes / 32_000).toFixed(1)} 秒音频，最大音量 ${peak}`);
    });
    ws.on("error", () => stream.close());
  }
  return wss;
}
