// 多页画布的唯一保存者：所有页面读写都经过这里，其他模块不直接碰数据文件。
// 目录结构：<dataDir>/index.json 记页面顺序和标题，<dataDir>/<id>.json 存每页内容。
import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { PAGE_ID_PATTERN, type PageDocument, type PageMeta, type PageScene } from "../../shared/pages";

export class PageNotFoundError extends Error {
  constructor(id: string) {
    super(`找不到这一页：${id}`);
  }
}

const MetaSchema = z.object({ id: z.string().regex(PAGE_ID_PATTERN), title: z.string().max(60), updatedAt: z.number() });
const IndexSchema = z.object({ pages: z.array(MetaSchema) });
export const PageSceneSchema = z.object({
  elements: z.array(z.unknown()).max(20000),
  appState: z.object({
    viewBackgroundColor: z.string().max(32).optional(),
    scrollX: z.number().optional(),
    scrollY: z.number().optional(),
    zoom: z.number().positive().max(100).optional(),
  }),
});

const EMPTY_SCENE: PageScene = { elements: [], appState: {} };

export interface PageStore {
  list(): Promise<PageMeta[]>;
  create(title?: string): Promise<PageMeta>;
  get(id: string): Promise<PageDocument>;
  save(id: string, scene: PageScene, title?: string): Promise<PageMeta>;
  remove(id: string): Promise<PageMeta[]>;
}

export function createPageStore(dataDir: string, now: () => number = Date.now): PageStore {
  const indexPath = join(dataDir, "index.json");
  const pagePath = (id: string) => {
    if (!PAGE_ID_PATTERN.test(id)) throw new PageNotFoundError(id);
    return join(dataDir, `${id}.json`);
  };

  // 先写临时文件再改名，进程中途退出也不会留下写了一半的文件
  async function writeAtomic(path: string, data: unknown): Promise<void> {
    await mkdir(dataDir, { recursive: true });
    const tmp = `${path}.${randomBytes(4).toString("hex")}.tmp`;
    await writeFile(tmp, JSON.stringify(data), "utf8");
    await rename(tmp, path);
  }

  async function readIndex(): Promise<PageMeta[]> {
    try {
      return IndexSchema.parse(JSON.parse(await readFile(indexPath, "utf8"))).pages;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw new Error(`页面目录损坏：${indexPath}`);
    }
  }

  // 写操作排队执行，避免两次保存同时改 index.json
  let queue: Promise<unknown> = Promise.resolve();
  function serial<T>(task: () => Promise<T>): Promise<T> {
    const run = queue.then(task, task);
    queue = run.catch(() => undefined);
    return run;
  }

  const newId = () => "p_" + randomBytes(6).toString("hex");

  return {
    list: () => readIndex(),

    create: (title) =>
      serial(async () => {
        const pages = await readIndex();
        const meta: PageMeta = { id: newId(), title: title?.trim() || `第 ${pages.length + 1} 页`, updatedAt: now() };
        await writeAtomic(pagePath(meta.id), EMPTY_SCENE);
        await writeAtomic(indexPath, { pages: [...pages, meta] });
        return meta;
      }),

    async get(id) {
      const meta = (await readIndex()).find((p) => p.id === id);
      if (!meta) throw new PageNotFoundError(id);
      try {
        const scene = PageSceneSchema.parse(JSON.parse(await readFile(pagePath(id), "utf8")));
        return { ...meta, scene };
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return { ...meta, scene: EMPTY_SCENE };
        throw new Error(`这一页的文件损坏：${id}`);
      }
    },

    save: (id, scene, title) =>
      serial(async () => {
        const pages = await readIndex();
        const old = pages.find((p) => p.id === id);
        if (!old) throw new PageNotFoundError(id);
        const meta: PageMeta = { ...old, title: title?.trim() || old.title, updatedAt: now() };
        await writeAtomic(pagePath(id), scene);
        await writeAtomic(indexPath, { pages: pages.map((p) => (p.id === id ? meta : p)) });
        return meta;
      }),

    remove: (id) =>
      serial(async () => {
        const pages = await readIndex();
        if (!pages.some((p) => p.id === id)) throw new PageNotFoundError(id);
        const rest = pages.filter((p) => p.id !== id);
        await writeAtomic(indexPath, { pages: rest });
        await rm(pagePath(id), { force: true });
        return rest;
      }),
  };
}
