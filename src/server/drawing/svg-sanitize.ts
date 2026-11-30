// 模型画出的 SVG 要放进页面采样，只保留几何图形与必要属性，脚本、链接、样式、事件一律丢弃。

const SHAPE_TAGS = ["path", "circle", "ellipse", "rect", "line", "polyline", "polygon"] as const;
const ATTRS: Readonly<Record<(typeof SHAPE_TAGS)[number], readonly string[]>> = {
  path: ["d"],
  circle: ["cx", "cy", "r"],
  ellipse: ["cx", "cy", "rx", "ry"],
  rect: ["x", "y", "width", "height", "rx", "ry"],
  line: ["x1", "y1", "x2", "y2"],
  polyline: ["points"],
  polygon: ["points"],
};
const SAFE_VALUE = /^[-+0-9.eE,\s MmLlHhVvCcSsQqTtAaZz]*$/;
const MAX_SHAPES = 200;

function readAttr(attrs: string, name: string): string | undefined {
  const m = attrs.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*("([^"]*)"|'([^']*)')`));
  return m ? (m[2] ?? m[3]) : undefined;
}

/** 返回只含白名单图形的 SVG；没有任何可用图形时返回 null */
export function sanitizeSvg(input: string): string | null {
  const svgTag = input.match(/<svg\b([^>]*)>/i);
  if (!svgTag) return null;
  const viewBox = readAttr(svgTag[1], "viewBox") ?? "0 0 24 24";
  if (!/^[-0-9.\s,]+$/.test(viewBox) || viewBox.trim().split(/[\s,]+/).length !== 4) return null;

  const shapes: string[] = [];
  const re = new RegExp(`<(${SHAPE_TAGS.join("|")})\\b([^>]*?)/?>`, "gi");
  for (const m of input.matchAll(re)) {
    if (shapes.length >= MAX_SHAPES) break;
    const tag = m[1].toLowerCase() as (typeof SHAPE_TAGS)[number];
    const kept = ATTRS[tag]
      .map((name) => [name, readAttr(m[2], name)] as const)
      .filter((pair): pair is readonly [string, string] => pair[1] !== undefined && SAFE_VALUE.test(pair[1]))
      .map(([name, value]) => `${name}="${value}"`);
    if (kept.length) shapes.push(`<${tag} ${kept.join(" ")}/>`);
  }
  if (!shapes.length) return null;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox.trim()}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${shapes.join("")}</svg>`;
}
