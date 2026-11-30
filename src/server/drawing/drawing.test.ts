import type { ChatModel } from "../llm/chat-model";
import { createLlmDrawingProvider, createUnavailableDrawingProvider, DrawingUnavailableError } from "./drawing-provider";
import { sanitizeSvg } from "./svg-sanitize";

describe("SVG 清洗", () => {
  it("只保留几何图形和白名单属性", () => {
    const dirty = `<svg viewBox="0 0 24 24" onload="alert(1)"><script>alert(1)</script>
      <path d="M2 2 L22 22" onclick="x()" style="fill:red"/><circle cx="12" cy="12" r="4" fill="url(#g)"></circle>
      <a href="javascript:alert(1)"><rect x="1" y="1" width="3" height="3"/></a><text>hi</text></svg>`;
    const clean = sanitizeSvg(dirty)!;
    expect(clean).toContain('<path d="M2 2 L22 22"/>');
    expect(clean).toContain('<circle cx="12" cy="12" r="4"/>');
    expect(clean).toContain('<rect x="1" y="1" width="3" height="3"/>');
    expect(clean).not.toMatch(/script|onload|onclick|style|href|text|url\(/);
  });

  it("拒绝可疑属性值与无图形的 SVG", () => {
    expect(sanitizeSvg('<svg viewBox="0 0 24 24"><path d="M0 0 L1 1;alert(1)"/></svg>')).toBeNull();
    expect(sanitizeSvg("<svg viewBox='0 0 24 24'></svg>")).toBeNull();
    expect(sanitizeSvg("not svg")).toBeNull();
    expect(sanitizeSvg('<svg viewBox="javascript"><path d="M0 0"/></svg>')).toBeNull();
  });

  it("没有 viewBox 时默认 24x24，支持单引号属性", () => {
    expect(sanitizeSvg("<svg><line x1='0' y1='0' x2='5' y2='5'/></svg>")).toContain('viewBox="0 0 24 24"');
  });
});

describe("矢量图生成", () => {
  const model = (reply: string): ChatModel => ({ id: "fake:m", complete: async () => reply });

  it("模型画的 SVG 经清洗后返回", async () => {
    const provider = createLlmDrawingProvider(model('这是马：<svg viewBox="0 0 24 24"><path d="M1 1 L5 5"/></svg>'));
    expect(provider.id).toBe("llm:fake:m");
    await expect(provider.drawSvg({ subject: "马" })).resolves.toContain('<path d="M1 1 L5 5"/>');
  });

  it("画不出来或未配置时报错", async () => {
    await expect(createLlmDrawingProvider(model("抱歉")).drawSvg({ subject: "马" })).rejects.toThrow(/没有画出/);
    await expect(createUnavailableDrawingProvider().drawSvg({ subject: "马" })).rejects.toBeInstanceOf(DrawingUnavailableError);
  });
});
