// 模型配置的格式：后端读配置、设置页编辑都按这一份校验。只写"去哪里取密钥"，密钥本身不进配置。
import { z } from "zod";

export const CredentialSchema = z.union([
  z.object({ env: z.string().regex(/^[A-Z][A-Z0-9_]*$/) }),
  z.object({ keychain: z.object({ service: z.string().min(1).max(200), account: z.string().min(1).max(200) }) }),
  z.object({ quyuan: z.literal(true) }),
]);
export type CredentialSpec = z.infer<typeof CredentialSchema>;

export const ModelSchema = z.object({
  adapter: z.enum(["openai-compatible", "anthropic"]),
  model: z.string().min(1),
  baseUrl: z.string().url().optional(),
  apiKeyEnv: z.string().regex(/^[A-Z][A-Z0-9_]*$/).optional(),
  apiKey: CredentialSchema.optional(),
  headers: z.record(z.string().max(200)).optional(),
  timeoutMs: z.number().int().positive().max(120_000).optional(),
});

export const SpeechSchema = z.discriminatedUnion("provider", [
  z.object({ provider: z.literal("web-speech") }),
  z.object({
    provider: z.literal("qwen-realtime"),
    url: z.string().regex(/^wss?:\/\//).optional(),
    workspaceId: z.string().regex(/^[A-Za-z0-9-]+$/).optional(),
    region: z.string().regex(/^[a-z0-9-]+$/).optional(),
    model: z.string().min(1).optional(),
    transcriptionModel: z.string().min(1).default("qwen3-asr-flash-realtime"),
    useQuyuanSettings: z.boolean().default(false),
    apiKey: CredentialSchema.optional(),
    headers: z.record(z.string().max(200)).optional(),
    connectTimeoutMs: z.number().int().positive().max(60_000).default(12_000),
  }),
  z.object({
    provider: z.literal("openai-transcribe"),
    baseUrl: z.string().url(),
    model: z.string().min(1),
    language: z.string().min(2).max(10).default("zh"),
    prompt: z.string().max(500).optional(),
    apiKey: CredentialSchema.optional(),
    headers: z.record(z.string().max(200)).optional(),
    timeoutMs: z.number().int().positive().max(120_000).default(30_000),
    silenceMs: z.number().int().min(200).max(3000).optional(),
  }),
]);

export const ProvidersConfigSchema = z.object({
  intent: z.discriminatedUnion("provider", [
    z.object({ provider: z.literal("rule") }),
    z.object({ provider: z.literal("llm"), model: ModelSchema, fallbackToRule: z.boolean().default(true) }),
  ]),
  drawing: z.discriminatedUnion("provider", [
    z.object({ provider: z.literal("none") }),
    z.object({ provider: z.literal("llm"), model: ModelSchema }),
  ]),
  speech: SpeechSchema,
});
export type ProvidersConfig = z.infer<typeof ProvidersConfigSchema>;

export type ModelConfig = z.infer<typeof ModelSchema>;
export type SpeechConfig = z.infer<typeof SpeechSchema>;
