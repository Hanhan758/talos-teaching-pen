// 规则解析：不需要任何模型和密钥，覆盖常用说法；也是大模型失败时的兜底。
import type { CanvasOp, Placement } from "../../shared/canvas-ops";
import { type IntentProvider, type IntentResult, normalizeUtterance } from "./intent-provider";

const SHAPES: Readonly<Record<string, string>> = {
  圆: "ellipse", 圆形: "ellipse", 圆圈: "ellipse", 椭圆: "ellipse",
  方框: "rectangle", 矩形: "rectangle", 正方形: "rectangle", 方块: "rectangle", 框: "rectangle", 长方形: "rectangle",
  菱形: "diamond",
};

const PLACEMENTS: ReadonlyArray<[RegExp, Placement]> = [
  [/^(里面|里|中间|内部|中)$/, "inside"],
  [/^(左边|左侧|左面)$/, "left"],
  [/^(右边|右侧|右面|旁边)$/, "right"],
  [/^(上面|上边|上方)$/, "above"],
  [/^(下面|下边|下方)$/, "below"],
];
const PLACE_WORDS = "里面|里|中间|内部|左边|左侧|左面|右边|右侧|右面|旁边|上面|上边|上方|下面|下边|下方";

const QUANTIFIER = /^(一|1|两|几)?(个|匹|只|台|头|条|颗|本|把|辆|棵|朵|张|座|位|块|根)?/;

function placementOf(word: string): Placement {
  return PLACEMENTS.find(([re]) => re.test(word))?.[1] ?? "right";
}

/** "那匹马""这个圆""马" → "马"；去掉指代词和量词，执行器再按名称匹配 */
export function cleanTarget(raw: string): string {
  return raw.trim().replace(/^(那|这|刚才的?|上面的?)/, "").replace(QUANTIFIER, "").replace(/的$/, "").trim();
}

function createOp(subjectRaw: string, near?: { target: string; placement: Placement }): CanvasOp | null {
  const subject = subjectRaw.replace(QUANTIFIER, "").replace(/[，,\s]/g, "");
  if (!subject) return null;
  const shape = SHAPES[subject];
  return shape
    ? { op: "create", kind: "shape", subject: shape, ...(near ? { near } : {}) }
    : { op: "create", kind: "object", subject, ...(near ? { near } : {}) };
}

const CN_DIGITS: Readonly<Record<string, number>> = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };

/** "3""三""十二""二十"→数字；不认识返回 null */
export function parsePageNumber(raw: string): number | null {
  if (/^\d+$/.test(raw)) return Number(raw);
  const m = raw.match(/^([一二两三四五六七八九])?(十)?([一二三四五六七八九])?$/);
  if (!m || !raw) return null;
  if (!m[2]) return m[1] && !m[3] ? CN_DIGITS[m[1]] : null;
  return (m[1] ? CN_DIGITS[m[1]] : 1) * 10 + (m[3] ? CN_DIGITS[m[3]] : 0);
}

type Rule = (t: string) => CanvasOp[] | null;

