// 画布执行器：逐条执行画布操作。只认 CanvasOp，不关心操作来自哪个模型。
import type { CanvasOp } from "../../shared/canvas-ops";
import { tween } from "./animate";
import { createFlowchart, createObject, createShape, createText, type CreatorDeps } from "./creators";
import { bump, newItemTag, scaleAbout, STROKE, tagged, translate } from "./elements";
import { center, detourPoint, edgePoint, placeNear } from "./geometry";
import { type CanvasItem, collectItems, elementBox, resolveItem } from "./items";
import type { El, Scene } from "./scene";

export interface ExecutionReport {
  done: string[];
  errors: string[];
}

function find(scene: Scene, target: string): { item: CanvasItem; elements: El[] } {
  const item = resolveItem(collectItems(scene.elements()), target);
  if (!item) throw new Error(`画布上找不到「${target}」`);
  const ids = new Set(item.elementIds);
  return { item, elements: scene.elements().filter((e) => ids.has(e.id)) };
}

const groupOf = (elements: readonly El[]): string | undefined => elements.find((e) => e.groupIds?.length)?.groupIds.at(-1);

async function move(scene: Scene, op: Extract<CanvasOp, { op: "move" }>): Promise<string> {
  const { item, elements } = find(scene, op.target);
  let dest: { x: number; y: number };
  if ("relativeTo" in op.to) {
    const anchor = find(scene, op.to.relativeTo).item;
    const skip = new Set([...anchor.elementIds, ...item.elementIds]);
    const taken = scene.elements().filter((e) => !skip.has(e.id)).map(elementBox);
    dest = placeNear(item.box, anchor.box, op.to.placement, taken);
  } else {
    dest = op.to;
  }
  const dx = dest.x - item.box.x, dy = dest.y - item.box.y;
  await tween(320, (k) => {
    const ease = 1 - (1 - k) ** 3;
    scene.upsert(elements.map((e) => translate(e, dx * ease, dy * ease)));
  });
  return `移动了「${item.name}」`;
}

async function resize(scene: Scene, op: Extract<CanvasOp, { op: "resize" }>): Promise<string> {
  const { item, elements } = find(scene, op.target);
  const c = center(item.box);
  await tween(260, (k) => scene.upsert(elements.map((e) => scaleAbout(e, c.x, c.y, 1 + (op.scale - 1) * k))));
  return `${op.scale > 1 ? "放大" : "缩小"}了「${item.name}」`;
}

function remove(scene: Scene, target: string): string {
  const { item, elements } = find(scene, target);
  scene.upsert(elements.map((e) => bump(e, { isDeleted: true })));
  return `删掉了「${item.name}」`;
}

function label(scene: Scene, op: Extract<CanvasOp, { op: "label" }>): string {
  const { item, elements } = find(scene, op.target);
  const fontSize = 18;
  const below = item.box.y + item.box.height + 8;
  const text = scene.convert([{ type: "text", x: center(item.box).x - (op.text.length * fontSize) / 2, y: below, text: op.text, fontSize, strokeColor: "#2f6feb" }])[0];
  // 标注并入原元素组：之后移动、缩放、删除都会带上它
  const gid = groupOf(elements);
  scene.upsert([bump(text, { customData: { ...elements[0].customData }, groupIds: gid ? [gid] : [] })]);
  return `给「${item.name}」加了标注「${op.text}」`;
}

type P = [number, number];

/** 折线按长度取前 k 比例，用于箭头"长出来"的动画 */
function partialPolyline(points: readonly P[], k: number): P[] {
  const segs = points.slice(1).map((p, i) => Math.hypot(p[0] - points[i][0], p[1] - points[i][1]));
  let remain = segs.reduce((a, b) => a + b, 0) * k;
  const out: P[] = [points[0]];
  for (let i = 0; i < segs.length; i++) {
    const [ax, ay] = points[i], [bx, by] = points[i + 1];
    if (remain >= segs[i]) {
      out.push([bx, by]);
      remain -= segs[i];
      continue;
    }
    const f = segs[i] ? remain / segs[i] : 0;
    out.push([ax + (bx - ax) * f, ay + (by - ay) * f]);
    break;
  }
  return out.length > 1 ? out : [points[0], points[0]];
}

async function connect(scene: Scene, op: Extract<CanvasOp, { op: "connect" }>): Promise<string> {
  const a = find(scene, op.from).item, b = find(scene, op.to).item;
  const start = edgePoint(a.box, center(b.box));
  const end = edgePoint(b.box, center(a.box));
  // 中间挡着别的东西时加一个拐点绕过去，箭头和标签不算障碍
  const obstacles = collectItems(scene.elements())
    .filter((i) => i.id !== a.id && i.id !== b.id && i.kind !== "arrow")
    .map((i) => i.box);
  const via = detourPoint(start, end, obstacles);
  const full: P[] = [[0, 0], ...(via ? [[via.x - start.x, via.y - start.y] as P] : []), [end.x - start.x, end.y - start.y]];
  const tag = newItemTag(`${a.name}→${b.name}`, "arrow");
  const gid = "g_" + Math.random().toString(36).slice(2, 10);
  let arrow = tagged(scene.convert([{ type: "arrow", x: start.x, y: start.y, points: [[0, 0], [1, 1]], strokeWidth: 2, strokeColor: STROKE }])[0], tag, gid);
  await tween(via ? 420 : 300, (k) => {
    const points = partialPolyline(full, k);
    const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
    arrow = bump(arrow, { points, width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) });
    scene.upsert([arrow]);
  });
  if (op.label) {
    const mid = via ?? { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
    const text = scene.convert([{ type: "text", x: mid.x - (op.label.length * 16) / 2, y: mid.y - 26, text: op.label, fontSize: 16, strokeColor: "#2f6feb" }])[0];
    scene.upsert([tagged(text, tag, gid)]);
  }
  return `连了「${a.name}」到「${b.name}」${via ? "（绕开了中间的东西）" : ""}`;
}

export async function runOp(deps: CreatorDeps, op: CanvasOp): Promise<string> {
  const { scene } = deps;
  switch (op.op) {
    case "create":
      if (op.kind === "shape") return createShape(deps, op.subject, op.near);
      if (op.kind === "text") return createText(deps, op.subject, op.near);
      return createObject(deps, op.subject, op.near);
    case "move":
      return move(scene, op);
    case "resize":
      return resize(scene, op);
    case "delete":
      return remove(scene, op.target);
    case "connect":
      return connect(scene, op);
    case "label":
      return label(scene, op);
    case "flowchart":
      return createFlowchart(deps, op.steps, op.direction);
    case "clear":
      scene.clear();
      return "清空了画布";
    case "page":
      if (!deps.pages) throw new Error("没有开启多页");
      return deps.pages.command(op.action === "goto" ? { action: "goto", index: op.index ?? 1 } : { action: op.action });
  }
}

/** 按顺序执行；一条失败不影响后面的操作 */
export async function runOps(deps: CreatorDeps, ops: readonly CanvasOp[]): Promise<ExecutionReport> {
  const report: ExecutionReport = { done: [], errors: [] };
  for (const op of ops) {
    try {
      report.done.push(await runOp(deps, op));
    } catch (e) {
      report.errors.push(e instanceof Error ? e.message : String(e));
    }
  }
  return report;
}
