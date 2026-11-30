// 大模型指令理解：任意 ChatModel 都能接；输出经协议校验后才交给画布。
import { parseCanvasOps, type CanvasSummary } from "../../shared/canvas-ops";
import type { ChatModel } from "../llm/chat-model";
import { extractJson } from "../llm/registry";
import { type IntentProvider, type IntentResult, normalizeUtterance } from "./intent-provider";

export const INTENT_SYSTEM_PROMPT = `你是讲课白板的指令解析器。老师用中文口语说一句话，你把它翻译成画布操作 JSON 数组，只输出 JSON，不要解释。

可用操作：
- {"op":"create","kind":"object","subject":"马"}  画一个具体物体（subject 用简短中文名词）
- {"op":"create","kind":"shape","subject":"ellipse|rectangle|diamond"}  画基本图形
- {"op":"create","kind":"text","subject":"文字内容"}  写一段文字
- create 可加 "near":{"target":"<元素id或名称>","placement":"inside|left|right|above|below"}
- {"op":"move","target":"<id或名称>","to":{"relativeTo":"<id或名称>","placement":"inside|left|right|above|below"}}
- {"op":"resize","target":"<id或名称>","scale":1.5}  放大>1，缩小<1
- {"op":"delete","target":"<id或名称>"}
- {"op":"connect","from":"<id或名称>","to":"<id或名称>","label":"可选的箭头文字"}
- {"op":"label","target":"<id或名称>","text":"标注文字"}
- {"op":"flowchart","steps":["步骤1","步骤2",...],"direction":"right|down"}
- {"op":"clear"}  清空当前页
- {"op":"page","action":"new|next|prev"}  新建一页、下一页、上一页
- {"op":"page","action":"goto","index":3}  翻到第 3 页（从 1 开始）

规则：
1. 指代画布上已有的东西时，优先用画布摘要里的 id；"那个圆""左边的马"按名称和位置判断。
2. 一句话里有多个动作就输出多个操作，按顺序排列。
3. 用具体事物比喻知识点时（例如"用一匹马表示数据流"），先 create 物体，再 label 说明。
4. 听不懂或不是画图指令时，输出 []。`;

export function buildIntentMessages(utterance: string, canvas: CanvasSummary) {
  const summary = canvas.items.length
    ? canvas.items.map((i) => `- id=${i.id} 名称=${i.name} 类型=${i.kind} 位置=(${Math.round(i.x)},${Math.round(i.y)}) 大小=${Math.round(i.width)}x${Math.round(i.height)}`).join("\n")
    : "（画布是空的）";
  return [
    { role: "system" as const, content: INTENT_SYSTEM_PROMPT },
    { role: "user" as const, content: `画布摘要：\n${summary}\n\n老师说：${utterance}` },
  ];
}

export function createLlmIntentProvider(model: ChatModel): IntentProvider {
  return {
    id: `llm:${model.id}`,
    async parse({ utterance, canvas }): Promise<IntentResult> {
      const text = normalizeUtterance(utterance);
      if (!text) return { ops: [], rejected: 0 };
      const reply = await model.complete(buildIntentMessages(text, canvas), { maxTokens: 800, temperature: 0 });
      return parseCanvasOps(extractJson(reply));
    },
  };
}

/** 主解析失败（模型超时、无密钥、输出不可用）时改用兜底解析，保证讲课不中断 */
export function withFallback(
  primary: IntentProvider,
  fallback: IntentProvider,
  onError: (error: unknown) => void = () => {},
): IntentProvider {
  return {
    id: `${primary.id}+${fallback.id}`,
    async parse(input): Promise<IntentResult> {
      try {
        const result = await primary.parse(input);
        if (result.ops.length) return result;
      } catch (error) {
        onError(error);
      }
      return fallback.parse(input);
    },
  };
}
