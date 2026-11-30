// "教学元素"登记：一个物体由多笔手绘线和标签组成。元素的 customData 记下它属于哪个元素组，
// 画布摘要和"那匹马"之类的指代都从场景里现算，用户手动拖动、删除后依然准确。
import type { CanvasItemSummary, CanvasSummary } from "../../shared/canvas-ops";
import { type Box, boxOfPoints, unionBox } from "./geometry";

export type ItemKind = CanvasItemSummary["kind"];

export interface ItemTag {
  tpItem: string;
  tpName: string;
  tpKind: ItemKind;
  tpCreatedAt: number;
}

/** 执行器只需要元素的这些字段，测试时可直接构造 */
export interface SceneElementLike {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  isDeleted?: boolean;
  points?: readonly (readonly [number, number])[];
  customData?: Partial<ItemTag> & Record<string, unknown>;
}

export interface CanvasItem {
  id: string;
  name: string;
  kind: ItemKind;
  createdAt: number;
  elementIds: string[];
  box: Box;
}

export const SHAPE_NAMES: Readonly<Record<string, string>> = { ellipse: "圆", rectangle: "方框", diamond: "菱形" };

export function elementBox(e: SceneElementLike): Box {
  return e.points?.length ? boxOfPoints(e.x, e.y, e.points) : { x: e.x, y: e.y, width: e.width, height: e.height };
}

export function collectItems(elements: readonly SceneElementLike[]): CanvasItem[] {
  const byId = new Map<string, { tag: ItemTag; elements: SceneElementLike[] }>();
  for (const e of elements) {
    const tag = e.customData;
    if (e.isDeleted || !tag?.tpItem || !tag.tpName || !tag.tpKind) continue;
    const entry = byId.get(tag.tpItem) ?? { tag: tag as ItemTag, elements: [] };
    entry.elements.push(e);
    byId.set(tag.tpItem, entry);
  }
  return [...byId.entries()].map(([id, { tag, elements: els }]) => ({
    id,
    name: tag.tpName,
    kind: tag.tpKind,
    createdAt: tag.tpCreatedAt ?? 0,
    elementIds: els.map((e) => e.id),
    box: unionBox(els.map(elementBox))!,
  }));
}

export function summarize(items: readonly CanvasItem[]): CanvasSummary {
  return {
    items: items.map((i) => ({ id: i.id, name: i.name, kind: i.kind, x: i.box.x, y: i.box.y, width: i.box.width, height: i.box.height })),
  };
}

const strip = (s: string) => s.replace(/^(那|这|刚才的?)(个|匹|只|台|头|条)?/, "").replace(/(形|圈)$/, "").trim();

/** 按 id 或名称找元素组；重名时取最近画的那个 */
export function resolveItem(items: readonly CanvasItem[], target: string): CanvasItem | undefined {
  const exact = items.find((i) => i.id === target);
  if (exact) return exact;
  const t = strip(target);
  if (!t) return undefined;
  const byName = items.filter((i) => strip(i.name) === t);
  const pool = byName.length ? byName : items.filter((i) => {
    const name = strip(i.name);
    return name.length > 0 && (name.includes(t) || t.includes(name));
  });
  return [...pool].sort((a, b) => b.createdAt - a.createdAt)[0];
}
