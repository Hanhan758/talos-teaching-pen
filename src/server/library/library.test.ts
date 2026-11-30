import { mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { handleLibrary } from "./library-routes";
import { createLibraryStore } from "./library-store";

const item = (id: string) => ({ id, status: "unpublished", elements: [{ id: `${id}-e` }], created: 1 });

function setup(seedItems: unknown[] | null = [item("seed1"), item("seed2")]) {
  const dir = mkdtempSync(join(tmpdir(), "tp-lib-"));
  const seedFile = join(dir, "seed.excalidrawlib");
  if (seedItems) writeFileSync(seedFile, JSON.stringify({ type: "excalidrawlib", version: 2, libraryItems: seedItems }));
  const file = join(dir, "data", "library.json");
  return { dir, file, store: createLibraryStore(file, seedFile) };
}

describe("素材库存储", () => {
  it("还没保存过时返回自带的精选合集", async () => {
    const { store } = setup();
    expect((await store.get()).map((i) => i.id)).toEqual(["seed1", "seed2"]);
  });

  it("没有合集文件时返回空库", async () => {
    const { store } = setup(null);
    expect(await store.get()).toEqual([]);
  });

  it("保存后以保存的为准（删掉的精选不会再回来），不留临时文件", async () => {
    const { store, file } = setup();
    await store.save([item("mine")]);
    expect((await store.get()).map((i) => i.id)).toEqual(["mine"]);
    await store.save([]);
    expect(await store.get()).toEqual([]);
    expect(readdirSync(join(file, "..")).filter((f) => f.endsWith(".tmp"))).toEqual([]);
  });

  it("文件损坏时给出可读错误", async () => {
    const { store, file } = setup();
    await store.save([]);
    writeFileSync(file, "{oops");
    await expect(store.get()).rejects.toThrow(/素材库文件损坏/);
  });
});

describe("/api/library", () => {
  it("GET 读、PUT 存，格式不对返回 400，其他路径不处理", async () => {
    const { store } = setup();
    const get = await handleLibrary(store, "GET", "/api/library", async () => ({}));
    expect(get).toMatchObject({ status: 200, body: { libraryItems: [{ id: "seed1" }, { id: "seed2" }] } });

    const put = await handleLibrary(store, "PUT", "/api/library", async () => ({ libraryItems: [item("a")] }));
    expect(put).toMatchObject({ status: 200, body: { count: 1 } });
    expect((await store.get()).map((i) => i.id)).toEqual(["a"]);

    const bad = await handleLibrary(store, "PUT", "/api/library", async () => ({ libraryItems: [{ nope: 1 }] }));
    expect(bad?.status).toBe(400);
    expect((await handleLibrary(store, "DELETE", "/api/library", async () => ({})))?.status).toBe(405);
    expect(await handleLibrary(store, "GET", "/api/pages", async () => ({}))).toBeNull();
  });
});
