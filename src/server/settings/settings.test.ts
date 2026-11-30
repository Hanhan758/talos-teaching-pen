import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { WebSocketServer } from "ws";
import { isLocalRequest, startTeachingPen } from "../app";
import type { CommandRunner } from "../credentials";
import { handleSettings } from "./settings-routes";
import { createSettingsService, type InputRunner } from "./settings-service";

const defaults = { intent: { provider: "rule" }, drawing: { provider: "none" }, speech: { provider: "web-speech" } };
const llm = (baseUrl = "https://x/v1") => ({ provider: "llm", model: { adapter: "openai-compatible", model: "m", baseUrl, apiKey: { env: "X_KEY" } } });

function project() {
  const root = mkdtempSync(join(tmpdir(), "tp-set-"));
  mkdirSync(join(root, "config"));
  writeFileSync(join(root, "config/providers.json"), JSON.stringify(defaults));
  return root;
}

// 假钥匙串：屈原条目存在；defaults 里有业务空间
const run: CommandRunner = async (file, args) => {
  if (file === "security" && args[2] === "md.talos.quyuan") return args.includes("-w") ? "qk\n" : "attrs";
  if (file === "defaults" && args[2] === "quyuan.workspace-id") return "ws1\n";
  throw new Error("missing");
};

function service(root: string, extra: Partial<Parameters<typeof createSettingsService>[0]> = {}) {
  const applied: unknown[] = [];
  const svc = createSettingsService({ root, platform: "darwin", env: { X_KEY: "k", HOME: "/x", Y_TOKEN: "" }, apply: (c) => void applied.push(c), run, ...extra });
  return { svc, applied };
}

describe("设置服务", () => {
  it("读取：没保存过时显示默认配置，只报环境变量名和屈原状态", async () => {
    const { svc } = service(project());
    const info = await svc.info();
    expect(info).toMatchObject({ source: "default", envKeys: ["X_KEY"], quyuan: { keyAvailable: true, workspaceId: "ws1", region: "cn-beijing" } });
    expect(JSON.stringify(info)).not.toContain("qk");
  });

  it("保存：校验后立即生效并写入 local 文件；有误时不落盘也不生效", async () => {
    const root = project();
    const { svc, applied } = service(root);
    expect(() => svc.save({ ...defaults, intent: { provider: "magic" } })).toThrow(/设置有误/);
    expect(applied).toHaveLength(0);
    expect(existsSync(join(root, "config/providers.local.json"))).toBe(false);
    svc.save({ ...defaults, intent: llm() });
    expect(applied).toHaveLength(1);
    expect(JSON.parse(readFileSync(join(root, "config/providers.local.json"), "utf8")).intent.fallbackToRule).toBe(true);
    expect((await svc.info()).source).toBe("local");
    const failing = createSettingsService({ root, env: {}, run, apply: () => { throw new Error("组装失败"); } });
    expect(() => failing.save(defaults)).toThrow("组装失败");
    expect(JSON.parse(readFileSync(join(root, "config/providers.local.json"), "utf8")).intent.provider).toBe("llm");
  });

  it("测试大模型连通：成功给出回复，失败给出原因", async () => {
    const ok = service(project(), { fetch: async () => Response.json({ choices: [{ message: { content: "收到" } }] }) }).svc;
    await expect(ok.test("intent", { ...defaults, intent: llm() })).resolves.toMatchObject({ ok: true, message: expect.stringContaining("收到") });
    await expect(ok.test("drawing", { ...defaults, drawing: llm() })).resolves.toMatchObject({ ok: true });
    await expect(ok.test("intent", defaults)).resolves.toMatchObject({ ok: true, message: expect.stringContaining("规则") });
    await expect(ok.test("drawing", defaults)).resolves.toMatchObject({ ok: true, message: expect.stringContaining("未启用") });
    await expect(ok.test("intent", { intent: 1 })).resolves.toMatchObject({ ok: false });
    const bad = service(project(), { fetch: async () => new Response("no", { status: 401 }) }).svc;
    await expect(bad.test("intent", { ...defaults, intent: llm() })).resolves.toMatchObject({ ok: false, message: expect.stringContaining("401") });
  });

  it("测试语音：浏览器识别直接通过，整段转写发静音，千问等到会话就绪", async () => {
    const posted: string[] = [];
    const { svc } = service(project(), { fetch: async (url) => (posted.push(String(url)), Response.json({ text: "" })) });
    await expect(svc.test("speech", defaults)).resolves.toMatchObject({ ok: true });
    const asr = { ...defaults, speech: { provider: "openai-transcribe", baseUrl: "https://asr/v1", model: "w" } };
    await expect(svc.test("speech", asr)).resolves.toMatchObject({ ok: true, message: "w 可用" });
    expect(posted).toEqual(["https://asr/v1/audio/transcriptions"]);

    const wss = new WebSocketServer({ port: 0, host: "127.0.0.1" });
    await new Promise((r) => wss.once("listening", r));
    wss.on("connection", (ws) => {
      ws.on("message", () => ws.send(JSON.stringify({ type: "session.updated" })));
      ws.send(JSON.stringify({ type: "session.created" }));
    });
    const url = `ws://127.0.0.1:${(wss.address() as AddressInfo).port}`;
    await expect(svc.test("speech", { ...defaults, speech: { provider: "qwen-realtime", url } })).resolves.toMatchObject({ ok: true });
    await expect(svc.test("speech", { ...defaults, speech: { provider: "qwen-realtime", url, apiKey: { env: "NOPE" } } }))
      .resolves.toMatchObject({ ok: false, message: expect.stringContaining("NOPE") });
    await new Promise((r) => wss.close(r));
  });

  it("存密钥：经标准输入交给钥匙串，名称和内容都要校验", async () => {
    const calls: { args: readonly string[]; input: string }[] = [];
    const runInput: InputRunner = async (_f, args, input) => void calls.push({ args, input });
    const { svc } = service(project(), { runInput });
    await expect(svc.saveSecret("deepseek", "sk-abcdef123456")).resolves.toEqual({ keychain: { service: "talos-teaching-pen", account: "deepseek" } });
    expect(calls[0].args).toEqual(["-i"]);
    expect(calls[0].input).toBe("add-generic-password -U -s talos-teaching-pen -a deepseek -w sk-abcdef123456\n");
    await expect(svc.saveSecret("bad name", "sk-abcdef123456")).rejects.toThrow();
    await expect(svc.saveSecret("ok", "has space 12345")).rejects.toThrow();
    await expect(svc.saveSecret("ok", 'quote"1234567')).rejects.toThrow();
    await expect(svc.saveSecret("ok", "short")).rejects.toThrow();
    expect(calls).toHaveLength(1);
  });
});

