// 总结卡片：一段多行文字放在浅黄底卡片上，编成一组，可以整体拖动。
import { newItemTag, STROKE, tagged } from "./elements";
import { choosePosition, type CreatorDeps } from "./creators";

const FONT_SIZE = 20;
const LINE_HEIGHT = 1.25;
const PADDING = 24;
/** 中文每行约 30 字；英文、数字按半个字宽算 */
const MAX_LINE_UNITS = 30;

const unitOf = (ch: string) => (/[\u0000-ÿ]/.test(ch) ? 0.55 : 1);
const widthUnits = (line: string) => [...line].reduce((n, ch) => n + unitOf(ch), 0);

/** 按显示宽度折行；续行与编号、圆点后的正文对齐 */
export function wrapLines(text: string, maxUnits = MAX_LINE_UNITS): string[] {
  const out: string[] = [];
  for (const raw of text.split("\n")) {
    if (widthUnits(raw) <= maxUnits) {
      out.push(raw);
      continue;
    }
    const marker = raw.match(/^(\d+\.\s|·\s)/)?.[0];
    const indent = marker ? " ".repeat(marker.length + 1) : "";
    let line = "";
    let units = 0;
    let first = true;
    for (const ch of raw) {
      const u = unitOf(ch);
      const limit = first ? maxUnits : maxUnits - indent.length * 0.55;
      if (units + u > limit) {
        out.push(first ? line : indent + line);
        first = false;
        line = "";
        units = 0;
      }
      line += ch;
      units += u;
    }
    if (line) out.push(first ? line : indent + line);
  }
  return out;
}

/** 返回提示文字和新卡片的元素 id（用于把视图移到卡片上） */
export function createNote(deps: CreatorDeps, text: string, title = "总结"): { message: string; elementIds: string[] } {
  const { scene } = deps;
  const lines = wrapLines(text);
  const textWidth = Math.max(...lines.map(widthUnits)) * FONT_SIZE;
  const textHeight = lines.length * FONT_SIZE * LINE_HEIGHT;
  const size = { width: textWidth + PADDING * 2, height: textHeight + PADDING * 2 };
  const pos = choosePosition(scene, size);
  const tag = newItemTag(title.slice(0, 20), "text");
  const gid = "g_" + Math.random().toString(36).slice(2, 10);
  const [card, body] = scene.convert([
    {
      type: "rectangle", x: pos.x, y: pos.y, width: size.width, height: size.height,
      backgroundColor: "#fff9db", fillStyle: "solid", strokeColor: "#f0c36d", roundness: { type: 3 },
    },
    { type: "text", x: pos.x + PADDING, y: pos.y + PADDING, text: lines.join("\n"), fontSize: FONT_SIZE, strokeColor: STROKE },
  ]);
  const els = [tagged(card, tag, gid), tagged(body, tag, gid)];
  scene.upsert(els);
  return { message: `把「${title}」放到了画布上`, elementIds: els.map((e) => e.id as string) };
}
