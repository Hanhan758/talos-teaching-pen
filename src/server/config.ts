// 读取模型配置并组装三类接口。换模型只改 config/providers.local.json（或 providers.json），不改代码。
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { join } from "node:path";
import { type ProvidersConfig, ProvidersConfigSchema } from "../shared/providers-config";
import { readQuyuanSettings, type CommandRunner, runCommand, type SecretSource } from "./credentials";
import type { FetchLike } from "./llm/chat-model";
import { createOpenAITranscribeProvider } from "./speech/openai-transcribe";
import { createQwenRealtimeProvider } from "./speech/qwen-realtime";
import type { SpeechProvider } from "./speech/speech-provider";
import { createChatModel } from "./llm/registry";
import { createLlmDrawingProvider, createUnavailableDrawingProvider, type DrawingProvider } from "./drawing/drawing-provider";
import type { IntentProvider } from "./intent/intent-provider";
import { createSummarizer, type Summarizer } from "./summary/summarizer";
import { createLlmIntentProvider, withFallback } from "./intent/llm-intent-provider";
import { createRuleIntentProvider } from "./intent/rule-intent-provider";

export { ProvidersConfigSchema, type ProvidersConfig } from "../shared/providers-config";

export interface Providers {
  intent: IntentProvider;
  drawing: DrawingProvider;
  speechId: string;
  /** null 表示用浏览器自带识别 */
  speech: SpeechProvider | null;
  /** 对话总结；没有配置大模型时为 null */
  summarizer: Summarizer | null;
}

export function loadProvidersConfig(root: string): ProvidersConfig {
  const local = join(root, "config/providers.local.json");
  const file = existsSync(local) ? local : join(root, "config/providers.json");
  const parsed = ProvidersConfigSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
  if (!parsed.success) throw new Error(`${file} 配置有误：${parsed.error.issues.map((i) => i.path.join(".") + " " + i.message).join("；")}`);
  return parsed.data;
}

/** 读 .env 但不写进 process.env：作为插件跑在别的应用进程里时不能改宿主的环境变量 */
export function readEnvFile(root: string): Record<string, string> {
  const file = join(root, ".env");
  return existsSync(file) ? (parseEnv(readFileSync(file, "utf8")) as Record<string, string>) : {};
}

export function buildProviders(
  config: ProvidersConfig,
  secrets: SecretSource,
  log: (message: string) => void = () => {},
  fetchImpl?: FetchLike,
  run: CommandRunner = runCommand,
): Providers {
  const rule = createRuleIntentProvider();
  let intent: IntentProvider = rule;
  if (config.intent.provider === "llm") {
    const llm = createLlmIntentProvider(createChatModel(config.intent.model, secrets, fetchImpl));
    intent = config.intent.fallbackToRule
      ? withFallback(llm, rule, (e) => log(`指令理解改用规则兜底：${e instanceof Error ? e.message : String(e)}`))
      : llm;
  }
  const drawing = config.drawing.provider === "llm"
    ? createLlmDrawingProvider(createChatModel(config.drawing.model, secrets, fetchImpl))
    : createUnavailableDrawingProvider();
  const speech = buildSpeech(config.speech, secrets, fetchImpl, run);
  // 对话总结复用已配置的大模型（先指令理解、再矢量图），长文总结耗时长，超时放宽到至少 2 分钟
  const summaryModel = config.intent.provider === "llm" ? config.intent.model : config.drawing.provider === "llm" ? config.drawing.model : null;
  const summarizer = summaryModel
    ? createSummarizer(createChatModel({ ...summaryModel, timeoutMs: Math.max(summaryModel.timeoutMs ?? 0, 120_000) }, secrets, fetchImpl))
    : null;
  return { intent, drawing, speech, speechId: speech?.id ?? "web-speech", summarizer };
}

function buildSpeech(config: ProvidersConfig["speech"], secrets: SecretSource, fetchImpl: FetchLike | undefined, run: CommandRunner): SpeechProvider | null {
  switch (config.provider) {
    case "web-speech":
      return null;
    case "qwen-realtime":
      return createQwenRealtimeProvider(config, { secrets, quyuanSettings: () => readQuyuanSettings(run) });
    case "openai-transcribe":
      return createOpenAITranscribeProvider(
        { ...config, segmenter: config.silenceMs ? { silenceMs: config.silenceMs } : undefined },
        { secrets, fetch: fetchImpl },
      );
  }
}
