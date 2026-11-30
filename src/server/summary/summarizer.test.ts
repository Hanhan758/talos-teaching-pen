import type { ChatMessage, ChatModel } from "../llm/chat-model";
import { handleSummarize } from "./summary-routes";
import { createSummarizer, splitTranscript } from "./summarizer";

function fakeModel(reply: (messages: readonly ChatMessage[], call: number) => string) {
  const calls: (readonly ChatMessage[])[] = [];
  const model: ChatModel = {
    id: "fake:model",
    async complete(messages) {
      calls.push(messages);
      return reply(messages, calls.length);
    },
  };
  return { model, calls };
}

const FINAL = JSON.stringify({ title: "RAG 与知识库", overview: "讲了检索增强生成。", points: ["先检索再生成"], actions: ["下周交作业"] });

describe("长文切分", () => {
  it("短文不切，长文按句子切成不超过上限的段，且不丢字", () => {
    expect(splitTranscript("一句话。", 100)).toEqual(["一句话。"]);
    const text = Array.from({ length: 50 }, (_, i) => `第${i}句话说的是一些内容。`).join("");
    const parts = splitTranscript(text, 60);
    expect(parts.length).toBeGreaterThan(5);
    expect(parts.every((p) => p.length <= 60)).toBe(true);
    expect(parts.join("")).toBe(text);
  });

  it("没有标点的超长句子硬切", () => {
    const parts = splitTranscript("啊".repeat(130), 50);
    expect(parts.map((p) => p.length)).toEqual([50, 50, 30]);
  });
});

describe("对话总结", () => {
  it("短文一次调用直接出结构化总结", async () => {
    const { model, calls } = fakeModel(() => "```json\n" + FINAL + "\n```");
    const result = await createSummarizer(model).summarize("今天讲检索增强生成。");
    expect(calls).toHaveLength(1);
    expect(result).toEqual({ title: "RAG 与知识库", overview: "讲了检索增强生成。", points: ["先检索再生成"], actions: ["下周交作业"], chunks: 1 });
    expect(calls[0].at(-1)!.content).toContain("今天讲检索增强生成");
  });

  it("长文先分段提要再合并，合并时只看各段提要", async () => {
    const { model, calls } = fakeModel((messages) => (messages[0].content.includes("分段") ? "- 段落要点" : FINAL));
    const text = "这是一段很长的讲课内容。".repeat(40);
    const result = await createSummarizer(model, { chunkChars: 100 }).summarize(text);
    const chunkCalls = calls.filter((m) => m[0].content.includes("分段"));
    expect(chunkCalls.length).toBe(result.chunks);
    expect(result.chunks).toBeGreaterThan(3);
    const last = calls.at(-1)!;
    expect(last.at(-1)!.content).toContain("段落要点");
    expect(last.at(-1)!.content).not.toContain("这是一段很长的讲课内容");
    expect(result.title).toBe("RAG 与知识库");
  });

  it("模型没按 JSON 回复时，把原文当概述返回而不是报错", async () => {
    const { model } = fakeModel(() => "这节课主要讲了向量检索。");
    const result = await createSummarizer(model).summarize("讲向量检索");
    expect(result).toMatchObject({ title: "对话总结", overview: "这节课主要讲了向量检索。", points: [], actions: [] });
  });

  it("空白内容直接拒绝", async () => {
    const { model, calls } = fakeModel(() => FINAL);
    await expect(createSummarizer(model).summarize("   ")).rejects.toThrow(/没有可总结/);
    expect(calls).toHaveLength(0);
  });
});

describe("/api/summarize", () => {
  it("校验请求、没配模型给 501、模型出错给 502", async () => {
    const { model } = fakeModel(() => FINAL);
    const ok = await handleSummarize(createSummarizer(model), { transcript: "讲了 RAG" });
    expect(ok).toMatchObject({ status: 200, body: { title: "RAG 与知识库", provider: "fake:model" } });
    expect((await handleSummarize(createSummarizer(model), { transcript: "" })).status).toBe(400);
    expect((await handleSummarize(null, { transcript: "讲了 RAG" })).status).toBe(501);
    const broken: ChatModel = { id: "x", complete: async () => { throw new Error("超时"); } };
    const bad = await handleSummarize(createSummarizer(broken), { transcript: "讲了 RAG" });
    expect(bad).toMatchObject({ status: 502, body: { error: "超时" } });
  });
});
