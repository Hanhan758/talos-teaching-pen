// 矢量图生成接口：图标库里没有的物体，交给模型现画线条风 SVG。
import type { ChatModel } from "../llm/chat-model";
import { sanitizeSvg } from "./svg-sanitize";

export interface DrawingProvider {
  readonly id: string;
  drawSvg(input: { subject: string }): Promise<string>;
}

export class DrawingUnavailableError extends Error {
  constructor(message = "没有配置矢量图生成模型") {
    super(message);
    this.name = "DrawingUnavailableError";
  }
}

export const DRAWING_SYSTEM_PROMPT = `你是简笔画插画师。根据名词画一个可识别的线条风图标，输出一个 SVG，不要解释。
要求：viewBox="0 0 24 24"；只用 path、circle、ellipse、rect、line、polyline、polygon；
只描线不填色，线条 5 到 25 条，保持简洁、居中、留 1 个单位边距；不要文字、渐变、滤镜、样式表或脚本。`;

export function createLlmDrawingProvider(model: ChatModel): DrawingProvider {
  return {
    id: `llm:${model.id}`,
    async drawSvg({ subject }) {
      const reply = await model.complete(
        [
          { role: "system", content: DRAWING_SYSTEM_PROMPT },
          { role: "user", content: `画：${subject}` },
        ],
        { maxTokens: 1500, temperature: 0.4 },
      );
      const svg = sanitizeSvg(reply);
      if (!svg) throw new Error(`模型没有画出可用的「${subject}」`);
      return svg;
    },
  };
}

export function createUnavailableDrawingProvider(): DrawingProvider {
  return {
    id: "none",
    async drawSvg() {
      throw new DrawingUnavailableError();
    },
  };
}