describe("Windows 存密钥", () => {
  it("没有钥匙串时写进项目的 .env 并立即可用，同名的覆盖、其他行保留", async () => {
    const root = project();
    writeFileSync(join(root, ".env"), "OTHER=1\nDASHSCOPE_API_KEY=old-key-123\n");
    const env: NodeJS.ProcessEnv = {};
    const svc = createSettingsService({ root, env, apply: () => {}, run, platform: "win32", runInput: async () => { throw new Error("不该调钥匙串"); } });
    expect(await svc.info()).toMatchObject({ secretStorage: "env-file", quyuan: { keyAvailable: false } });
    await expect(svc.saveSecret("dashscope", "sk-new-key-456")).resolves.toEqual({ env: "DASHSCOPE_API_KEY" });
    await expect(svc.saveSecret("my.deepseek", "sk-deep-789xx")).resolves.toEqual({ env: "MY_DEEPSEEK_API_KEY" });
    expect(readFileSync(join(root, ".env"), "utf8")).toBe("OTHER=1\nDASHSCOPE_API_KEY=sk-new-key-456\nMY_DEEPSEEK_API_KEY=sk-deep-789xx\n");
    expect(env.DASHSCOPE_API_KEY).toBe("sk-new-key-456");
    await expect(svc.saveSecret("bad name", "sk-abcdef123456")).rejects.toThrow();
  });
});

describe("设置接口", () => {
  it("路由分派与错误", async () => {
    const root = project();
    const { svc } = service(root, { runInput: async () => {} });
    const body = (b: unknown) => async () => b;
    expect(await handleSettings(svc, "GET", "/api/pages", body({}))).toBeNull();
    expect((await handleSettings(svc, "GET", "/api/settings?x=1", body({})))?.status).toBe(200);
    expect((await handleSettings(svc, "PUT", "/api/settings", body({ config: defaults })))?.status).toBe(200);
    expect(await handleSettings(svc, "PUT", "/api/settings", body({ config: {} }))).toMatchObject({ status: 400, body: { error: expect.stringContaining("设置有误") } });
    expect((await handleSettings(svc, "POST", "/api/settings/test", body({ section: "speech", config: defaults })))?.body).toMatchObject({ ok: true });
    expect((await handleSettings(svc, "POST", "/api/settings/test", body({ section: "x" })))?.status).toBe(400);
    expect((await handleSettings(svc, "POST", "/api/settings/secret", body({ name: "a", value: "sk-12345678" })))?.body).toMatchObject({ credential: { keychain: { account: "a" } } });
    expect(await handleSettings(svc, "POST", "/api/settings/secret", body({ name: "a b", value: "x" }))).toMatchObject({ status: 400 });
    expect((await handleSettings(svc, "DELETE", "/api/settings", body({})))?.status).toBe(404);
  });

  it("只接受本机页面", () => {
    expect(isLocalRequest("127.0.0.1:5336", undefined)).toBe(true);
    expect(isLocalRequest("localhost:5334", "http://localhost:5334")).toBe(true);
    expect(isLocalRequest("[::1]:5336", "http://127.0.0.1:5336")).toBe(true);
    expect(isLocalRequest("evil.example:5336", undefined)).toBe(false);
    expect(isLocalRequest("127.0.0.1:5336", "https://evil.example")).toBe(false);
    expect(isLocalRequest(undefined, undefined)).toBe(false);
  });

  it("保存后新请求立即用新配置", async () => {
    const root = project();
    const pen = await startTeachingPen({ root, port: 0, env: {} });
    const put = await fetch(pen.url + "/api/settings", {
      method: "PUT", headers: { "content-type": "application/json" },
      body: JSON.stringify({ config: { ...defaults, speech: { provider: "qwen-realtime", workspaceId: "w" } } }),
    });
    expect(put.status).toBe(200);
    expect(await (await fetch(pen.url + "/api/providers")).json()).toMatchObject({ speechMode: "server" });
    const evil = await fetch(pen.url + "/api/settings", { headers: { origin: "https://evil.example" } });
    expect(evil.status).toBe(403);
    await pen.close();
  });
});
