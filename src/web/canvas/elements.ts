// 元素变换：每次都返回新对象并递增版本号，Excalidraw 才会重绘。
import type { ItemKind, ItemTag } from "./items";
import type { El, Scene } from "./scene";

export const STROKE = "#1e1e1e";

export function bump(e: El, patch: Partial<El>): El {
  return { ...e, ...patch, version: (e.version ?? 1) + 1, versionNonce: Math.floor(Math.random() * 2 ** 31), updated: Date.now() };
}

export function newItemTag(name: string, kind: ItemKind): ItemTag {
  return { tpItem: "it_" + Math.random().toString(36).slice(2, 10), tpName: name, tpKind: kind, tpCreatedAt: Date.now() };
}

/** 给元素打上元素组标记，并编入同一个 Excalidraw 分组，鼠标拖动时整体移动 */
export function tagged(e: El, tag: ItemTag, groupId?: string): El {
  return bump(e, {
    customData: { ...(e.customData ?? {}), ...tag },
    groupIds: groupId ? [...(e.groupIds ?? []).filter((g: string) => g !== groupId), groupId] : e.groupIds,
  });
}

export function freedraw(scene: Scene, points: readonly (readonly [number, number])[], strokeWidth = 0.7): El {
  const [x0, y0] = points[0];
  const base = scene.convert([{ type: "line", x: x0, y: y0, points: [[0, 0], [1, 1]] }])[0];
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { startBinding, endBinding, startArrowhead, endArrowhead, ...rest } = base;
  return withPoints({
    ...rest, type: "freedraw", x: x0, y: y0, points: [[0, 0]], pressures: [], simulatePressure: true,
    lastCommittedPoint: null, strokeColor: STROKE, strokeWidth, roughness: 0, roundness: null,
  } as El, points);
}

export function withPoints(e: El, absolute: readonly (readonly [number, number])[]): El {
  const rel = absolute.map(([x, y]) => [x - e.x, y - e.y] as [number, number]);
  const xs = rel.map((p) => p[0]), ys = rel.map((p) => p[1]);
  return bump(e, { points: rel, width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) });
}

export function translate(e: El, dx: number, dy: number): El {
  return bump(e, { x: e.x + dx, y: e.y + dy });
}

/** 以 (cx, cy) 为中心缩放：位置、尺寸、折线点和字号一起变 */
export function scaleAbout(e: El, cx: number, cy: number, k: number): El {
  const patch: Partial<El> = {
    x: cx + (e.x - cx) * k,
    y: cy + (e.y - cy) * k,
    width: e.width * k,
    height: e.height * k,
  };
  if (Array.isArray(e.points)) patch.points = e.points.map(([px, py]: [number, number]) => [px * k, py * k]);
  if (e.type === "freedraw") patch.strokeWidth = Math.max(0.3, Math.min(4, (e.strokeWidth ?? 1) * Math.sqrt(k)));
  if (typeof e.fontSize === "number") patch.fontSize = Math.max(8, e.fontSize * k);
  return bump(e, patch);
}
