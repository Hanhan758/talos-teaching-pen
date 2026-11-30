// 新建类操作：具体物体（图标或模型现画）、基本图形、文字、流程图。
import type { Placement } from "../../shared/canvas-ops";
import { iconSpecFor } from "../icons/icon-map";
import { drawStrokes, tween } from "./animate";
import { newItemTag, STROKE, tagged } from "./elements";
import { type Box, findFreeSpot, placeNear } from "./geometry";
import { collectItems, elementBox, resolveItem, SHAPE_NAMES } from "./items";
import type { El, Scene } from "./scene";
import { svgToStrokes } from "./svg-strokes";

export interface CreatorDeps {
  scene: Scene;
  fetchIcon(spec: string): Promise<{ id: string; svg: string }>;
  /** 图标库没有时由后端模型现画；未配置模型时抛错 */
  drawSvg(subject: string): Promise<string>;
  /** 多页翻页；没开启多页时为空 */
  pages?: { command(cmd: { action: "new" | "next" | "prev" } | { action: "goto"; index: number }): Promise<string> };
}

const OBJECT_SIZE = 150;
const SHAPE_SIZE = 160;
const groupId = () => "g_" + Math.random().toString(36).slice(2, 10);

export function choosePosition(scene: Scene, size: { width: number; height: number }, near?: { target: string; placement: Placement }): { x: number; y: number } {
  if (near) {
    const anchor = resolveItem(collectItems(scene.elements()), near.target);
    if (anchor) {
      const own = new Set(anchor.elementIds);
      const taken = scene.elements().filter((e) => !own.has(e.id)).map(elementBox);
      return placeNear(size, anchor.box, near.placement, taken);
    }
  }
  return findFreeSpot(size, scene.elements().map(elementBox), scene.viewport());
}

function labelUnder(scene: Scene, text: string, box: Box, tag: ReturnType<typeof newItemTag>, gid: string): El {
  const fontSize = 20;
  const approxWidth = text.length * fontSize;
  const el = scene.convert([{ type: "text", x: box.x + box.width / 2 - approxWidth / 2, y: box.y + box.height + 8, text, fontSize, strokeColor: STROKE }])[0];
  return tagged(el, tag, gid);
}

async function iconSvg(deps: CreatorDeps, subject: string): Promise<{ svg: string; source: string }> {
  const spec = iconSpecFor(subject);
  if (spec) {
    try {
      const icon = await deps.fetchIcon(spec);
      return { svg: icon.svg, source: icon.id };
    } catch {
      // 图标下载失败时再试模型现画
    }
  }
  return { svg: await deps.drawSvg(subject), source: "模型现画" };
}

export async function createObject(deps: CreatorDeps, subject: string, near?: { target: string; placement: Placement }): Promise<string> {
  const { scene } = deps;
  const { svg, source } = await iconSvg(deps, subject);
  const pos = choosePosition(scene, { width: OBJECT_SIZE, height: OBJECT_SIZE + 32 }, near);
  const strokes = svgToStrokes(svg, OBJECT_SIZE, pos);
  if (!strokes.length) throw new Error(`「${subject}」的图形里没有可画的线条`);
  const tag = newItemTag(subject, "object");
  const gid = groupId();
  await drawStrokes(scene, strokes, (e) => tagged(e, tag, gid), 900);
  scene.upsert([labelUnder(scene, subject, { x: pos.x, y: pos.y, width: OBJECT_SIZE, height: OBJECT_SIZE }, tag, gid)]);
  return `画了「${subject}」（${source}）`;
}

function outline(kind: string, x: number, y: number, s: number): [number, number][] {
  const n = 90;
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    if (kind === "ellipse") {
      const a = -Math.PI / 2 + t * Math.PI * 2;
      return [x + s / 2 + (s / 2) * Math.cos(a), y + s / 2 + (s / 2) * Math.sin(a)] as [number, number];
    }
    const corners = kind === "diamond"
      ? [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5], [0.5, 0]]
      : [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]];
    const seg = Math.min(3, Math.floor(t * 4)), f = t * 4 - seg;
    const [ax, ay] = corners[seg], [bx, by] = corners[seg + 1];
    return [x + s * (ax + (bx - ax) * f), y + s * (ay + (by - ay) * f)] as [number, number];
  });
}

