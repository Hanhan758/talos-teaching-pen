// 识别输入框的「记录」页：整段记录对话（不用唤醒词），一键总结，总结直接放到画布上。
import { useEffect, useRef, useState } from "react";
import { transcriptChars } from "../transcript/transcript";
import type { Recorder } from "../transcript/use-recorder";
import { CopyIcon, SparkIcon, TrashIcon } from "./icons";

const clock = (t: number) => new Date(t).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });

function elapsed(from: number | null, to: number): string {
  if (from === null) return "00:00";
  const s = Math.max(0, Math.floor((to - from) / 1000));
  const mm = String(Math.floor(s / 60) % 60).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function RecordTab({ recorder, listening }: { recorder: Recorder; listening: boolean }) {
  const { state, summarizing, lastSummary } = recorder;
  const listRef = useRef<HTMLDivElement | null>(null);
  const [now, setNow] = useState(Date.now());
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!state.recording) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [state.recording]);
  // 新句子进来时滚到底
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [state.entries.length, state.partial]);

  const chars = transcriptChars(state);
  const empty = state.entries.length === 0;
  const lastAt = state.entries.at(-1)?.at ?? now;

  const copy = async () => {
    if (!lastSummary) return;
    try {
      await navigator.clipboard.writeText(lastSummary);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // 剪贴板不可用时不提示
    }
  };

  return (
    <>
      <div className={"record-list" + (empty && !state.partial ? " empty" : "")} ref={listRef} aria-live="polite">
        {empty && !state.partial ? (
          <p className="placeholder">
            点「开始记录」后正常讲课或对话，每句话都会记下来，不用唤醒词。说「画板，……」仍会画图，这类指令不计入记录。
          </p>
        ) : (
          <>
            {state.entries.map((e, i) => (
              <p key={i}><time>{clock(e.at)}</time>{e.text}</p>
            ))}
            {state.partial && <p className="partial"><time>…</time>{state.partial}</p>}
          </>
        )}
      </div>

      <div className="record-meta">
        <span className={"rec-dot" + (state.recording ? " on" : "")} aria-hidden="true" />
        <span>{state.recording ? (listening ? "记录中" : "等待麦克风") : empty ? "未开始" : "已暂停"}</span>
        <span className="sep" aria-hidden="true" />
        <span>{state.entries.length} 句 · {chars.toLocaleString("zh-CN")} 字 · {elapsed(state.startedAt, state.recording ? now : lastAt)}</span>
      </div>

      <div className="record-actions">
        <button className={"voice-toggle grow" + (state.recording ? " on" : "")} onClick={recorder.toggleRecording} aria-pressed={state.recording}>
          {state.recording ? <><span className="pause-bars" aria-hidden="true"><i /><i /></span>暂停记录</> : <><span className="rec-dot on" aria-hidden="true" />{empty ? "开始记录" : "继续记录"}</>}
        </button>
        <button className="tp-btn primary tall" onClick={recorder.summarize} disabled={empty || summarizing} title="总结后直接放到画布上">
          {summarizing ? <i className="spinner light" aria-hidden="true" /> : <SparkIcon />}
          {summarizing ? "总结中…" : "总结到画布"}
        </button>
      </div>

      <div className="record-foot">
        <button className="text-btn muted" onClick={copy} disabled={!lastSummary}>
          <CopyIcon />{copied ? "已复制" : "复制总结"}
        </button>
        <button className="text-btn muted" disabled={empty || summarizing}
          onClick={() => window.confirm("清空这段记录？清空后不能恢复。") && recorder.clear()}>
          <TrashIcon />清空记录
        </button>
      </div>
    </>
  );
}
