import { wrapLines } from "./note";

describe("总结卡片折行", () => {
  it("短行不动，长行按宽度折开且不丢字", () => {
    expect(wrapLines("【标题】\n短句", 10)).toEqual(["【标题】", "短句"]);
    const long = "一二三四五六七八九十一二三四五";
    const lines = wrapLines(long, 10);
    expect(lines).toEqual(["一二三四五六七八九十", "一二三四五"]);
  });

  it("编号和圆点的续行缩进到正文", () => {
    const lines = wrapLines("1. 甲乙丙丁戊己庚辛壬癸子丑", 10);
    expect(lines[0].startsWith("1. ")).toBe(true);
    expect(lines.slice(1).every((l) => l.startsWith("    "))).toBe(true);
    expect(lines.map((l) => l.trim()).join("").replace("1. ", "")).toBe("甲乙丙丁戊己庚辛壬癸子丑");
  });

  it("英文数字按半宽计算，一行能放更多", () => {
    expect(wrapLines("a".repeat(18), 10)).toHaveLength(1);
    expect(wrapLines("一".repeat(18), 10)).toHaveLength(2);
  });
});
