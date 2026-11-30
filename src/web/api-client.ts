// 调用本机后端。
import type { DrawSvgResponse, IntentResponse, ProvidersInfo } from "../shared/api";
import type { CanvasSummary } from "../shared/canvas-ops";

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok && !data) throw new Error(`${url} ${res.status}`);
  return data;
}

export function requestIntent(utterance: string, canvas: CanvasSummary): Promise<IntentResponse> {
  return post<IntentResponse>("/api/intent", { utterance, canvas });
}

export async function requestDrawSvg(subject: string): Promise<string> {
  const res = await post<DrawSvgResponse>("/api/draw-svg", { subject });
  if (!res.svg) throw new Error(res.error ?? `没能画出「${subject}」`);
  return res.svg;
}

export async function requestProviders(): Promise<ProvidersInfo | null> {
  try {
    const res = await fetch("/api/providers");
    return res.ok ? ((await res.json()) as ProvidersInfo) : null;
  } catch {
    return null;
  }
}
