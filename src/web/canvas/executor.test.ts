import { vi } from "vitest";
import type { CreatorDeps } from "./creators";
import { runOps } from "./executor";
import { collectItems } from "./items";
import type { El, Scene } from "./scene";

vi.mock("./svg-strokes", () => ({
  svgToStrokes: (_svg: string, size: number, o: { x: number; y: number }) =>
    _svg.includes("empty") ? [] : [[[o.x, o.y], [o.x + size, o.y + size]], [[o.x, o.y + size], [o.x + size, o.y]]],
}));

// 动画按帧推进：测试里每帧前进 1 秒，tween 一帧就结束
let clock = 0;
vi.stubGlobal("requestAnimationFrame", (cb: (t: number) => void) => setTimeout(() => cb((clock += 1000)), 0));
vi.stubGlobal("performance", { now: () => clock });

function fakeScene(): Scene & { all: El[] } {
  let n = 0;
  const state: { all: El[] } = { all: [] };
  return {
    get all() {
      return state.all;
    },
    elements: () => state.all.filter((e) => !e.isDeleted),
    upsert(changed) {
      const byId = new Map(changed.map((e) => [e.id, e]));
      const known = new Set(state.all.map((e) => e.id));
      state.all = [...state.all.map((e) => byId.get(e.id) ?? e), ...changed.filter((e) => !known.has(e.id))];
    },
    clear() {
      state.all = [];
    },
    viewport: () => ({ x: 0, y: 0, width: 1200, height: 800 }),
    convert: (skeletons) => skeletons.map((s) => ({ width: 0, height: 0, groupIds: [], version: 1, ...s, id: `el${++n}` }) as unknown as El),
  };
}

function deps(scene: Scene, overrides: Partial<CreatorDeps> = {}): CreatorDeps {
  return {
    scene,
    fetchIcon: async (spec) => ({ id: spec, svg: "<svg/>" }),
    drawSvg: async () => {
      throw new Error("没有配置矢量图生成模型");
    },
    ...overrides,
  };
}

const items = (scene: Scene) => collectItems(scene.elements());

