import type { PageMeta, PageScene } from "../../shared/pages";
import { createPageSession, sceneSignature, type CanvasPort } from "./page-session";
import type { PagesApi } from "./pages-api";

function memoryApi() {
  let n = 0, t = 0;
  const pages: PageMeta[] = [];
  const scenes = new Map<string, PageScene>();
  const calls: string[] = [];
  let failSave = false;
  const api: PagesApi = {
    list: async () => [...pages],
    create: async (title) => {
      const meta = { id: `p_${String(++n).padStart(6, "0")}`, title: title ?? `第 ${pages.length + 1} 页`, updatedAt: ++t };
      pages.push(meta);
      scenes.set(meta.id, { elements: [], appState: {} });
      calls.push(`create ${meta.id}`);
      return meta;
    },
    get: async (id) => {
      const meta = pages.find((p) => p.id === id);
      if (!meta) throw new Error("找不到");
      return { ...meta, scene: scenes.get(id)! };
    },
    save: async (id, scene) => {
      if (failSave) throw new Error("磁盘满了");
      const i = pages.findIndex((p) => p.id === id);
      pages[i] = { ...pages[i], updatedAt: ++t };
      scenes.set(id, scene);
      calls.push(`save ${id} ${scene.elements.length}`);
      return pages[i];
    },
    remove: async (id) => {
      pages.splice(pages.findIndex((p) => p.id === id), 1);
      return [...pages];
    },
  };
  return { api, scenes, calls, setFail: (v: boolean) => (failSave = v) };
}

function fakeCanvas() {
  let elements: { id: string; version: number }[] = [];
  const port: CanvasPort = {
    read: () => ({ elements: [...elements], appState: { zoom: 1 } }),
    load: (scene) => {
      elements = scene.elements as typeof elements;
    },
  };
  return {
    port,
    draw(id: string) {
      elements = [...elements, { id, version: 1 }];
      return elements;
    },
    get elements() {
      return elements;
    },
  };
}

describe("页面会话", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("指纹只看 id、版本和删除标记", () => {
    expect(sceneSignature([{ id: "a", version: 2, x: 1 }])).toBe(sceneSignature([{ id: "a", version: 2, x: 9 }]));
    expect(sceneSignature([{ id: "a", version: 2 }])).not.toBe(sceneSignature([{ id: "a", version: 3 }]));
    expect(sceneSignature([{ id: "a", version: 2, isDeleted: true }])).not.toBe(sceneSignature([{ id: "a", version: 2 }]));
  });

  it("首次打开自动建第一页；改动后防抖保存，没变化不保存", async () => {
    const { api, calls, scenes } = memoryApi();
    const canvas = fakeCanvas();
    const session = createPageSession(api, canvas.port, { debounceMs: 500 });
    const seen: string[] = [];
    session.subscribe((s) => seen.push(s.status));
    await session.init();
    expect(session.state.pages).toHaveLength(1);
    expect(session.state.status).toBe("saved");
    session.notifyChange(canvas.elements);
    expect(session.state.status).toBe("saved");
    session.notifyChange(canvas.draw("a"));
    const before = seen.length;
    session.notifyChange(canvas.draw("b"));
    session.notifyChange(canvas.elements);
    expect(seen.length).toBe(before);
    expect(session.state.status).toBe("dirty");
    expect(session.hasUnsaved()).toBe(true);
    await vi.advanceTimersByTimeAsync(600);
    expect(calls.filter((c) => c.startsWith("save"))).toEqual(["save p_000001 2"]);
    expect(session.state.status).toBe("saved");
    expect(session.state.savedAt).not.toBeNull();
    expect(scenes.get("p_000001")!.elements).toHaveLength(2);
    expect(seen).toContain("saving");
  });

  it("持续有回调时也会按时保存，不会被无限推迟", async () => {
    const { api, calls } = memoryApi();
    const canvas = fakeCanvas();
    const session = createPageSession(api, canvas.port, { debounceMs: 500 });
    await session.init();
    session.notifyChange(canvas.draw("a"));
    for (let i = 0; i < 10; i++) {
      await vi.advanceTimersByTimeAsync(100);
      session.notifyChange(canvas.elements);
    }
    expect(calls.filter((c) => c.startsWith("save"))).toEqual(["save p_000001 1"]);
    expect(session.state.status).toBe("saved");
  });

  it("翻页前先保存；最后一页再往后翻会新建；第一页不能再往前", async () => {
    const { api, calls } = memoryApi();
    const canvas = fakeCanvas();
    const session = createPageSession(api, canvas.port);
    await session.init();
    session.notifyChange(canvas.draw("horse"));
    expect(await session.command({ action: "next" })).toBe("已经是最后一页，新建了第 2 页");
    expect(calls).toContain("save p_000001 1");
    expect(canvas.elements).toEqual([]);
    expect(await session.command({ action: "prev" })).toBe("翻到第 1 页");
    expect(canvas.elements.map((e) => e.id)).toEqual(["horse"]);
    expect(await session.command({ action: "prev" })).toBe("已经是第一页了");
    expect(await session.command({ action: "next" })).toBe("翻到第 2 页");
    expect(await session.command({ action: "new" })).toBe("新建了第 3 页");
    expect(await session.command({ action: "goto", index: 1 })).toBe("翻到第 1 页");
    await expect(session.command({ action: "goto", index: 9 })).rejects.toThrow("没有第 9 页，一共 3 页");
  });

  it("记住上次打开的页", async () => {
    const { api } = memoryApi();
    let remembered: string | null = null;
    const remember = { get: () => remembered, set: (id: string) => (remembered = id) };
    const first = createPageSession(api, fakeCanvas().port, { remember });
    await first.init();
    await first.command({ action: "new" });
    expect(remembered).toBe("p_000002");
    const again = createPageSession(api, fakeCanvas().port, { remember });
    await again.init();
    expect(again.state.currentId).toBe("p_000002");
  });

  it("保存失败时显示错误、不切页，恢复后重试成功", async () => {
    const { api, setFail } = memoryApi();
    const canvas = fakeCanvas();
    const session = createPageSession(api, canvas.port);
    await session.init();
    setFail(true);
    session.notifyChange(canvas.draw("a"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(session.state).toMatchObject({ status: "error", error: "磁盘满了" });
    await expect(session.command({ action: "next" })).rejects.toThrow(/没保存成功/);
    setFail(false);
    await session.flush();
    expect(session.state.status).toBe("saved");
  });

  it("删除当前页后打开相邻页；删光了自动新建一页", async () => {
    const { api } = memoryApi();
    const session = createPageSession(api, fakeCanvas().port);
    await session.init();
    await session.command({ action: "new" });
    await session.removeCurrent();
    expect(session.state.pages.map((p) => p.id)).toEqual(["p_000001"]);
    expect(session.state.currentId).toBe("p_000001");
    await session.removeCurrent();
    expect(session.state.pages).toHaveLength(1);
    expect(session.state.currentId).toBe("p_000003");
    session.dispose();
  });

  it("后端不可用时进入错误状态", async () => {
    const { api } = memoryApi();
    const session = createPageSession({ ...api, list: async () => { throw new Error("连不上后端"); } }, fakeCanvas().port);
    await session.init();
    expect(session.state).toMatchObject({ status: "error", error: "连不上后端" });
  });
});
