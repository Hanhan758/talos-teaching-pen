// 记录通道的界面状态：开始/暂停记录、总结并直接把总结卡片放到画布上、清空。
import { useCallback, useEffect, useState } from "react";
import type { SummaryResponse } from "../../shared/api";
import { createTranscriptStore, summaryToText, transcriptText, type KeyValueStore, type TranscriptState, type TranscriptStore } from "./transcript";

function browserStorage(): KeyValueStore | null {
  try {
    const s = window.localStorage;
    return { get: (k) => s.getItem(k), set: (k, v) => s.setItem(k, v) };
  } catch {
    return null;
  }
}

export async function requestSummary(transcript: string): Promise<SummaryResponse> {
  const res = await fetch("/api/summarize", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ transcript }) });
  const data = (await res.json().catch(() => ({}))) as SummaryResponse & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `总结失败 ${res.status}`);
  return data;
}

export interface Recorder {
  store: TranscriptStore;
  state: TranscriptState;
  summarizing: boolean;
  /** 最近一次总结的文字，供复制 */
  lastSummary: string | null;
  toggleRecording(): void;
  summarize(): void;
  clear(): void;
}

export function useRecorder(deps: {
  /** 麦克风是否开着；开始记录时没开就打开 */
  isListening(): boolean;
  startMic(): void;
  /** 把总结排进画布队列并放到画布上，返回提示文字 */
  placeOnCanvas(text: string, title: string): void;
  setStatus(text: string): void;
}): Recorder {
  const [store] = useState(() => createTranscriptStore(browserStorage()));
  const [state, setState] = useState(store.state);
  const [summarizing, setSummarizing] = useState(false);
  const [lastSummary, setLastSummary] = useState<string | null>(null);
  useEffect(() => store.subscribe(setState), [store]);

  const toggleRecording = useCallback(() => {
    if (store.state.recording) {
      store.setRecording(false);
      deps.setStatus("记录已暂停，可以点「总结」");
      return;
    }
    store.setRecording(true);
    if (!deps.isListening()) deps.startMic();
    // 麦克风没打开（浏览器不支持等）时不假装在记录
    if (!deps.isListening()) store.setRecording(false);
    else deps.setStatus("正在记录：说的每句话都会记下，不用唤醒词");
  }, [store, deps]);

  const summarize = useCallback(() => {
    const text = transcriptText(store.state);
    if (!text.trim()) return deps.setStatus("还没有记录到内容");
    setSummarizing(true);
    deps.setStatus(`正在总结 ${text.length} 字…`);
    requestSummary(text)
      .then((s) => {
        const body = summaryToText(s);
        setLastSummary(body);
        deps.placeOnCanvas(body, s.title);
      })
      .catch((e) => deps.setStatus("⚠️ " + (e instanceof Error ? e.message : String(e))))
      .finally(() => setSummarizing(false));
  }, [store, deps]);

  const clear = useCallback(() => {
    store.clear();
    setLastSummary(null);
  }, [store]);

  return { store, state, summarizing, lastSummary, toggleRecording, summarize, clear };
}
