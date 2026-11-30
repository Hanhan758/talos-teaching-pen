import { ICON_MAP, iconSpecFor } from "./icons/icon-map";
import { fetchIcon, pickIcon } from "./icons/iconify";
import { commandAfterWakeWord } from "./speech/web-speech";

describe("图标", () => {
  it("中文名词查表", () => {
    expect(iconSpecFor(" 服务器 ")).toBe("tabler:server");
    expect(iconSpecFor("外星人")).toBeUndefined();
    expect(Object.values(ICON_MAP).every((v) => /^[a-z]+(:[a-z0-9-]+)?$/.test(v))).toBe(true);
  });

  it("优先线条风图标集", () => {
    expect(pickIcon(["mdi:horse", "ph:horse", "tabler:horse"])).toBe("tabler:horse");
    expect(pickIcon(["other:x", "lucide:x"])).toBe("lucide:x");
    expect(pickIcon([])).toBeUndefined();
  });

  it("下载并缓存；英文词先搜索；失败不缓存", async () => {
    const urls: string[] = [];
    const ok = (async (url: string) => {
      urls.push(url);
      if (url.includes("/search")) return new Response(JSON.stringify({ icons: ["mdi:bird", "tabler:feather"] }));
      return new Response("<svg/>");
    }) as typeof fetch;
    await expect(fetchIcon("bird-test", ok)).resolves.toEqual({ id: "tabler:feather", svg: "<svg/>" });
    await fetchIcon("bird-test", ok);
    expect(urls).toHaveLength(2);
    expect(urls[1]).toBe("https://api.iconify.design/tabler/feather.svg");

    const notFound = (async () => new Response(JSON.stringify({ icons: [] }))) as typeof fetch;
    await expect(fetchIcon("nothing-test", notFound)).rejects.toThrow(/没有/);
    const down = (async () => new Response("x", { status: 500 })) as typeof fetch;
    await expect(fetchIcon("tabler:down-test", down)).rejects.toThrow(/下载失败/);
    await expect(fetchIcon("search-down-test", down)).rejects.toThrow(/搜索失败/);
    await expect(fetchIcon("tabler:down-test", ok)).resolves.toMatchObject({ id: "tabler:down-test" });
  });
});

describe("唤醒词", () => {
  it.each([
    ["画板，画一匹马", "画一匹马"],
    ["好的同学们 画板画板 把马放大", "把马放大"],
    ["小板 清空", "清空"],
    ["今天讲注意力机制", null],
    ["画板", null],
  ])("%s", (text, expected) => {
    expect(commandAfterWakeWord(text)).toBe(expected);
  });
});
