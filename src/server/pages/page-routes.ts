// /api/pages 路由：只做参数校验和状态码，读写交给 PageStore。
import { z } from "zod";
import type { PageListResponse } from "../../shared/pages";
import type { RouteResult } from "../routes";
import { PageNotFoundError, PageSceneSchema, type PageStore } from "./page-store";

const CreateSchema = z.object({ title: z.string().max(60).optional() });
const SaveSchema = z.object({ title: z.string().max(60).optional(), scene: PageSceneSchema });

const fail = (e: unknown): RouteResult =>
  e instanceof PageNotFoundError
    ? { status: 404, body: { error: e.message } }
    : { status: 500, body: { error: e instanceof Error ? e.message : String(e) } };

/** 返回 null 表示不是页面接口 */
export async function handlePages(store: PageStore, method: string, url: string, body: () => Promise<unknown>): Promise<RouteResult | null> {
  const path = url.split("?")[0];
  if (path === "/api/pages") {
    try {
      if (method === "GET") {
        const res: PageListResponse = { pages: await store.list() };
        return { status: 200, body: res };
      }
      if (method === "POST") {
        const parsed = CreateSchema.safeParse(await body());
        if (!parsed.success) return { status: 400, body: { error: "请求格式不对" } };
        return { status: 201, body: await store.create(parsed.data.title) };
      }
    } catch (e) {
      return fail(e);
    }
    return { status: 405, body: { error: "method not allowed" } };
  }
  const m = path.match(/^\/api\/pages\/([^/]+)$/);
  if (!m) return null;
  const id = decodeURIComponent(m[1]);
  try {
    if (method === "GET") return { status: 200, body: await store.get(id) };
    if (method === "PUT") {
      const parsed = SaveSchema.safeParse(await body());
      if (!parsed.success) return { status: 400, body: { error: "页面内容格式不对" } };
      return { status: 200, body: await store.save(id, parsed.data.scene, parsed.data.title) };
    }
    if (method === "DELETE") {
      const res: PageListResponse = { pages: await store.remove(id) };
      return { status: 200, body: res };
    }
  } catch (e) {
    return fail(e);
  }
  return { status: 405, body: { error: "method not allowed" } };
}
