// 把 SVG 图标沿路径采样成一笔一笔的点列（浏览器端，借助 SVGGeometryElement 计算路径长度）。
import { isFrameStroke, splitOnJumps } from "./geometry";

const GEOMETRY = "path,circle,ellipse,rect,line,polyline,polygon";

export function svgToStrokes(svgText: string, size: number, origin: { x: number; y: number }): [number, number][][] {
  const host = document.createElement("div");
  host.style.cssText = "position:absolute;width:0;height:0;overflow:hidden;visibility:hidden";
  document.body.appendChild(host);
  try {
    const doc = new DOMParser().parseFromString(svgText, "image/svg+xml");
    const svg = doc.querySelector("svg");
    if (!svg) return [];
    // 只把几何元素搬进页面采样，不渲染原始 SVG 的其他内容
    const clean = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    clean.setAttribute("viewBox", svg.getAttribute("viewBox") ?? "0 0 24 24");
    svg.querySelectorAll(GEOMETRY).forEach((g) => {
      if (g.getAttribute("stroke") === "none" && g.getAttribute("fill") === "none") return;
      clean.appendChild(document.importNode(g, false));
    });
    host.appendChild(clean);

    const vb = clean.viewBox.baseVal;
    const box = vb && vb.width ? { x: vb.x, y: vb.y, width: vb.width, height: vb.height } : { x: 0, y: 0, width: 24, height: 24 };
    const k = size / Math.max(box.width, box.height);
    const step = box.width / 140;
    const strokes: [number, number][][] = [];
    clean.querySelectorAll<SVGGeometryElement>(GEOMETRY).forEach((g) => {
      let length = 0;
      try {
        length = g.getTotalLength();
      } catch {
        return;
      }
      if (!length) return;
      const n = Math.max(6, Math.ceil(length / step));
      const samples: [number, number][] = [];
      for (let i = 0; i <= n; i++) {
        const p = g.getPointAtLength((length * i) / n);
        samples.push([p.x, p.y]);
      }
      for (const s of splitOnJumps(samples, box.width / 18)) {
        if (!isFrameStroke(s, box)) strokes.push(s.map(([x, y]) => [origin.x + (x - box.x) * k, origin.y + (y - box.y) * k]));
      }
    });
    return strokes;
  } finally {
    host.remove();
  }
}
