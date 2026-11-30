// /api/library 路由：GET 读当前素材库，PUT 整体保存。
import { z } from "zod";
import type { RouteResult } from "../routes";
import { LibraryItemsSchema, type LibraryStore } from "./library-store";

const SaveSchema = z.object({ libraryItems: LibraryItemsSchema });

/** 返回 null 表示不是素材库接口 */
export async function handleLibrary(store: LibraryStore, method: string, url: string, body: () => Promise<unknown>): Promise<RouteResult | null> {
  if (url.split("?")[0] !== "/api/library") return null;
  try {
    if (method === "GET") return { status: 200, body: { libraryItems: await store.get() } };
    if (method === "PUT") {
      const parsed = SaveSchema.safeParse(await body());
      if (!parsed.success) return { status: 400, body: { error: "素材库格式不对" } };
      await store.save(parsed.data.libraryItems);
      return { status: 200, body: { count: parsed.data.libraryItems.length } };
    }
  } catch (e) {
    return { status: 500, body: { error: e instanceof Error ? e.message : String(e) } };
  }
  return { status: 405, body: { error: "method not allowed" } };
}
