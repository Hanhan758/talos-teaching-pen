// 画布操作协议：指令理解（任意模型或规则）只输出这些操作，画布执行器只认这些操作。
import { z } from "zod";

export const PlacementSchema = z.enum(["inside", "left", "right", "above", "below"]);
export type Placement = z.infer<typeof PlacementSchema>;

const PointSchema = z.object({ x: z.number(), y: z.number() });

const CreateOp = z.object({
  op: z.literal("create"),
  kind: z.enum(["object", "shape", "text"]),
  /** 物体名称（马、服务器）、图形名称（circle/rectangle/diamond）或文字内容 */
  subject: z.string().min(1),
  /** 可选：放在某个已有元素旁边 */
  near: z.object({ target: z.string().min(1), placement: PlacementSchema }).optional(),
  at: PointSchema.optional(),
});

const MoveOp = z.object({
  op: z.literal("move"),
  target: z.string().min(1),
  to: z.union([
    PointSchema,
    z.object({ relativeTo: z.string().min(1), placement: PlacementSchema }),
  ]),
});

const ResizeOp = z.object({
  op: z.literal("resize"),
  target: z.string().min(1),
  scale: z.number().positive().max(10),
});

const DeleteOp = z.object({ op: z.literal("delete"), target: z.string().min(1) });

const ConnectOp = z.object({
  op: z.literal("connect"),
  from: z.string().min(1),
  to: z.string().min(1),
  label: z.string().optional(),
});

const LabelOp = z.object({ op: z.literal("label"), target: z.string().min(1), text: z.string().min(1) });

const FlowchartOp = z.object({
  op: z.literal("flowchart"),
  steps: z.array(z.string().min(1)).min(2).max(12),
  direction: z.enum(["right", "down"]).optional(),
});

const ClearOp = z.object({ op: z.literal("clear") });

/** 多页：新建一页、上一页、下一页、翻到第几页（index 从 1 开始） */
const PageOp = z.object({
  op: z.literal("page"),
  action: z.enum(["new", "next", "prev", "goto"]),
  index: z.number().int().min(1).max(999).optional(),
}).refine((o) => o.action !== "goto" || o.index !== undefined, { message: "goto 需要 index" });

export const CanvasOpSchema = z.union([
  z.discriminatedUnion("op", [CreateOp, MoveOp, ResizeOp, DeleteOp, ConnectOp, LabelOp, FlowchartOp, ClearOp]),
  PageOp,
]);
export type CanvasOp = z.infer<typeof CanvasOpSchema>;
export const CanvasOpListSchema = z.array(CanvasOpSchema).max(20);

/** 画布摘要：发给指令理解，用于把"那匹马""左边的圆"对应到具体元素 */
export interface CanvasItemSummary {
  id: string;
  name: string;
  kind: "object" | "shape" | "text" | "flowchart" | "arrow";
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface CanvasSummary {
  items: CanvasItemSummary[];
}

/** 校验并清洗模型输出；不合法的单条操作被丢弃并报告，不让一条坏数据拖垮整句指令 */
export function parseCanvasOps(raw: unknown): { ops: CanvasOp[]; rejected: number } {
  const list = Array.isArray(raw) ? raw : raw && typeof raw === "object" && "ops" in raw ? (raw as { ops: unknown }).ops : null;
  if (!Array.isArray(list)) return { ops: [], rejected: 1 };
  const ops: CanvasOp[] = [];
  let rejected = 0;
  for (const item of list.slice(0, 20)) {
    const result = CanvasOpSchema.safeParse(item);
    if (result.success) ops.push(result.data);
    else rejected++;
  }
  return { ops, rejected };
}