export async function createShape(deps: CreatorDeps, kind: string, near?: { target: string; placement: Placement }): Promise<string> {
  const { scene } = deps;
  const shape = ["ellipse", "rectangle", "diamond"].includes(kind) ? kind : "rectangle";
  const pos = choosePosition(scene, { width: SHAPE_SIZE, height: SHAPE_SIZE }, near);
  const name = SHAPE_NAMES[shape];
  const tag = newItemTag(name, "shape");
  const gid = groupId();
  const [trace] = await drawStrokes(scene, [outline(shape, pos.x, pos.y, SHAPE_SIZE)], (e) => e, 600);
  const native = tagged(scene.convert([{ type: shape, x: pos.x, y: pos.y, width: SHAPE_SIZE, height: SHAPE_SIZE, strokeWidth: 2, roughness: 1, strokeColor: STROKE }])[0], tag, gid);
  scene.upsert([{ ...trace, isDeleted: true, version: trace.version + 1 }, native]);
  return `画了${name}`;
}

export function createText(deps: CreatorDeps, text: string, near?: { target: string; placement: Placement }): string {
  const { scene } = deps;
  const fontSize = 28;
  const pos = choosePosition(scene, { width: text.length * fontSize, height: fontSize * 1.4 }, near);
  const tag = newItemTag(text.slice(0, 20), "text");
  scene.upsert([tagged(scene.convert([{ type: "text", x: pos.x, y: pos.y, text, fontSize, strokeColor: STROKE }])[0], tag, groupId())]);
  return `写了「${text}」`;
}

export async function createFlowchart(deps: CreatorDeps, steps: readonly string[], direction: "right" | "down" = "right"): Promise<string> {
  const { scene } = deps;
  const w = 170, h = 72, gap = 70;
  const horizontal = direction === "right";
  const total = { width: horizontal ? steps.length * w + (steps.length - 1) * gap : w, height: horizontal ? h : steps.length * h + (steps.length - 1) * gap };
  const origin = choosePosition(scene, total);
  const flowGroup = groupId();
  for (let i = 0; i < steps.length; i++) {
    const x = origin.x + (horizontal ? i * (w + gap) : 0);
    const y = origin.y + (horizontal ? 0 : i * (h + gap));
    const tag = newItemTag(steps[i], "flowchart");
    const box = scene.convert([{
      type: "rectangle", x, y, width: w, height: h, strokeWidth: 2, roughness: 1, strokeColor: STROKE,
      backgroundColor: "#e7f0ff", fillStyle: "solid", roundness: { type: 3 }, label: { text: steps[i], fontSize: 18 },
    }]).map((e) => tagged(e, tag, flowGroup));
    scene.upsert(box);
    await tween(180, () => {});
    if (i === steps.length - 1) break;
    const start = horizontal ? { x: x + w + 6, y: y + h / 2 } : { x: x + w / 2, y: y + h + 6 };
    const span = gap - 12;
    const arrowTag = newItemTag(`${steps[i]}→${steps[i + 1]}`, "arrow");
    let arrow = tagged(scene.convert([{ type: "arrow", x: start.x, y: start.y, points: [[0, 0], [1, 1]], strokeWidth: 2, strokeColor: STROKE }])[0], arrowTag, flowGroup);
    await tween(240, (k) => {
      const len = Math.max(1, span * k);
      arrow = { ...arrow, points: horizontal ? [[0, 0], [len, 0]] : [[0, 0], [0, len]], width: horizontal ? len : 0, height: horizontal ? 0 : len, version: arrow.version + 1 };
      scene.upsert([arrow]);
    });
  }
  return `画了 ${steps.length} 步流程图`;
}
