import { createTranscriptStore, summaryToText, transcriptChars, transcriptText, type KeyValueStore } from "./transcript";

function memory(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, get: (k) => data.get(k) ?? null, set: (k, v) => void data.set(k, v) };
}

describe("对话记录", () => {
  it("只在录制时记定稿的句子，画图指令和空句不记，未定稿的只显示不保存", () => {
    let t = 1000;
    const store = createTranscriptStore(memory(), () => ++t);
    store.heard("没开始录", true);
    expect(store.state.entries).toEqual([]);
    store.setRecording(true);
    expect(store.state.startedAt).toBe(1001);
    store.heard("今天讲", false);
    expect(store.state.partial).toBe("今天讲");
    store.heard("今天讲检索增强生成。", true);
    store.heard("画板，画一台服务器", true);
    store.heard("   ", true);
    store.heard("它先检索再生成。", true);
    expect(store.state.partial).toBe("");
    expect(transcriptText(store.state)).toBe("今天讲检索增强生成。\n它先检索再生成。");
    expect(transcriptChars(store.state)).toBe(18);
    store.setRecording(false);
    store.heard("停了以后不记", true);
    expect(store.state.entries).toHaveLength(2);
  });

  it("刷新后已记内容还在，但不自动继续录；清空后重新计时", () => {
    const storage = memory();
    const a = createTranscriptStore(storage, () => 5);
    a.setRecording(true);
    a.heard("第一句。", true);
    const b = createTranscriptStore(storage, () => 9);
    expect(b.state).toMatchObject({ recording: false, entries: [{ at: 5, text: "第一句。" }], startedAt: 5 });
    b.setRecording(true);
    b.clear();
    expect(b.state).toMatchObject({ recording: true, entries: [], startedAt: 9 });
  });

  it("存储坏掉或不可用时照常工作", () => {
    const broken: KeyValueStore = { get: () => "{oops", set: () => { throw new Error("满了"); } };
    const store = createTranscriptStore(broken);
    store.setRecording(true);
    store.heard("还能记。", true);
    expect(store.state.entries).toHaveLength(1);
    expect(createTranscriptStore(null).state.entries).toEqual([]);
  });

  it("订阅能收到变化，退订后不再收到", () => {
    const store = createTranscriptStore(null);
    const seen: number[] = [];
    const off = store.subscribe((s) => seen.push(s.entries.length));
    store.setRecording(true);
    store.heard("一句。", true);
    off();
    store.heard("两句。", true);
    expect(seen).toEqual([0, 1]);
  });
});

describe("总结排版", () => {
  it("标题、概述、编号要点、结论待办依次排开，空的部分省略", () => {
    expect(summaryToText({ title: "RAG", overview: "讲了检索增强。", points: ["先检索", "再生成"], actions: ["交作业"], chunks: 1 }))
      .toBe("【RAG】\n讲了检索增强。\n\n要点\n1. 先检索\n2. 再生成\n\n结论与待办\n· 交作业");
    expect(summaryToText({ title: "空", overview: "", points: [], actions: [], chunks: 1 })).toBe("【空】");
  });
});
