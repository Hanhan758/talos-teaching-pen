import type { ChatModel } from "../llm/chat-model";
import { createRuleIntentProvider } from "./rule-intent-provider";
import { buildIntentMessages, createLlmIntentProvider, withFallback } from "./llm-intent-provider";

const fakeModel = (reply: string | Error): ChatModel & { seen: unknown[] } => {
  const seen: unknown[] = [];
  return {
    id: "fake:m",
    seen,
    async complete(messages) {
      seen.push(messages);
      if (reply instanceof Error) throw reply;
      return reply;
    },
  };
};

const canvas = { items: [{ id: "it_1", name: "马", kind: "object" as const, x: 10, y: 20, width: 150, height: 180 }] };

describe("大模型指令理解", () => {
  it("把画布摘要和老师的话发给模型，并校验输出", async () => {
    const model = fakeModel('```json\n[{"op":"move","target":"it_1","to":{"relativeTo":"圆","placement":"inside"}},{"op":"fly"}]\n```');
    const provider = createLlmIntentProvider(model);
    const result = await provider.parse({ utterance: "画板，把马放进圆里", canvas });
    expect(provider.id).toBe("llm:fake:m");
    expect(result.ops).toEqual([{ op: "move", target: "it_1", to: { relativeTo: "圆", placement: "inside" } }]);
    expect(result.rejected).toBe(1);
    const sent = JSON.stringify(model.seen[0]);
    expect(sent).toContain("id=it_1");
    expect(sent).toContain("老师说：把马放进圆里");
  });

  it("空话不调用模型", async () => {
    const model = fakeModel("[]");
    await expect(createLlmIntentProvider(model).parse({ utterance: "画板", canvas })).resolves.toEqual({ ops: [], rejected: 0 });
    expect(model.seen).toHaveLength(0);
  });

  it("空画布的摘要", () => {
    expect(buildIntentMessages("画马", { items: [] })[1].content).toContain("画布是空的");
  });

  it("模型失败或听不懂时改用规则兜底", async () => {
    const errors: unknown[] = [];
    const failing = withFallback(createLlmIntentProvider(fakeModel(new Error("timeout"))), createRuleIntentProvider(), (e) => errors.push(e));
    expect(failing.id).toBe("llm:fake:m+rule");
    await expect(failing.parse({ utterance: "画一匹马", canvas })).resolves.toEqual({ ops: [{ op: "create", kind: "object", subject: "马" }], rejected: 0 });
    expect(errors).toHaveLength(1);

    const empty = withFallback(createLlmIntentProvider(fakeModel("[]")), createRuleIntentProvider());
    await expect(empty.parse({ utterance: "画一个圆", canvas })).resolves.toMatchObject({ ops: [{ op: "create", kind: "shape" }] });

    const ok = withFallback(createLlmIntentProvider(fakeModel('[{"op":"clear"}]')), createRuleIntentProvider());
    await expect(ok.parse({ utterance: "随便", canvas })).resolves.toEqual({ ops: [{ op: "clear" }], rejected: 0 });
  });
});
