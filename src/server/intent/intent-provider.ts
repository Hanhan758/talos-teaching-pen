// 指令理解接口：自然语言 + 画布摘要 → 画布操作。规则解析和任意大模型都实现它。
import type { CanvasOp, CanvasSummary } from "../../shared/canvas-ops";

export interface IntentResult {
  ops: CanvasOp[];
  rejected: number;
}

export interface IntentProvider {
  readonly id: string;
  parse(input: { utterance: string; canvas: CanvasSummary }): Promise<IntentResult>;
}

/** 唤醒词与口头语清理；规则解析和大模型共用，避免把"画板画板"也当成指令内容 */
export function normalizeUtterance(raw: string): string {
  return raw
    .trim()
    .replace(/^(画板画板|画板|小板)[，,。!！\s]*/, "")
    .replace(/[。！!？?]+$/g, "")
    .trim();
}
