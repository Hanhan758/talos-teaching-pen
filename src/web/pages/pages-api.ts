// 调用本机后端的页面接口。
import type { PageDocument, PageListResponse, PageMeta, PageScene } from "../../shared/pages";

export interface PagesApi {
  list(): Promise<PageMeta[]>;
  create(title?: string): Promise<PageMeta>;
  get(id: string): Promise<PageDocument>;
  save(id: string, scene: PageScene, opts?: { keepalive?: boolean }): Promise<PageMeta>;
  remove(id: string): Promise<PageMeta[]>;
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { "content-type": "application/json", ...init?.headers } });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `${url} ${res.status}`);
  return data;
}

export const httpPagesApi: PagesApi = {
  list: async () => (await call<PageListResponse>("/api/pages")).pages,
  create: (title) => call<PageMeta>("/api/pages", { method: "POST", body: JSON.stringify({ title }) }),
  get: (id) => call<PageDocument>(`/api/pages/${encodeURIComponent(id)}`),
  save: (id, scene, opts) =>
    call<PageMeta>(`/api/pages/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify({ scene }), keepalive: opts?.keepalive }),
  remove: async (id) => (await call<PageListResponse>(`/api/pages/${encodeURIComponent(id)}`, { method: "DELETE" })).pages,
};
