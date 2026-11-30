// 常用服务的预设：选一个就填好地址、模型名和密钥来源，之后仍可手改。
import type { CredentialSpec, ModelConfig, ProvidersConfig, SpeechConfig } from "../../shared/providers-config";

export interface ModelPreset {
  id: string;
  label: string;
  adapter: ModelConfig["adapter"];
  baseUrl?: string;
  model: string;
  credential?: CredentialSpec;
}

export const MODEL_PRESETS: readonly ModelPreset[] = [
  { id: "dashscope", label: "阿里云百炼 · 通义千问", adapter: "openai-compatible", baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "qwen-plus", credential: { quyuan: true } },
  { id: "deepseek", label: "DeepSeek", adapter: "openai-compatible", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat" },
  { id: "zhipu", label: "智谱 GLM", adapter: "openai-compatible", baseUrl: "https://open.bigmodel.cn/api/paas/v4", model: "glm-4-flash" },
  { id: "moonshot", label: "Kimi（月之暗面）", adapter: "openai-compatible", baseUrl: "https://api.moonshot.cn/v1", model: "moonshot-v1-8k" },
  { id: "openai", label: "OpenAI", adapter: "openai-compatible", baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
  { id: "anthropic", label: "Anthropic Claude", adapter: "anthropic", model: "claude-haiku-5-5" },
  { id: "ollama", label: "本机 Ollama", adapter: "openai-compatible", baseUrl: "http://127.0.0.1:11434/v1", model: "qwen3:8b" },
];

export const CUSTOM = "custom";

/** 认出当前配置对应哪个预设；地址对不上时算自定义 */
export function presetOf(model: Pick<ModelConfig, "adapter" | "baseUrl">): string {
  const trim = (u?: string) => (u ?? "").replace(/\/+$/, "");
  const hit = MODEL_PRESETS.find((p) => p.adapter === model.adapter && (p.adapter === "anthropic" ? !model.baseUrl : trim(p.baseUrl) === trim(model.baseUrl)));
  return hit?.id ?? CUSTOM;
}

/** 换预设：带上预设的地址和模型；预设没指定密钥来源时保留原来的 */
export function applyPreset(model: ModelConfig, presetId: string, envFile = false): ModelConfig {
  const p = MODEL_PRESETS.find((x) => x.id === presetId);
  if (!p) return model;
  const { apiKeyEnv: _old, ...rest } = model;
  const credential = envFile && p.id === "dashscope" ? { env: "DASHSCOPE_API_KEY" } : p.credential;
  return { ...rest, adapter: p.adapter, baseUrl: p.baseUrl, model: p.model, apiKey: credential ?? model.apiKey ?? (model.apiKeyEnv ? { env: model.apiKeyEnv } : undefined) };
}

export const TRANSCRIBE_PRESETS = [
  { id: "openai", label: "OpenAI Whisper", baseUrl: "https://api.openai.com/v1", model: "whisper-1" },
  { id: "groq", label: "Groq Whisper", baseUrl: "https://api.groq.com/openai/v1", model: "whisper-large-v3-turbo" },
  { id: "siliconflow", label: "硅基流动 SenseVoice", baseUrl: "https://api.siliconflow.cn/v1", model: "FunAudioLLM/SenseVoiceSmall" },
  { id: "local", label: "本机 whisper 服务", baseUrl: "http://127.0.0.1:8080/v1", model: "whisper-large-v3" },
] as const;

export function defaultModel(envFile = false): ModelConfig {
  const p = MODEL_PRESETS[0];
  return applyPreset({ adapter: p.adapter, model: p.model }, p.id, envFile);
}

/** 切换某一类接口的实现时给出一份能直接用的默认设置 */
export function switchIntent(kind: "rule" | "llm", current: ProvidersConfig["intent"], envFile = false): ProvidersConfig["intent"] {
  if (kind === "rule") return { provider: "rule" };
  return current.provider === "llm" ? current : { provider: "llm", model: defaultModel(envFile), fallbackToRule: true };
}

export function switchDrawing(kind: "none" | "llm", current: ProvidersConfig["drawing"], intent: ProvidersConfig["intent"], envFile = false): ProvidersConfig["drawing"] {
  if (kind === "none") return { provider: "none" };
  if (current.provider === "llm") return current;
  // 默认沿用指令理解的模型，少填一遍
  return { provider: "llm", model: intent.provider === "llm" ? intent.model : defaultModel(envFile) };
}

export function switchSpeech(kind: SpeechConfig["provider"], current: SpeechConfig, envFile = false): SpeechConfig {
  if (current.provider === kind) return current;
  if (kind === "web-speech") return { provider: "web-speech" };
  if (kind === "qwen-realtime") {
    if (envFile) {
      return {
        provider: "qwen-realtime", useQuyuanSettings: false,
        url: "wss://dashscope.aliyuncs.com/api-ws/v1/realtime?model=qwen3-asr-flash-realtime",
        apiKey: { env: "DASHSCOPE_API_KEY" }, transcriptionModel: "qwen3-asr-flash-realtime", connectTimeoutMs: 12_000,
      };
    }
    return { provider: "qwen-realtime", useQuyuanSettings: true, transcriptionModel: "qwen3-asr-flash-realtime", connectTimeoutMs: 12_000 };
  }
  const p = TRANSCRIBE_PRESETS[0];
  return { provider: "openai-transcribe", baseUrl: p.baseUrl, model: p.model, language: "zh", timeoutMs: 30_000 };
}

/** 页面上显示的密钥来源说明 */
export function describeCredential(c: CredentialSpec | undefined): string {
  if (!c) return "不需要密钥";
  if ("quyuan" in c) return "屈原模块的阿里云密钥";
  if ("env" in c) return `环境变量 ${c.env}`;
  return `钥匙串 ${c.keychain.service} / ${c.keychain.account}`;
}
