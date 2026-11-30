// 后端语音：麦克风音频经本机后端转给配置的识别服务（如屈原模块的千问 Realtime），
// 前端只负责唤醒词和把指令排进队列。接口与浏览器自带识别一致。
import { SPEECH_SOCKET_PATH, type SpeechServerEvent, type SpeechState } from "../../shared/speech";
import type { MicStream } from "./mic-stream";
import { commandAfterWakeWord, type WakeListener } from "./web-speech";

export interface SocketLike {
  binaryType: string;
  readyState: number;
  send(data: string | ArrayBufferLike | ArrayBufferView): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
}

export interface ServerSpeechDeps {
  openSocket(url: string): SocketLike;
  openMic(onChunk: (pcm: Int16Array) => void): Promise<MicStream>;
}

export interface ServerSpeechHandlers {
  onCommand(command: string): void;
  onHeard(text: string, final: boolean): void;
  onError(message: string): void;
  onState(state: SpeechState): void;
}

const OPEN = 1;

export function socketUrl(loc: { protocol: string; host: string }): string {
  return `${loc.protocol === "https:" ? "wss:" : "ws:"}//${loc.host}${SPEECH_SOCKET_PATH}`;
}

export function startServerWakeListener(url: string, handlers: ServerSpeechHandlers, deps: ServerSpeechDeps): WakeListener {
  let stopped = false;
  let mic: MicStream | null = null;
  const socket = deps.openSocket(url);
  socket.binaryType = "arraybuffer";

  const shutdown = () => {
    if (stopped) return;
    stopped = true;
    mic?.stop();
    mic = null;
    if (socket.readyState === OPEN) socket.send(JSON.stringify({ type: "stop" }));
    socket.close();
    handlers.onState("closed");
  };

  socket.onopen = () => {
    deps.openMic((pcm) => {
      if (!stopped && socket.readyState === OPEN) socket.send(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength));
    }).then(
      (m) => (stopped ? m.stop() : (mic = m)),
      (e) => {
        handlers.onError(`打不开麦克风：${e instanceof Error ? e.message : String(e)}`);
        shutdown();
      },
    );
  };
  socket.onmessage = (ev) => {
    let event: SpeechServerEvent;
    try {
      event = JSON.parse(String(ev.data));
    } catch {
      return;
    }
    if (event.type === "state") handlers.onState(event.state);
    else if (event.type === "error") handlers.onError(event.message);
    else if (event.type === "text") {
      handlers.onHeard(event.text, event.final);
      const command = event.final ? commandAfterWakeWord(event.text) : null;
      if (command) handlers.onCommand(command);
    }
  };
  socket.onerror = () => {
    if (!stopped) handlers.onError("连不上本机后端的语音通道");
  };
  socket.onclose = () => shutdown();
  handlers.onState("connecting");
  return { stop: shutdown };
}
