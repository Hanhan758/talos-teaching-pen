// 浏览器 ↔ 本机后端的语音流协议。浏览器发 16kHz 单声道 PCM16（小端）二进制帧，
// 发文本 {"type":"stop"} 结束；后端回下面这些 JSON 事件。换哪家识别服务，这个协议都不变。
export const SPEECH_SAMPLE_RATE = 16_000;
export const SPEECH_SOCKET_PATH = "/api/speech/stream";

export type SpeechState = "connecting" | "listening" | "hearing" | "transcribing" | "closed";

export type SpeechServerEvent =
  | { type: "state"; state: SpeechState; provider?: string }
  | { type: "text"; text: string; final: boolean }
  | { type: "error"; message: string };
