import { mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { handlePages } from "./page-routes";
import { createPageStore } from "./page-store";

const tempDir = () => join(mkdtempSync(join(tmpdir(), "tp-pages-")), "pages");
const scene = (n: number) => ({ elements: Array.from({ length: n }, (_, i) => ({ id: `e${i}` })), appState: { scrollX: 1, zoom: 1 } });

describe("页面存储", () => {
  it("新建、保存、读取、删除，顺序和标题都保留", async () => {
    let t = 100;
    const store = createPageStore(tempDir(), () => ++t);
    expect(await store.list()).toEqual([]);
    const a = await store.create();
    const b = await store.create("注意力机制");
    expect(a.title).toBe("第 1 页");
    expect(b.title).toBe("注意力机制");
    expect((await store.get(a.id)).scene).toEqual({ elements: [], appState: {} });
    const saved = await store.save(a.id, scene(3), "  ");
    expect(saved).toMatchObject({ id: a.id, title: "第 1 页" });
    expect(saved.updatedAt).toBeGreaterThan(a.updatedAt);
    expect((await store.get(a.id)).scene.elements).toHaveLength(3);
    expect((await store.list()).map((p) => p.id)).toEqual([a.id, b.id]);
    expect((await store.remove(a.id)).map((p) => p.id)).toEqual([b.id]);
    await expect(store.get(a.id)).rejects.toThrow(/找不到/);
    await expect(store.save(a.id, scene(1))).rejects.toThrow(/找不到/);
    await expect(store.remove(a.id)).rejects.toThrow(/找不到/);
  });

  it("并发保存不会互相覆盖目录，也不留临时文件", async () => {
    const dir = tempDir();
    const store = createPageStore(dir);
    const pages = await Promise.all([store.create(), store.create(), store.create()]);
    await Promise.all(pages.map((p, i) => store.save(p.id, scene(i + 1))));
    expect(await store.list()).toHaveLength(3);
    expect(readdirSync(dir).filter((f) => f.endsWith(".tmp"))).toEqual([]);
  });

  it("非法 id 和损坏文件给出可读错误", async () => {
    const dir = tempDir();
    const store = createPageStore(dir);
    await expect(store.get("../etc/passwd")).rejects.toThrow(/找不到/);
    const p = await store.create();
    writeFileSync(join(dir, `${p.id}.json`), "{oops");
    await expect(store.get(p.id)).rejects.toThrow(/损坏/);
    writeFileSync(join(dir, "index.json"), "[]");
    await expect(store.list()).rejects.toThrow(/目录损坏/);
  });
});

describe("页面接口", () => {
  const call = (store: ReturnType<typeof createPageStore>, method: string, url: string, body: unknown = {}) =>
    handlePages(store, method, url, async () => body);

  it("增删改查与状态码", async () => {
    const store = createPageStore(tempDir());
    expect(await call(store, "GET", "/api/intent")).toBeNull();
    const created = await call(store, "POST", "/api/pages", { title: "第一讲" });
    expect(created?.status).toBe(201);
    const id = (created?.body as { id: string }).id;
    expect((await call(store, "GET", "/api/pages?x=1"))?.body).toMatchObject({ pages: [{ id, title: "第一讲" }] });
    expect((await call(store, "PUT", `/api/pages/${id}`, { scene: scene(2) }))?.status).toBe(200);
    expect(((await call(store, "GET", `/api/pages/${id}`))?.body as { scene: { elements: unknown[] } }).scene.elements).toHaveLength(2);
    expect((await call(store, "PUT", `/api/pages/${id}`, { scene: { elements: "x" } }))?.status).toBe(400);
    expect((await call(store, "POST", "/api/pages", { title: 5 }))?.status).toBe(400);
    expect((await call(store, "PATCH", "/api/pages"))?.status).toBe(405);
    expect((await call(store, "PATCH", `/api/pages/${id}`))?.status).toBe(405);
    expect((await call(store, "GET", "/api/pages/p_missing00"))?.status).toBe(404);
    expect((await call(store, "DELETE", `/api/pages/${id}`))?.body).toEqual({ pages: [] });
  });

  it("存储出错时返回 500", async () => {
    const dir = tempDir();
    const store = createPageStore(dir);
    await store.create();
    writeFileSync(join(dir, "index.json"), "bad");
    expect((await call(store, "GET", "/api/pages"))?.status).toBe(500);
  });
});
