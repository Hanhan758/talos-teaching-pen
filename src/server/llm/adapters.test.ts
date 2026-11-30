import { createAnthropicModel } from "./anthropic";
import { createSecretSource } from "../credentials";
import { keyGetter, ModelError } from "./chat-model";
import { createOpenAICompatibleModel } from "./openai-compatible";
import { createChatModel, extractJson } from "./registry";

function fakeFetch(status: number, body: unknown) {
  const calls: { url: string; init: RequestInit }[] = [];
  const impl = async (url: string, init?: RequestInit) => {
    calls.push({ url, init: init ?? {} });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  };
  return { impl, calls };
}

const key = (k?: string) => async () => k;
const secrets = (env: Record<string, string>, keychain: Record<string, string> = {}) =>
  createSecretSource(env, async (_file, args) => {
    const value = keychain[`${args[2]}/${args[4]}`];
    if (!value) throw new Error("not found");
    return value + "\n";
  });

const messages = [
  { role: "system" as const, content: "sys" },
  { role: "user" as const, content: "hi" },
];

describe("OpenAI 兼容适配器", () => {
  it("发送标准请求并取回文本", async () => {
    const f = fakeFetch(200, { choices: [{ message: { content: "ok" } }] });
    const model = createOpenAICompatibleModel({ adapter: "openai-compatible", model: "deepseek-chat", baseUrl: "https://api.example.com/v1/" }, key("k"), f.impl);
    expect(model.id).toBe("openai-compatible:deepseek-chat");
    await expect(model.complete(messages, { maxTokens: 10 })).resolves.toBe("ok");
    expect(f.calls[0].url).toBe("https://api.example.com/v1/chat/completions");
    expect((f.calls[0].init.headers as Record<string, string>).authorization).toBe("Bearer k");
    const body = JSON.parse(String(f.calls[0].init.body));
    expect(body).toMatchObject({ model: "deepseek-chat", max_tokens: 10, messages });
  });

  it("本地模型可以不带密钥", async () => {
    const f = fakeFetch(200, { choices: [{ message: { content: "ok" } }] });
    const model = createOpenAICompatibleModel({ adapter: "openai-compatible", model: "qwen", baseUrl: "http://127.0.0.1:11434/v1" }, key(), f.impl);
    await model.complete(messages);
    expect((f.calls[0].init.headers as Record<string, string>).authorization).toBeUndefined();
  });

  it("错误状态与缺少内容都报错", async () => {
    const bad = createOpenAICompatibleModel({ adapter: "openai-compatible", model: "m", baseUrl: "https://x" }, key("k"), fakeFetch(401, "nope").impl);
    await expect(bad.complete(messages)).rejects.toThrow(/401/);
    const empty = createOpenAICompatibleModel({ adapter: "openai-compatible", model: "m", baseUrl: "https://x" }, key("k"), fakeFetch(200, {}).impl);
    await expect(empty.complete(messages)).rejects.toThrow(/没有文本/);
    expect(() => createOpenAICompatibleModel({ adapter: "openai-compatible", model: "m" }, key("k"))).toThrow(/baseUrl/);
  });
});

describe("Anthropic 适配器", () => {
  it("system 单独放、拼接文本块", async () => {
    const f = fakeFetch(200, { content: [{ type: "text", text: "a" }, { type: "text", text: "b" }] });
    const model = createAnthropicModel({ adapter: "anthropic", model: "claude-haiku-5-5" }, key("k"), f.impl);
    await expect(model.complete(messages)).resolves.toBe("ab");
    expect(f.calls[0].url).toBe("https://api.anthropic.com/v1/messages");
    const body = JSON.parse(String(f.calls[0].init.body));
    expect(body.system).toBe("sys");
    expect(body.messages).toEqual([{ role: "user", content: "hi" }]);
    expect((f.calls[0].init.headers as Record<string, string>)["x-api-key"]).toBe("k");
  });

  it("没有密钥或出错时报错", async () => {
    await expect(createAnthropicModel({ adapter: "anthropic", model: "m" }, key()).complete(messages)).rejects.toThrow(/密钥/);
    const bad = createAnthropicModel({ adapter: "anthropic", model: "m" }, key("k"), fakeFetch(500, "boom").impl);
    await expect(bad.complete(messages)).rejects.toThrow(/500/);
    const empty = createAnthropicModel({ adapter: "anthropic", model: "m" }, key("k"), fakeFetch(200, { content: [] }).impl);
    await expect(empty.complete(messages)).rejects.toThrow(/没有文本/);
  });
});

describe("模型注册与工具函数", () => {
  it("按配置创建并读取环境变量里的密钥", async () => {
    const f = fakeFetch(200, { choices: [{ message: { content: "x" } }] });
    const model = createChatModel({ adapter: "openai-compatible", model: "m", baseUrl: "https://x", apiKeyEnv: "MY_KEY", headers: { "x-gateway": "teach" } }, secrets({ MY_KEY: "secret" }), f.impl);
    await model.complete(messages);
    const headers = f.calls[0].init.headers as Record<string, string>;
    expect(headers.authorization).toBe("Bearer secret");
    expect(headers["x-gateway"]).toBe("teach");
  });

  it("密钥可以来自钥匙串或屈原模块", async () => {
    const f = fakeFetch(200, { choices: [{ message: { content: "x" } }] });
    const store = secrets({}, { "svc/acc": "from-keychain", "md.talos.quyuan/aliyun-api-key": "from-quyuan" });
    await createChatModel({ adapter: "openai-compatible", model: "m", baseUrl: "https://x", apiKey: { keychain: { service: "svc", account: "acc" } } }, store, f.impl).complete(messages);
    await createChatModel({ adapter: "openai-compatible", model: "m", baseUrl: "https://x", apiKey: { quyuan: true } }, store, f.impl).complete(messages);
    expect(f.calls.map((c) => (c.init.headers as Record<string, string>).authorization)).toEqual(["Bearer from-keychain", "Bearer from-quyuan"]);
  });

  it("缺密钥、未知适配器报错", async () => {
    await expect(keyGetter({ adapter: "anthropic", model: "m", apiKeyEnv: "NOPE" }, secrets({}))()).rejects.toThrow(ModelError);
    await expect(keyGetter({ adapter: "anthropic", model: "m", apiKey: { quyuan: true } }, secrets({}))()).rejects.toThrow(/屈原模块/);
    await expect(keyGetter({ adapter: "openai-compatible", model: "m" }, secrets({}))()).resolves.toBeUndefined();
    expect(() => createChatModel({ adapter: "bogus" as never, model: "m" }, secrets({}))).toThrow(/未知/);
  });

  it("从回复里提取 JSON", () => {
    expect(extractJson('```json\n[{"op":"clear"}]\n```')).toEqual([{ op: "clear" }]);
    expect(extractJson('好的：{"ops":[]} 完成')).toEqual({ ops: [] });
    expect(() => extractJson("没有")).toThrow(/没有 JSON/);
    expect(() => extractJson("[1, 2")).toThrow(/不完整/);
    expect(() => extractJson("[1,,]")).toThrow(/无法解析/);
  });
});
