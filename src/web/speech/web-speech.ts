// 浏览器自带语音识别 + 唤醒词。后端没配语音服务时用它兜底（不需要密钥，但国内网络可能用不了）。

// 识别服务常把"画板"写成同音的"画版"
export const WAKE_WORD = /(画[板版]画[板版]|画[板版]|小板)[，,。、！!\s]*(.*)$/;

/** 从一句识别结果里取出唤醒词之后的指令；没有唤醒词返回 null。句末标点去掉 */
export function commandAfterWakeWord(text: string): string | null {
  const m = text.match(WAKE_WORD);
  const command = m?.[2]?.replace(/[。！？!?，,、.\s]+$/u, "").trim();
  return command ? command : null;
}

type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  onresult: ((ev: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
};

export interface WakeListener {
  stop(): void;
}

export function startWakeListener(handlers: {
  onCommand(command: string): void;
  onHeard(text: string, final: boolean): void;
  onError(message: string): void;
}): WakeListener | null {
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  if (!Ctor) return null;
  let active = true;
  const rec = new Ctor();
  rec.lang = "zh-CN";
  rec.continuous = true;
  rec.interimResults = true;
  rec.onresult = (ev) => {
    for (let i = ev.resultIndex; i < ev.results.length; i++) {
      const r = ev.results[i];
      const text = r[0].transcript;
      handlers.onHeard(text, r.isFinal);
      if (!r.isFinal) continue;
      const command = commandAfterWakeWord(text);
      if (command) handlers.onCommand(command);
    }
  };
  rec.onerror = (ev) => handlers.onError(ev.error);
  rec.onend = () => {
    if (active) rec.start();
  };
  rec.start();
  return {
    stop() {
      active = false;
      rec.stop();
    },
  };
}
