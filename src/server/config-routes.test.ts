import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSecretSource } from "./credentials";
import { buildProviders, readEnvFile, loadProvidersConfig, ProvidersConfigSchema } from "./config";
import { handleDrawSvg, handleIntent, handleProviders } from "./routes";

const noSecrets = (env: NodeJS.ProcessEnv = {}) => createSecretSource(env, async () => { throw new Error("no keychain"); });
const defaults = { intent: { provider: "rule" }, drawing: { provider: "none" }, speech: { provider: "web-speech" } };

function tempRoot(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "tp-"));
  mkdirSync(join(root, "config"));
  for (const [name, body] of Object.entries(files)) writeFileSync(join(root, name), body);
  return root;
}

describe("模型配置", () => {
  it("默认读 providers.json，有 local 时优先", () => {
    const root = tempRoot({ "config/providers.json": JSON.stringify(defaults) });
    expect(loadProvidersConfig(root).intent.provider).toBe("rule");
    writeFileSync(join(root, "config/providers.local.json"), JSON.stringify({
      ...defaults,
      intent: { provider: "llm", model: { adapter: "openai-compatible", model: "m", baseUrl: "http://127.0.0.1:1/v1" } },
    }));
    const cfg = loadProvidersConfig(root);
    expect(cfg.intent.provider).toBe("llm");
    expect(cfg.intent.provider === "llm" && cfg.intent.fallbackToRule).toBe(true);
  });

  it("配置有误时给出可读的错误", () => {
    const root = tempRoot({ "config/providers.json": JSON.stringify({ ...defaults, intent: { provider: "magic" } }) });
    expect(() => loadProvidersConfig(root)).toThrow(/配置有误/);
    expect(ProvidersConfigSchema.safeParse({ ...defaults, drawing: { provider: "llm", model: { adapter: "anthropic", model: "m", apiKeyEnv: "bad-name" } } }).success).toBe(false);
  });

  it("读取 .env，不改动进程环境变量", () => {
    expect(readEnvFile(tempRoot({ ".env": "TP_TEST_KEY=abc\n" }))).toEqual({ TP_TEST_KEY: "abc" });
    expect(process.env.TP_TEST_KEY).toBeUndefined();
    expect(readEnvFile(tempRoot({}))).toEqual({});
  });

  it("组装三类接口", () => {
    const rule = buildProviders(ProvidersConfigSchema.parse(defaults), noSecrets());
    expect([rule.intent.id, rule.drawing.id, rule.speechId]).toEqual(["rule", "none", "web-speech"]);
    const llm = buildProviders(ProvidersConfigSchema.parse({
      intent: { provider: "llm", fallbackToRule: false, model: { adapter: "anthropic", model: "claude-haiku-5-5", apiKeyEnv: "A_KEY" } },
      drawing: { provider: "llm", model: { adapter: "openai-compatible", model: "m", baseUrl: "https://x/v1" } },
      speech: { provider: "qwen-realtime", useQuyuanSettings: true },
    }), noSecrets({ A_KEY: "k" }));
    expect([llm.intent.id, llm.drawing.id, llm.speechId]).toEqual(["llm:anthropic:claude-haiku-5-5", "llm:openai-compatible:m", "qwen-realtime:qwen3-asr-flash-realtime"]);
        expect(rule.speech).toBeNull();
    const asr = buildProviders(ProvidersConfigSchema.parse({
      ...defaults,
      speech: { provider: "openai-transcribe", baseUrl: "https://x/v1", model: "whisper-1", silenceMs: 500 },
    }), noSecrets());
    expect(asr.speechId).toBe("openai-transcribe:whisper-1");
    expect(ProvidersConfigSchema.safeParse({ ...defaults, speech: { provider: "qwen-realtime", url: "http://x" } }).success).toBe(false);
  });

  it("模型失败时记录日志并兜底", async () => {
    const logs: string[] = [];
    const failingFetch = async () => new Response("down", { status: 503 });
    const p = buildProviders(ProvidersConfigSchema.parse({
      ...defaults, intent: { provider: "llm", model: { adapter: "openai-compatible", model: "m", baseUrl: "https://x/v1" } },
    }), noSecrets(), (m) => logs.push(m), failingFetch);
    await expect(p.intent.parse({ utterance: "画一匹马", canvas: { items: [] } })).resolves.toMatchObject({ ops: [{ subject: "马" }] });
    expect(logs[0]).toMatch(/规则兜底.*503/);
  });
});

describe("接口路由", () => {
  const providers = buildProviders(ProvidersConfigSchema.parse(defaults), noSecrets());

  it("/api/intent", async () => {
    const ok = await handleIntent(providers, { utterance: "画一个圆", canvas: { items: [] } });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ ops: [{ op: "create", kind: "shape", subject: "ellipse" }], provider: "rule" });
    expect((await handleIntent(providers, { utterance: "" })).status).toBe(400);
    const broken = { ...providers, intent: { id: "x", parse: async () => { throw new Error("boom"); } } };
    expect(await handleIntent(broken, { utterance: "画", canvas: { items: [] } })).toMatchObject({ status: 502, body: { error: "boom" } });
  });

  it("/api/draw-svg", async () => {
    expect(await handleDrawSvg(providers, { subject: "马" })).toMatchObject({ status: 501, body: { provider: "none" } });
    expect((await handleDrawSvg(providers, {})).status).toBe(400);
    const drawing = { id: "llm:x", drawSvg: async () => "<svg/>" };
    expect(await handleDrawSvg({ ...providers, drawing }, { subject: "马" })).toMatchObject({ status: 200, body: { svg: "<svg/>" } });
    const failing = { id: "llm:x", drawSvg: async () => { throw new Error("bad"); } };
    expect((await handleDrawSvg({ ...providers, drawing: failing }, { subject: "马" })).status).toBe(502);
  });

  it("/api/providers", () => {
    expect(handleProviders(providers)).toEqual({ status: 200, body: { intent: "rule", drawing: "none", speech: "web-speech", summary: "none", speechMode: "browser" } });
  });
});
