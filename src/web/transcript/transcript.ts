// 对话记录（第二个语音通道）：录制时把每句识别结果按时间记下，带唤醒词的画图指令不记。
// 只存在本浏览器里，刷新不丢；总结时把全文交给后端。
import type { SummaryResult } from "../../shared/api";
import { commandAfterWakeWord } from "../speech/web-speech";

export interface TranscriptEntry {
  at: number;
  text: string;
}

export interface TranscriptState {
  recording: boolean;
  entries: TranscriptEntry[];
  /** 正在说、还没定稿的一句 */
  partial: string;
  startedAt: number | null;
}

export interface KeyValueStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

const STORAGE_KEY = "talos-teaching-pen.transcript.v1";

export const EMPTY_TRANSCRIPT: TranscriptState = { recording: false, entries: [], partial: "", startedAt: null };

export function transcriptText(state: TranscriptState): string {
  return state.entries.map((e) => e.text).join("\n");
}

export function transcriptChars(state: TranscriptState): number {
  return state.entries.reduce((n, e) => n + e.text.length, 0);
}

/** 摘要排成画布上的一段文字 */
export function summaryToText(s: SummaryResult): string {
  const lines = [`【${s.title}】`];
  if (s.overview) lines.push(s.overview);
  if (s.points.length) lines.push("", "要点", ...s.points.map((p, i) => `${i + 1}. ${p}`));
  if (s.actions.length) lines.push("", "结论与待办", ...s.actions.map((a) => `· ${a}`));
  return lines.join("\n");
}

export interface TranscriptStore {
  readonly state: TranscriptState;
  subscribe(fn: (s: TranscriptState) => void): () => void;
  setRecording(on: boolean): void;
  /** 语音识别的每个结果都交给这里；没在录或是画图指令时忽略 */
  heard(text: string, final: boolean): void;
  clear(): void;
}

function load(storage: KeyValueStore | null): TranscriptState {
  try {
    const raw = storage?.get(STORAGE_KEY);
    if (!raw) return EMPTY_TRANSCRIPT;
    const data = JSON.parse(raw) as { entries?: unknown; startedAt?: unknown };
    const entries = Array.isArray(data.entries)
      ? data.entries.filter((e): e is TranscriptEntry => !!e && typeof e.text === "string" && typeof e.at === "number")
      : [];
    // 刷新后不自动继续录，但已记下的内容保留
    return { ...EMPTY_TRANSCRIPT, entries, startedAt: typeof data.startedAt === "number" ? data.startedAt : null };
  } catch {
    return EMPTY_TRANSCRIPT;
  }
}

export function createTranscriptStore(storage: KeyValueStore | null, now: () => number = Date.now): TranscriptStore {
  let state = load(storage);
  const listeners = new Set<(s: TranscriptState) => void>();
  const set = (next: TranscriptState, persist: boolean) => {
    state = next;
    if (persist) {
      try {
        storage?.set(STORAGE_KEY, JSON.stringify({ entries: state.entries, startedAt: state.startedAt }));
      } catch {
        // 存不下（隐私模式、空间满）不影响录制
      }
    }
    listeners.forEach((fn) => fn(state));
  };
  return {
    get state() {
      return state;
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    setRecording(on) {
      if (on === state.recording) return;
      set({ ...state, recording: on, partial: "", startedAt: on && state.startedAt === null ? now() : state.startedAt }, true);
    },
    heard(text, final) {
      if (!state.recording) return;
      const t = text.trim();
      if (!final) return set({ ...state, partial: t }, false);
      if (!t || commandAfterWakeWord(t)) return set({ ...state, partial: "" }, false);
      set({ ...state, partial: "", entries: [...state.entries, { at: now(), text: t }] }, true);
    },
    clear() {
      set({ ...EMPTY_TRANSCRIPT, recording: state.recording, startedAt: state.recording ? now() : null }, true);
    },
  };
}
