// 素材库的唯一保存者：<data>/library.json 存用户当前的素材库。
// 还没保存过时返回项目自带的精选合集（library/00-教学画笔精选（合集）.excalidrawlib），打开画板就能直接用。
import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";

export const LibraryItemSchema = z.object({ id: z.string().max(100), elements: z.array(z.unknown()).max(5000) }).passthrough();
export const LibraryItemsSchema = z.array(LibraryItemSchema).max(2000);
export type LibraryItem = z.infer<typeof LibraryItemSchema>;

const FileSchema = z.object({ libraryItems: LibraryItemsSchema });

export interface LibraryStore {
  get(): Promise<LibraryItem[]>;
  save(items: LibraryItem[]): Promise<void>;
}

async function readItems(path: string, label: string): Promise<LibraryItem[] | null> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
  try {
    return FileSchema.parse(JSON.parse(text)).libraryItems;
  } catch {
    throw new Error(`${label}损坏：${path}`);
  }
}

export function createLibraryStore(file: string, seedFile: string): LibraryStore {
  return {
    async get() {
      const saved = await readItems(file, "素材库文件");
      if (saved) return saved;
      return (await readItems(seedFile, "精选素材合集")) ?? [];
    },
    async save(items) {
      // 先写临时文件再改名，进程中途退出也不会留下写了一半的文件
      await mkdir(dirname(file), { recursive: true });
      const tmp = `${file}.${randomBytes(4).toString("hex")}.tmp`;
      await writeFile(tmp, JSON.stringify({ type: "excalidrawlib", version: 2, libraryItems: items }), "utf8");
      await rename(tmp, file);
    },
  };
}