const RULES: readonly Rule[] = [
  (t) =>
    /^(?:新建|新开|再开|开|加|添加|来)?(?:一|1)?(?:个|张)?(?:新的?)?(?:一)?(?:页|页面|画布)$/.test(t) && /新|开|加/.test(t)
      ? [{ op: "page", action: "new" }]
      : null,
  (t) => (/^(下一页|翻页|往后翻|向后翻|后一页|翻到下一页)$/.test(t) ? [{ op: "page", action: "next" }] : null),
  (t) => (/^(上一页|往前翻|向前翻|前一页|翻到上一页|回到上一页)$/.test(t) ? [{ op: "page", action: "prev" }] : null),
  (t) => {
    const m = t.match(/^(?:翻到|回到|切到|跳到|切换到|去|打开)?第(.+?)页$/);
    const index = m ? parsePageNumber(m[1]) : null;
    return index ? [{ op: "page", action: "goto", index }] : null;
  },
  (t) => (/^(清空|清屏|擦掉全部|全部删掉|清除画布)/.test(t) ? [{ op: "clear" }] : null),
  (t) => {
    if (!/流程图/.test(t)) return null;
    const body = t.replace(/^.*?流程图[：:，,\s]*/, "");
    const steps = body.split(/[，,、→>;；]|然后|再到|接着|最后/).map((s) => s.replace(/^(先|第.步)/, "").trim()).filter(Boolean);
    return steps.length >= 2 ? [{ op: "flowchart", steps: steps.slice(0, 12) }] : null;
  },
  (t) => {
    const m = t.match(/^(?:删除|删掉|去掉|擦掉|移除)(.+)$/);
    return m ? [{ op: "delete", target: cleanTarget(m[1]) }] : null;
  },
  (t) => {
    const m = t.match(/^(?:把)?(.+?)(放大|变大|缩小|变小|大|小)(?:一点|一些|点)?(一倍|两倍|三倍|一半)?$/);
    if (!m) return null;
    const bigger = /大/.test(m[2]);
    const factor = m[3] === "两倍" || m[3] === "一倍" ? 2 : m[3] === "三倍" ? 3 : m[3] === "一半" ? 0.5 : bigger ? 1.5 : 0.67;
    return [{ op: "resize", target: cleanTarget(m[1]), scale: bigger ? Math.max(factor, 1.1) : Math.min(factor, 0.9) }];
  },
  (t) => {
    const re = new RegExp(`^(?:把)?(.+?)(?:放到|移到|挪到|放在|移动到|搬到|放进|拖到)(.+?)的?(${PLACE_WORDS})(?:去|来)?$`);
    const m = t.match(re);
    return m ? [{ op: "move", target: cleanTarget(m[1]), to: { relativeTo: cleanTarget(m[2]), placement: placementOf(m[3]) } }] : null;
  },
  (t) => {
    const m = t.match(/^在(.+?)和(.+?)之间(?:画|连|加)(?:一条|一个)?(?:箭头|线|连线)(?:[，,]?(?:写上|标上|写|标注)[：:]?(.+))?$/)
      ?? t.match(/^(?:画一条箭头|画箭头|用箭头|连线|连接)?从?(.+?)(?:连到|指向|连接到|箭头到|连向)(.+?)(?:[，,]?(?:写上|标上|写|标注)[：:]?(.+))?$/);
    return m ? [{ op: "connect", from: cleanTarget(m[1]), to: cleanTarget(m[2]), ...(m[3] ? { label: m[3].trim() } : {}) }] : null;
  },
  (t) => {
    const m = t.match(/^(?:给|在)(.+?)(?:旁边|下面|上面)?(?:加上?|写上?|标上?)(?:一个|一段)?(?:文字|标注|标签|说明)?[：:，,]?(.+)$/);
    return m ? [{ op: "label", target: cleanTarget(m[1]), text: m[2].trim() }] : null;
  },
  (t) => {
    const m = t.match(/^(?:写上?|写一行|加一行字)[：:]?(.+)$/);
    return m ? [{ op: "create", kind: "text", subject: m[1].trim() }] : null;
  },
  (t) => {
    const re = new RegExp(`^在(.+?)的?(${PLACE_WORDS})(?:画|放|加)(.+)$`);
    const m = t.match(re);
    if (!m) return null;
    const op = createOp(m[3], { target: cleanTarget(m[1]), placement: placementOf(m[2]) });
    return op ? [op] : null;
  },
  (t) => {
    const m = t.match(/^(?:请|帮我)?(?:画|来|给我画|画出|创建|添加|加)(.+)$/);
    if (!m) return null;
    const op = createOp(m[1]);
    return op ? [op] : null;
  },
];

export function parseByRules(utterance: string): CanvasOp[] {
  const t = normalizeUtterance(utterance).replace(/^(请|帮我|麻烦)/, "");
  if (!t) return [];
  for (const rule of RULES) {
    const ops = rule(t);
    if (ops) return ops;
  }
  return [];
}

export function createRuleIntentProvider(): IntentProvider {
  return {
    id: "rule",
    async parse({ utterance }): Promise<IntentResult> {
      return { ops: parseByRules(utterance), rejected: 0 };
    },
  };
}
