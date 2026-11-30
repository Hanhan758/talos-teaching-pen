// /api/summarize：把一段对话记录交给总结器。
import { z } from "zod";
import type { SummaryResponse } from "../../shared/api";
import type { RouteResult } from "../routes";
import type { Summarizer } from "./summarizer";

/** 约 3 小时连续讲话的字数 */
export const MAX_TRANSCRIPT_CHARS = 200_000;
const SummarizeSchema = z.object({ transcript: z.string().trim().min(1).max(MAX_TRANSCRIPT_CHARS) });

export async function handleSummarize(summarizer: Summarizer | null, body: unknown): Promise<RouteResult> {
  const parsed = SummarizeSchema.safeParse(body);
  if (!parsed.success) return { status: 400, body: { error: "没有可总结的内容，或内容太长" } };
  if (!summarizer) return { status: 501, body: { error: "还没配置大模型：请在「设置 → 模型设置」里把指令理解或矢量图生成设为大模型" } };
  const t0 = performance.now();
  try {
    const result = await summarizer.summarize(parsed.data.transcript);
    const res: SummaryResponse = { ...result, provider: summarizer.id, elapsedMs: Math.round(performance.now() - t0) };
    return { status: 200, body: res };
  } catch (e) {
    return { status: 502, body: { error: e instanceof Error ? e.message : String(e), provider: summarizer.id } };
  }
}