describe("画布执行器", () => {
  it("画物体：逐笔线条 + 标签，编入同一组", async () => {
    const scene = fakeScene();
    const report = await runOps(deps(scene), [{ op: "create", kind: "object", subject: "服务器" }]);
    expect(report).toEqual({ done: ["画了「服务器」（tabler:server）"], errors: [] });
    const [server] = items(scene);
    expect(server).toMatchObject({ name: "服务器", kind: "object" });
    expect(server.elementIds).toHaveLength(3);
    const groups = new Set(scene.elements().map((e) => e.groupIds.join()));
    expect(groups.size).toBe(1);
    expect(scene.elements().filter((e) => e.type === "freedraw")).toHaveLength(2);
  });

  it("图标库没有时请模型现画，都失败时报错但不中断后续操作", async () => {
    const scene = fakeScene();
    const drawn = await runOps(deps(scene, { drawSvg: async () => "<svg viewBox='0 0 24 24'/>" }), [{ op: "create", kind: "object", subject: "外星人" }]);
    expect(drawn.done[0]).toContain("模型现画");
    const failed = await runOps(deps(scene), [
      { op: "create", kind: "object", subject: "外星人" },
      { op: "create", kind: "object", subject: "空的" },
      { op: "create", kind: "shape", subject: "ellipse" },
    ]);
    expect(failed.errors[0]).toMatch(/没有配置/);
    expect(failed.done).toEqual(["画了圆"]);
    const emptyIcon = await runOps(deps(scene, { fetchIcon: async () => ({ id: "x", svg: "empty" }) }), [{ op: "create", kind: "object", subject: "马" }]);
    expect(emptyIcon.errors[0]).toMatch(/没有可画的线条/);
  });

  it("图标下载失败时退回模型现画", async () => {
    const scene = fakeScene();
    const report = await runOps(deps(scene, {
      fetchIcon: async () => { throw new Error("offline"); },
      drawSvg: async () => "<svg/>",
    }), [{ op: "create", kind: "object", subject: "马" }]);
    expect(report.done[0]).toContain("模型现画");
  });

  it("画图形：描边动画结束后换成原生图形", async () => {
    const scene = fakeScene();
    await runOps(deps(scene), [{ op: "create", kind: "shape", subject: "diamond" }, { op: "create", kind: "shape", subject: "star" }]);
    const live = scene.elements();
    expect(live.map((e) => e.type)).toEqual(["diamond", "rectangle"]);
    expect(scene.all.filter((e) => e.type === "freedraw" && e.isDeleted)).toHaveLength(2);
    expect(items(scene).map((i) => i.name)).toEqual(["菱形", "方框"]);
  });

  it("移动到另一个元素里面、缩放、删除", async () => {
    const scene = fakeScene();
    await runOps(deps(scene), [
      { op: "create", kind: "shape", subject: "ellipse" },
      { op: "create", kind: "object", subject: "马" },
    ]);
    const report = await runOps(deps(scene), [
      { op: "move", target: "马", to: { relativeTo: "圆", placement: "inside" } },
      { op: "resize", target: "圆", scale: 2 },
      { op: "move", target: "圆", to: { x: 500, y: 500 } },
      { op: "delete", target: "那匹马" },
      { op: "delete", target: "狗" },
    ]);
    expect(report.done).toEqual(["移动了「马」", "放大了「圆」", "移动了「圆」", "删掉了「马」"]);
    expect(report.errors).toEqual(["画布上找不到「狗」"]);
    const [circle] = items(scene);
    expect(circle.box).toMatchObject({ x: 500, y: 500, width: 320, height: 320 });
    expect(items(scene)).toHaveLength(1);
  });

  it("缩放会同步缩放手绘线的点和文字字号", async () => {
    const scene = fakeScene();
    await runOps(deps(scene), [{ op: "create", kind: "object", subject: "马" }, { op: "resize", target: "马", scale: 0.5 }]);
    const label = scene.elements().find((e) => e.type === "text")!;
    expect(label.fontSize).toBe(10);
    const stroke = scene.elements().find((e) => e.type === "freedraw")!;
    expect(stroke.points!.at(-1)).toEqual([75, 75]);
  });

  it("连线与标注", async () => {
    const scene = fakeScene();
    await runOps(deps(scene), [
      { op: "create", kind: "object", subject: "服务器" },
      { op: "create", kind: "object", subject: "数据库", near: { target: "服务器", placement: "right" } },
    ]);
    const report = await runOps(deps(scene), [
      { op: "connect", from: "服务器", to: "数据库", label: "查询" },
      { op: "label", target: "数据库", text: "存数据" },
    ]);
    expect(report.done).toEqual(["连了「服务器」到「数据库」", "给「数据库」加了标注「存数据」"]);
    const arrow = scene.elements().find((e) => e.type === "arrow")!;
    expect(arrow.points![1][0]).toBeGreaterThan(0);
    expect(Math.abs(arrow.points![1][1])).toBeLessThan(5);
    const db = items(scene).find((i) => i.name === "数据库")!;
    expect(db.elementIds).toHaveLength(4);
    expect(items(scene).find((i) => i.kind === "arrow")?.name).toBe("服务器→数据库");
  });

  it("连线中间有东西挡着时绕过去", async () => {
    const scene = fakeScene();
    await runOps(deps(scene), [
      { op: "create", kind: "object", subject: "服务器" },
      { op: "create", kind: "object", subject: "数据库", near: { target: "服务器", placement: "right" } },
    ]);
    await runOps(deps(scene), [{ op: "move", target: "数据库", to: { x: 700, y: 40 } }]);
    await runOps(deps(scene), [{ op: "create", kind: "shape", subject: "ellipse" }, { op: "move", target: "圆", to: { x: 360, y: 20 } }]);
    const report = await runOps(deps(scene), [{ op: "connect", from: "服务器", to: "数据库", label: "查询" }]);
    expect(report.done[0]).toContain("绕开");
    const arrow = scene.elements().find((e) => e.type === "arrow")!;
    expect(arrow.points).toHaveLength(3);
    expect(Math.abs(arrow.points![1][1])).toBeGreaterThan(40);
  });

  it("流程图：每步一个可被指代的方框，相邻步骤间有箭头", async () => {
    const scene = fakeScene();
    const report = await runOps(deps(scene), [
      { op: "flowchart", steps: ["提问", "检索", "生成"] },
      { op: "flowchart", steps: ["上", "下"], direction: "down" },
    ]);
    expect(report.done).toEqual(["画了 3 步流程图", "画了 2 步流程图"]);
    expect(scene.elements().filter((e) => e.type === "arrow")).toHaveLength(3);
    const boxes = items(scene).filter((i) => i.kind === "flowchart");
    expect(boxes.map((b) => b.name)).toEqual(["提问", "检索", "生成", "上", "下"]);
    expect(boxes[1].box.x).toBeGreaterThan(boxes[0].box.x);
    expect(boxes[4].box.y).toBeGreaterThan(boxes[3].box.y);
  });

  it("翻页交给页面会话，没开启多页时报错", async () => {
    const scene = fakeScene();
    const seen: unknown[] = [];
    const pages = { command: async (cmd: unknown) => (seen.push(cmd), "翻到第 2 页") };
    const report = await runOps(deps(scene, { pages }), [{ op: "page", action: "next" }, { op: "page", action: "goto", index: 2 }]);
    expect(report.done).toEqual(["翻到第 2 页", "翻到第 2 页"]);
    expect(seen).toEqual([{ action: "next" }, { action: "goto", index: 2 }]);
    expect((await runOps(deps(scene), [{ op: "page", action: "new" }])).errors).toEqual(["没有开启多页"]);
  });

  it("写文字与清空", async () => {
    const scene = fakeScene();
    const report = await runOps(deps(scene), [{ op: "create", kind: "text", subject: "注意力机制" }, { op: "clear" }]);
    expect(report.done).toEqual(["写了「注意力机制」", "清空了画布"]);
    expect(scene.elements()).toHaveLength(0);
  });
});
