// 语音识别统一接口：每个适配器把一路 16kHz PCM16 音频变成识别文字。
// 浏览器、WebSocket 路由和唤醒词逻辑都只依赖这里，换服务商只换适配器。
import type { SpeechState } from "../../shared/speech";

export interface SpeechHandlers {
  state(state: SpeechState): void;
  text(text: string, final: boolean): void;
  error(message: string): void;
}

export interface SpeechStream {
  /** 16kHz 单声道 PCM16 小端 */
  pushAudio(pcm: Buffer): void;
  close(): void;
}

export interface SpeechProvider {
  readonly id: string;
  open(handlers: SpeechHandlers): SpeechStream;
}

export class SpeechError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SpeechError";
  }
}
