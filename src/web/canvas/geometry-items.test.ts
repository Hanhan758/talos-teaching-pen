import { detourPoint, edgePoint, findFreeSpot, segmentHitsBox, isFrameStroke, overlaps, placeNear, placeRelative, splitOnJumps, unionBox } from "./geometry";
import { collectItems, resolveItem, summarize, type SceneElementLike } from "./items";

describe("几何", () => {
  const view = { x: 0, y: 0, width: 1000, height: 600 };

  it("合并包围盒与重叠判断", () => {
    expect(unionBox([])).toBeNull();
    expect(unionBox([{ x: 0, y: 0, width: 10, height: 10 }, { x: 20, y: 5, width: 10, height: 20 }])).toEqual({ x: 0, y: 0, width: 30, height: 25 });
    expect(overlaps({ x: 0, y: 0, width: 10, height: 10 }, { x: 10, y: 0, width: 10, height: 10 })).toBe(false);
    expect(overlaps({ x: 0, y: 0, width: 10, height: 10 }, { x: 10, y: 0, width: 10, height: 10 }, 5)).toBe(true);
  });

  it("找空地：空画布放左上，已占用时避开，满了放到最右边", () => {
    expect(findFreeSpot({ width: 100, height: 100 }, [], view)).toEqual({ x: 40, y: 40 });
    const spot = findFreeSpot({ width: 100, height: 100 }, [{ x: 40, y: 40, width: 100, height: 100 }], view);
    expect(overlaps({ ...spot, width: 100, height: 100 }, { x: 40, y: 40, width: 100, height: 100 }, 30)).toBe(false);
    expect(findFreeSpot({ width: 100, height: 100 }, [{ x: 0, y: 0, width: 1000, height: 600 }], view)).toEqual({ x: 1060, y: 40 });
  });

  it("相对摆放", () => {
    const anchor = { x: 100, y: 100, width: 200, height: 100 };
    const size = { width: 50, height: 50 };
    expect(placeRelative(size, anchor, "inside")).toEqual({ x: 175, y: 125 });
    expect(placeRelative(size, anchor, "left")).toEqual({ x: 10, y: 125 });
    expect(placeRelative(size, anchor, "right")).toEqual({ x: 340, y: 125 });
    expect(placeRelative(size, anchor, "above")).toEqual({ x: 175, y: 10 });
    expect(placeRelative(size, anchor, "below")).toEqual({ x: 175, y: 240 });
  });

  it("相对摆放被占用时沿同方向往外推，里面不推", () => {
    const anchor = { x: 100, y: 100, width: 100, height: 100 };
    const size = { width: 50, height: 50 };
    expect(placeNear(size, anchor, "right", [])).toEqual({ x: 240, y: 125 });
    const blocker = { x: 230, y: 80, width: 200, height: 200 };
    const spot = placeNear(size, anchor, "right", [blocker]);
    expect(spot.y).toBe(125);
    expect(spot.x).toBeGreaterThan(blocker.x + blocker.width);
    expect(overlaps({ ...spot, ...size }, blocker, 20)).toBe(false);
    const above = placeNear(size, anchor, "above", [{ x: 100, y: 0, width: 100, height: 60 }]);
    expect(above.x).toBe(125);
    expect(above.y + 50).toBeLessThan(0);
    expect(placeNear(size, anchor, "inside", [anchor])).toEqual({ x: 125, y: 125 });
  });

  it("线段穿框判断与箭头绕行", () => {
    const box = { x: 100, y: -50, width: 100, height: 100 };
    expect(segmentHitsBox({ x: 0, y: 0 }, { x: 300, y: 0 }, box)).toBe(true);
    expect(segmentHitsBox({ x: 0, y: 100 }, { x: 300, y: 100 }, box)).toBe(false);
    expect(segmentHitsBox({ x: 0, y: 60 }, { x: 300, y: 60 }, box, 20)).toBe(true);
    expect(segmentHitsBox({ x: 150, y: -200 }, { x: 150, y: -100 }, box)).toBe(false);
    expect(segmentHitsBox({ x: 150, y: -200 }, { x: 150, y: 200 }, box)).toBe(true);
    expect(detourPoint({ x: 0, y: 0 }, { x: 300, y: 0 }, [])).toBeNull();
    const via = detourPoint({ x: 0, y: 0 }, { x: 300, y: 0 }, [box])!;
    expect(via.x).toBe(150);
    expect(Math.abs(via.y)).toBeGreaterThan(50);
    expect(segmentHitsBox({ x: 0, y: 0 }, via, box, 12)).toBe(false);
    expect(segmentHitsBox(via, { x: 300, y: 0 }, box, 12)).toBe(false);
    const wall = { x: 100, y: -5000, width: 100, height: 10000 };
    expect(detourPoint({ x: 0, y: 0 }, { x: 300, y: 0 }, [wall])).toBeNull();
  });

  it("箭头端点落在边框外侧", () => {
    const box = { x: 0, y: 0, width: 100, height: 100 };
    expect(edgePoint(box, { x: 500, y: 50 }, 0)).toEqual({ x: 100, y: 50 });
    expect(edgePoint(box, { x: 50, y: -300 }, 10)).toEqual({ x: 50, y: -10 });
    expect(edgePoint(box, { x: 50, y: 50 })).toEqual({ x: 50, y: 50 });
  });

  it("按跳跃拆笔、识别外框", () => {
    const pts: [number, number][] = [[0, 0], [1, 0], [2, 0], [20, 20], [21, 20], [50, 50]];
    expect(splitOnJumps(pts, 5)).toEqual([[[0, 0], [1, 0], [2, 0]], [[20, 20], [21, 20]]]);
    const frame = { x: 0, y: 0, width: 24, height: 24 };
    expect(isFrameStroke([[0, 0], [24, 0], [24, 24], [0, 24], [0, 0]], frame)).toBe(true);
    expect(isFrameStroke([[2, 2], [20, 2], [20, 20], [2, 20]], frame)).toBe(false);
    expect(isFrameStroke([[0, 0], [24, 24]], frame)).toBe(false);
  });
});

