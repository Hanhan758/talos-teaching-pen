// 三个接口：/api/intent、/api/draw-svg、/api/providers。与传输层分开，便于测试。
import { z } from "zod";
import type { DrawSvgResponse, IntentResponse, ProvidersInfo } from "../shared/api";
import type { Providers } from "./config";

const IntentRequestSchema = z.object({
  utterance: z.string().min(1).max(500),
  canvas: z.object({
    items: z.array(z.object({
      id: z.string().max(64), name: z.string().max(100),
      kind: z.enum(["object", "shape", "text", "flowchart", "arrow"]),
      x: z.number(), y: z.number(), width: z.number(), height: z.number(),
    })).max(200),
  }),
});
const DrawSvgRequestSchema = z.object({ subject: z.string().min(1).max(40) });

export interface RouteResult {
  status: number;
  body: unknown;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function handleIntent(providers: Providers, body: unknown): Promise<RouteResult> {
  const parsed = IntentRequestSchema.safeParse(body);
  if (!parsed.success) return { status: 400, body: { error: "请求格式不对" } };
  const t0 = performance.now();
  try {
    const result = await providers.intent.parse(parsed.data);
    const res: IntentResponse = { ...result, provider: providers.intent.id, elapsedMs: Math.round(performance.now() - t0) };
    return { status: 200, body: res };
  } catch (e) {
    const res: IntentResponse = { ops: [], rejected: 0, provider: providers.intent.id, elapsedMs: Math.round(performance.now() - t0), error: message(e) };
    return { status: 502, body: res };
  }
}

export async function handleDrawSvg(providers: Providers, body: unknown): Promise<RouteResult> {
  const parsed = DrawSvgRequestSchema.safeParse(body);
  if (!parsed.success) return { status: 400, body: { error: "请求格式不对" } };
  const t0 = performance.now();
  try {
    const svg = await providers.drawing.drawSvg(parsed.data);
    const res: DrawSvgResponse = { svg, provider: providers.drawing.id, elapsedMs: Math.round(performance.now() - t0) };
    return { status: 200, body: res };
  } catch (e) {
    const res: DrawSvgResponse = { provider: providers.drawing.id, elapsedMs: Math.round(performance.now() - t0), error: message(e) };
    return { status: providers.drawing.id === "none" ? 501 : 502, body: res };
  }
}

export function handleProviders(providers: Providers): RouteResult {
  const info: ProvidersInfo = {
    intent: providers.intent.id,
    drawing: providers.drawing.id,
    speech: providers.speechId,
    summary: providers.summarizer?.id ?? "none",
    speechMode: providers.speech ? "server" : "browser",
  };
  return { status: 200, body: info };
}
