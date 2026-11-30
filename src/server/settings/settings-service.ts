// 设置页的后端：读写 config/providers.local.json、保存后立即生效、测试连通、保存新密钥。
// macOS 上密钥只进钥匙串；Windows 没有钥匙串，写进项目目录的 .env（已忽略提交）。
// 配置文件里只记"去哪里取"；返回给网页的也只有变量名和是否存在。
import { execFile } from "node:child_process";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { type ProvidersConfig, ProvidersConfigSchema, type SpeechConfig } from "../../shared/providers-config";
import { SETTINGS_KEYCHAIN_SERVICE, type SettingsInfo, type SettingsSection, type SettingsTestResult } from "../../shared/settings";
import { type CommandRunner, createSecretSource, QUYUAN_KEYCHAIN, readQuyuanSettings, runCommand, type SecretSource } from "../credentials";
import type { FetchLike } from "../llm/chat-model";
import { createChatModel } from "../llm/registry";
import { createTranscriber } from "../speech/openai-transcribe";
import { createQwenRealtimeProvider } from "../speech/qwen-realtime";

/** 把输入经标准输入交给命令（密钥不出现在进程参数里） */
export type InputRunner = (file: string, args: readonly string[], input: string) => Promise<void>;

export const runWithInput: InputRunner = (file, args, input) =>
  new Promise((resolve, reject) => {
    const child = execFile(file, [...args], { timeout: 60_000 }, (error) => (error ? reject(error) : resolve()));
    child.stdin?.end(input);
  });

export const SecretNameSchema = z.string().regex(/^[A-Za-z][A-Za-z0-9_.-]{0,63}$/, "名称只能用字母、数字和 _ . -");
// 钥匙串交互模式按空格和引号分词，所以密钥限定为常见的可见 ASCII 字符
export const SecretValueSchema = z.string().min(8, "密钥太短").max(512).regex(/^[\x21\x23-\x5b\x5d-\x7e]+$/, "密钥里不能有空格、引号或反斜杠");

const KEY_LIKE = /(KEY|TOKEN|SECRET)$/;

/** 在 .env 里写入或替换一行 NAME=value，其他行原样保留 */
function writeEnvValue(file: string, name: string, value: string): void {
  const lines = existsSync(file) ? readFileSync(file, "utf8").split(/\r?\n/).filter((l, i, all) => l !== "" || i < all.length - 1) : [];
  const line = `${name}=${value}`;
  const at = lines.findIndex((l) => l.startsWith(`${name}=`));
  const next = at >= 0 ? lines.map((l, i) => (i === at ? line : l)) : [...lines, line];
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, next.join("\n") + "\n", { mode: 0o600 });
  renameSync(tmp, file);
}

export interface SettingsServiceOptions {
  root: string;
  env: NodeJS.ProcessEnv;
  /** 保存成功后用新配置重建模型接口 */
  apply(config: ProvidersConfig): void;
  run?: CommandRunner;
  runInput?: InputRunner;
  fetch?: FetchLike;
  testTimeoutMs?: number;
  /** 默认取 process.platform；测试时可指定 */
  platform?: NodeJS.Platform;
}

