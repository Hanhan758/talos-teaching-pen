// 右下角语音模块：圆形语音按钮，点开弹出识别输入框（实时听写 + 打字输入）。
import { useEffect, useRef } from "react";
import type { Recorder } from "../transcript/use-recorder";
import { CommandInput } from "./CommandBar";
import { RecordTab } from "./RecordTab";
import { CloseIcon, MicIcon } from "./icons";

export interface Heard {
  text: string;
  final: boolean;
}

export interface VoicePanelProps {
  listening: boolean;
  busy: boolean;
  heard: Heard | null;
  status: string;
  tab: VoiceTab;
  recorder: Recorder;
  onTab(tab: VoiceTab): void;
  onClose(): void;
  onToggleMic(): void;
  onCommand(text: string): void;
}

function Bars() {
  return (
    <span className="voice-bars" aria-hidden="true">
      <i /><i /><i /><i /><i />
    </span>
  );
}

export function VoiceButton(p: { open: boolean; listening: boolean; busy: boolean; recording: boolean; onClick(): void }) {
  const cls = "voice-fab" + (p.listening ? " on" : "") + (p.busy ? " busy" : "") + (p.open ? " open" : "");
  return (
    <button className={cls} onClick={p.onClick} aria-expanded={p.open} aria-haspopup="dialog"
      aria-label={p.open ? "收起语音输入" : "打开语音输入"}
      title={p.listening ? "正在听（唤醒词「画板」），点一下展开输入框" : "语音输入（唤醒词「画板」）"}>
      <span className="voice-fab-core">{p.listening ? <Bars /> : <MicIcon />}</span>
      {p.recording && <span className="fab-rec" title="正在记录对话">REC</span>}
    </button>
  );
}

export type VoiceTab = "draw" | "record";

export function VoicePanel(p: VoicePanelProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (p.tab === "draw") panelRef.current?.querySelector<HTMLInputElement>(".command-input")?.focus();
  }, [p.tab]);
  const statusLine = p.status.startsWith("🎤") ? "" : p.status.replace(/^⚠️\s*/, "");
  const warn = p.status.startsWith("⚠️");
  const recording = p.recorder.state.recording;
  return (
    <div className={"voice-panel" + (p.tab === "record" ? " wide" : "")} role="dialog" aria-label="语音识别输入" ref={panelRef}>
      <header className="voice-head">
        <div className="voice-tabs" role="tablist" aria-label="语音通道">
          <button role="tab" aria-selected={p.tab === "draw"} className={"voice-tab" + (p.tab === "draw" ? " current" : "")} onClick={() => p.onTab("draw")}>
            画图
          </button>
          <button role="tab" aria-selected={p.tab === "record"} className={"voice-tab" + (p.tab === "record" ? " current" : "")} onClick={() => p.onTab("record")}>
            记录{recording && <i className="tab-rec" aria-label="记录中" />}
          </button>
        </div>
        <span className={"voice-state" + (p.listening ? " on" : "")} title={p.listening ? "麦克风开着" : "麦克风关着"}>
          <i className="dot" aria-hidden="true" />
          {p.listening ? "聆听中" : "未开启"}
        </span>
        <button className="tp-btn ghost icon-only small" aria-label="收起" title="收起（Esc）" onClick={p.onClose}>
          <CloseIcon />
        </button>
      </header>

      {p.tab === "draw" ? (
        <div className={"voice-transcript" + (p.heard && !p.heard.final ? " live" : "")} aria-live="polite">
          {p.heard?.text ? (
            <p>{p.heard.text}</p>
          ) : (
            <p className="placeholder">{p.listening ? "说「画板，画一匹马」试试" : "唤醒词「画板」：点下方按钮开始聆听，或直接打字"}</p>
          )}
        </div>
      ) : (
        <RecordTab recorder={p.recorder} listening={p.listening} />
      )}

      {statusLine && (
        <p className={"voice-status" + (warn ? " warn" : "")}>
          {(p.busy || p.recorder.summarizing) && <i className="spinner" aria-hidden="true" />}
          <span>{statusLine}</span>
        </p>
      )}

      {p.tab === "draw" && (
        <>
          <CommandInput busy={p.busy} listening={p.listening} onCommand={p.onCommand} />
          <button className={"voice-toggle" + (p.listening ? " on" : "")} onClick={p.onToggleMic} aria-pressed={p.listening}>
            {p.listening ? <><span className="stop-square" aria-hidden="true" />停止聆听</> : <><MicIcon />开始聆听</>}
          </button>
        </>
      )}
    </div>
  );
}