describe("教学元素登记", () => {
  const el = (id: string, item: string, name: string, x: number, createdAt = 1, extra: Partial<SceneElementLike> = {}): SceneElementLike => ({
    id, x, y: 0, width: 10, height: 10,
    customData: { tpItem: item, tpName: name, tpKind: "object", tpCreatedAt: createdAt }, ...extra,
  });

  const elements: SceneElementLike[] = [
    el("a1", "it_horse", "马", 0),
    el("a2", "it_horse", "马", 30, 1, { points: [[0, 0], [5, 40]] }),
    el("b1", "it_circle", "圆", 100),
    el("c1", "it_horse2", "马", 300, 5),
    el("d1", "it_gone", "猫", 0, 1, { isDeleted: true }),
    { id: "plain", x: 0, y: 0, width: 5, height: 5 },
  ];

  it("按元素组汇总，忽略已删除和未登记的元素", () => {
    const items = collectItems(elements);
    expect(items.map((i) => i.id)).toEqual(["it_horse", "it_circle", "it_horse2"]);
    expect(items[0].box).toEqual({ x: 0, y: 0, width: 35, height: 40 });
    expect(summarize(items).items[1]).toEqual({ id: "it_circle", name: "圆", kind: "object", x: 100, y: 0, width: 10, height: 10 });
  });

  it("按 id、名称和指代找元素，重名取最近画的", () => {
    const items = collectItems(elements);
    expect(resolveItem(items, "it_circle")?.id).toBe("it_circle");
    expect(resolveItem(items, "那匹马")?.id).toBe("it_horse2");
    expect(resolveItem(items, "圆形")?.id).toBe("it_circle");
    expect(resolveItem(items, "一个圆圈")?.id).toBe("it_circle");
    expect(resolveItem(items, "白马")?.id).toBe("it_horse2");
    expect(resolveItem(items, "狗")).toBeUndefined();
    expect(resolveItem(items, "那个")).toBeUndefined();
  });
});