export function createSettingsService(o: SettingsServiceOptions) {
  const windows = (o.platform ?? process.platform) === "win32";
  const run = o.run ?? runCommand;
  const runInput = o.runInput ?? runWithInput;
  const localFile = join(o.root, "config/providers.local.json");
  const defaultFile = join(o.root, "config/providers.json");
  const freshSecrets = (): SecretSource => createSecretSource(o.env, run);

  function readConfig(): { config: ProvidersConfig; source: "local" | "default" } {
    const source = existsSync(localFile) ? "local" : "default";
    const raw = JSON.parse(readFileSync(source === "local" ? localFile : defaultFile, "utf8"));
    return { config: ProvidersConfigSchema.parse(raw), source };
  }

  async function quyuanStatus(): Promise<SettingsInfo["quyuan"]> {
    if (windows) return { keyAvailable: false };
    // 只查钥匙串条目在不在（不加 -w，不读密钥本身）
    const keyAvailable = await run("security", ["find-generic-password", "-s", QUYUAN_KEYCHAIN.service, "-a", QUYUAN_KEYCHAIN.account])
      .then(() => true, () => false);
    const settings = await readQuyuanSettings(run).catch(() => null);
    return { keyAvailable, workspaceId: settings?.workspaceId, region: settings?.region };
  }

  async function timed(task: () => Promise<string>): Promise<SettingsTestResult> {
    const t0 = performance.now();
    const elapsed = () => Math.round(performance.now() - t0);
    try {
      return { ok: true, message: await task(), elapsedMs: elapsed() };
    } catch (e) {
      return { ok: false, message: e instanceof Error ? e.message : String(e), elapsedMs: elapsed() };
    }
  }

  function testSpeech(config: SpeechConfig, secrets: SecretSource): Promise<string> {
    if (config.provider === "web-speech") return Promise.resolve("浏览器自带识别不需要测试；国内网络下可能用不了");
    if (config.provider === "openai-transcribe") {
      // 发半秒静音：能返回结果就说明地址、模型和密钥都对
      const transcribe = createTranscriber(config, { secrets, fetch: o.fetch });
      return transcribe(new Int16Array(8000), 16_000).then(() => `${config.model} 可用`);
    }
    const provider = createQwenRealtimeProvider(
      { ...config, connectTimeoutMs: Math.min(config.connectTimeoutMs, o.testTimeoutMs ?? 15_000) },
      { secrets, quyuanSettings: () => readQuyuanSettings(run) },
    );
    return new Promise((resolve, reject) => {
      let done = false;
      const stream = provider.open({
        state: (state) => {
          if (state !== "listening" || done) return;
          done = true;
          stream.close();
          resolve("千问 Realtime 连接成功，转写会话已就绪");
        },
        text: () => {},
        error: (message) => {
          if (done) return;
          done = true;
          stream.close();
          reject(new Error(message));
        },
      });
    });
  }

  return {
    async info(): Promise<SettingsInfo> {
      const { config, source } = readConfig();
      const envKeys = Object.keys(o.env).filter((k) => KEY_LIKE.test(k) && /^[A-Z][A-Z0-9_]*$/.test(k) && o.env[k]).sort();
      return { config, source, envKeys, quyuan: await quyuanStatus(), keychainService: SETTINGS_KEYCHAIN_SERVICE, secretStorage: windows ? "env-file" : "keychain" };
    },

    save(input: unknown): ProvidersConfig {
      const parsed = ProvidersConfigSchema.safeParse(input);
      if (!parsed.success) throw new Error("设置有误：" + parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("；"));
      // 先套用再落盘：新配置组装失败时不留下坏文件
      o.apply(parsed.data);
      const tmp = `${localFile}.${process.pid}.tmp`;
      writeFileSync(tmp, JSON.stringify(parsed.data, null, 2) + "\n");
      renameSync(tmp, localFile);
      return parsed.data;
    },

    test(section: SettingsSection, input: unknown): Promise<SettingsTestResult> {
      const parsed = ProvidersConfigSchema.safeParse(input);
      if (!parsed.success) return Promise.resolve({ ok: false, message: "设置有误：" + parsed.error.issues[0]?.message, elapsedMs: 0 });
      const config = parsed.data;
      const secrets = freshSecrets();
      if (section === "speech") return timed(() => testSpeech(config.speech, secrets));
      const part = config[section];
      if (part.provider !== "llm") return timed(async () => (section === "intent" ? "规则解析在本机运行，不需要测试" : "未启用模型现画"));
      const model = createChatModel(part.model, secrets, o.fetch);
      return timed(async () => {
        const reply = await model.complete([{ role: "user", content: "连通测试，只回复两个字：收到" }], {
          maxTokens: 16,
          signal: AbortSignal.timeout(o.testTimeoutMs ?? 20_000),
        });
        return `${part.model.model} 可用，回复「${reply.trim().slice(0, 20)}」`;
      });
    },

    async saveSecret(name: unknown, value: unknown) {
      const account = SecretNameSchema.parse(name);
      const secret = SecretValueSchema.parse(value);
      if (windows) {
        const envName = account.toUpperCase().replace(/[^A-Z0-9]/g, "_") + "_API_KEY";
        writeEnvValue(join(o.root, ".env"), envName, secret);
        // 后端启动时读过一次 .env；这里同步改内存里的那份，保存后不用重启就能用
        o.env[envName] = secret;
        return { env: envName };
      }
      await runInput("security", ["-i"], `add-generic-password -U -s ${SETTINGS_KEYCHAIN_SERVICE} -a ${account} -w ${secret}\n`);
      return { keychain: { service: SETTINGS_KEYCHAIN_SERVICE, account } };
    },
  };
}

export type SettingsService = ReturnType<typeof createSettingsService>;
