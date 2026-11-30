// 纯几何计算：包围盒、找空地、相对摆放、箭头端点。不依赖 Excalidraw，便于单元测试。
import type { Placement } from "../../shared/canvas-ops";

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Viewport {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const right = (b: Box) => b.x + b.width;
export const bottom = (b: Box) => b.y + b.height;
export const center = (b: Box) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

export function unionBox(boxes: readonly Box[]): Box | null {
  if (!boxes.length) return null;
  const x1 = Math.min(...boxes.map((b) => b.x));
  const y1 = Math.min(...boxes.map((b) => b.y));
  const x2 = Math.max(...boxes.map(right));
  const y2 = Math.max(...boxes.map(bottom));
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

export function boxOfPoints(originX: number, originY: number, points: readonly (readonly [number, number])[]): Box {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const minX = Math.min(...xs), minY = Math.min(...ys);
  return { x: originX + minX, y: originY + minY, width: Math.max(...xs) - minX, height: Math.max(...ys) - minY };
}

export function overlaps(a: Box, b: Box, pad = 0): boolean {
  return !(right(a) + pad <= b.x || a.x - pad >= right(b) || bottom(a) + pad <= b.y || a.y - pad >= bottom(b));
}

/** 在视口里从左上开始找一块不和已有内容重叠的空地；找不到就放到所有内容右边 */
export function findFreeSpot(size: { width: number; height: number }, taken: readonly Box[], view: Viewport, pad = 30, step = 40): { x: number; y: number } {
  const margin = 40;
  for (let y = view.y + margin; y + size.height <= view.y + view.height - margin; y += step) {
    for (let x = view.x + margin; x + size.width <= view.x + view.width - margin; x += step) {
      const candidate = { x, y, ...size };
      if (taken.every((b) => !overlaps(candidate, b, pad))) return { x, y };
    }
  }
  const maxRight = taken.length ? Math.max(...taken.map(right)) : view.x + margin;
  return { x: maxRight + pad * 2, y: view.y + margin };
}

/** 把 size 大小的东西放到 anchor 的某一侧（或正中），返回左上角 */
export function placeRelative(size: { width: number; height: number }, anchor: Box, placement: Placement, gap = 40): { x: number; y: number } {
  const c = center(anchor);
  switch (placement) {
    case "inside":
      return { x: c.x - size.width / 2, y: c.y - size.height / 2 };
    case "left":
      return { x: anchor.x - gap - size.width, y: c.y - size.height / 2 };
    case "right":
      return { x: right(anchor) + gap, y: c.y - size.height / 2 };
    case "above":
      return { x: c.x - size.width / 2, y: anchor.y - gap - size.height };
    case "below":
      return { x: c.x - size.width / 2, y: bottom(anchor) + gap };
  }
}

const OUTWARD: Readonly<Record<Exclude<Placement, "inside">, { dx: number; dy: number }>> = {
  left: { dx: -1, dy: 0 },
  right: { dx: 1, dy: 0 },
  above: { dx: 0, dy: -1 },
  below: { dx: 0, dy: 1 },
};

/**
 * 相对摆放，但避开已占用的区域：放在旁边时如果压到别的东西，就沿同一方向继续往外推。
 * 放在里面是有意重叠，不推。taken 里应排除锚点自己和被移动的元素。
 */
export function placeNear(
  size: { width: number; height: number },
  anchor: Box,
  placement: Placement,
  taken: readonly Box[],
  pad = 20,
  step = 40,
): { x: number; y: number } {
  const first = placeRelative(size, anchor, placement);
  if (placement === "inside") return first;
  const { dx, dy } = OUTWARD[placement];
  for (let i = 0; i < 60; i++) {
    const spot = { x: first.x + dx * step * i, y: first.y + dy * step * i };
    if (!taken.some((b) => overlaps({ ...spot, ...size }, b, pad))) return spot;
  }
  return first;
}

type Pt = { x: number; y: number };

/** 线段 p→q 是否穿过 box（box 先外扩 pad）。用 Liang–Barsky 裁剪判断。 */
export function segmentHitsBox(p: Pt, q: Pt, box: Box, pad = 0): boolean {
  const x1 = box.x - pad, y1 = box.y - pad, x2 = right(box) + pad, y2 = bottom(box) + pad;
  const dx = q.x - p.x, dy = q.y - p.y;
  let t0 = 0, t1 = 1;
  const checks: [number, number][] = [[-dx, p.x - x1], [dx, x2 - p.x], [-dy, p.y - y1], [dy, y2 - p.y]];
  for (const [pk, qk] of checks) {
    if (pk === 0) {
      if (qk < 0) return false;
      continue;
    }
    const t = qk / pk;
    if (pk < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return false;
  }
  return true;
}

/**
 * 箭头绕行：直线不碰障碍就返回 null；否则在中点沿垂直方向找最小偏移的拐点，
 * 让 起点→拐点→终点 两段都不穿过障碍。找不到时返回 null（退回直线）。
 */
export function detourPoint(start: Pt, end: Pt, obstacles: readonly Box[], pad = 12, step = 30, maxSteps = 20): Pt | null {
  const clear = (a: Pt, b: Pt) => obstacles.every((o) => !segmentHitsBox(a, b, o, pad));
  if (clear(start, end)) return null;
  const dx = end.x - start.x, dy = end.y - start.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len;
  const mid = { x: start.x + dx / 2, y: start.y + dy / 2 };
  for (let i = 1; i <= maxSteps; i++) {
    for (const sign of [-1, 1]) {
      const via = { x: mid.x + nx * step * i * sign, y: mid.y + ny * step * i * sign };
      if (clear(start, via) && clear(via, end)) return via;
    }
  }
  return null;
}

/** 从 box 中心朝 toward 方向射出，与 box 边框的交点（再外扩 gap），用作箭头端点 */
export function edgePoint(box: Box, toward: { x: number; y: number }, gap = 8): { x: number; y: number } {
  const c = center(box);
  const dx = toward.x - c.x, dy = toward.y - c.y;
  if (dx === 0 && dy === 0) return c;
  const hw = box.width / 2 + gap, hh = box.height / 2 + gap;
  const t = Math.min(dx === 0 ? Infinity : hw / Math.abs(dx), dy === 0 ? Infinity : hh / Math.abs(dy));
  return { x: c.x + dx * t, y: c.y + dy * t };
}

/** 采样点在相邻两点距离过大处断开（SVG 子路径之间的跳转），返回多笔 */
export function splitOnJumps(points: readonly (readonly [number, number])[], jump: number): [number, number][][] {
  const strokes: [number, number][][] = [];
  let current: [number, number][] = [];
  points.forEach((p, i) => {
    const prev = points[i - 1];
    if (prev && Math.hypot(p[0] - prev[0], p[1] - prev[1]) > jump) {
      if (current.length > 1) strokes.push(current);
      current = [];
    }
    current.push([p[0], p[1]]);
  });
  if (current.length > 1) strokes.push(current);
  return strokes;
}

/** 识别贴着图标外框的整圈直角路径（tabler 图标的透明占位框），绘制时跳过 */
export function isFrameStroke(stroke: readonly (readonly [number, number])[], frame: Box, tolerance = 0.01): boolean {
  if (stroke.length < 4) return false;
  const b = boxOfPoints(0, 0, stroke);
  const tol = Math.max(frame.width, frame.height) * tolerance;
  return Math.abs(b.x - frame.x) < tol && Math.abs(b.y - frame.y) < tol
    && Math.abs(right(b) - right(frame)) < tol && Math.abs(bottom(b) - bottom(frame)) < tol;
}
