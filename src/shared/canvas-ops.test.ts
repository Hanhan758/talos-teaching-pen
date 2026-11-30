import { parseCanvasOps } from "./canvas-ops";

describe("画布操作协议", () => {
  it("接受数组或 {ops} 包装，丢弃不合法的单条", () => {
    expect(parseCanvasOps([{ op: "clear" }, { op: "resize", target: "马", scale: -1 }, { op: "delete" }])).toEqual({ ops: [{ op: "clear" }], rejected: 2 });
    expect(parseCanvasOps({ ops: [{ op: "flowchart", steps: ["a", "b"] }] }).ops).toHaveLength(1);
  });

  it("非数组输入整体拒绝，超长列表截断到 20 条", () => {
    expect(parseCanvasOps("x")).toEqual({ ops: [], rejected: 1 });
    expect(parseCanvasOps(null)).toEqual({ ops: [], rejected: 1 });
    expect(parseCanvasOps(Array.from({ length: 30 }, () => ({ op: "clear" }))).ops).toHaveLength(20);
  });

  it("校验字段约束", () => {
    expect(parseCanvasOps([{ op: "flowchart", steps: ["只有一步"] }]).rejected).toBe(1);
    expect(parseCanvasOps([{ op: "move", target: "马", to: { relativeTo: "圆", placement: "behind" } }]).rejected).toBe(1);
    expect(parseCanvasOps([{ op: "create", kind: "object", subject: "马", near: { target: "圆", placement: "inside" } }]).rejected).toBe(0);
  });
});
