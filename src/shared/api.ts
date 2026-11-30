// 前后端之间的请求与响应结构。
import type { CanvasOp, CanvasSummary } from "./canvas-ops";

export interface IntentRequest {
  utterance: string;
  canvas: CanvasSummary;
}
export interface IntentResponse {
  ops: CanvasOp[];
  provider: string;
  rejected: number;
  elapsedMs: number;
  error?: string;
}

export interface DrawSvgRequest {
  subject: string;
}
export interface DrawSvgResponse {
  svg?: string;
  provider: string;
  elapsedMs: number;
  error?: string;
}

/** 对话总结：标题、概述、要点、结论与待办；chunks 是长文切成的段数 */
export interface SummaryResult {
  title: string;
  overview: string;
  points: string[];
  actions: string[];
  chunks: number;
}
export interface SummaryResponse extends SummaryResult {
  provider: string;
  elapsedMs: number;
}

export interface ProvidersInfo {
  intent: string;
  drawing: string;
  speech: string;
  /** 对话总结用的模型；"none" 表示没有可用的大模型 */
  summary: string;
  /** browser：浏览器自带识别；server：麦克风音频经本机后端转给识别服务 */
  speechMode: "browser" | "server";
}
