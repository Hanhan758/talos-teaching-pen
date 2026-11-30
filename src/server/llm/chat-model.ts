// 大模型统一接口：所有适配器（OpenAI 兼容、Anthropic……）都实现它，业务代码只依赖这里。
import type { CredentialSpec, SecretSource } from "../credentials";

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ChatOptions {
  maxTokens?: number;
  temperature?: number;
  signal?: AbortSignal;
}

export interface ChatModel {
  /** 形如 "openai-compatible:deepseek-chat"，用于日志与界面显示 */
  readonly id: string;
  complete(messages: readonly ChatMessage[], options?: ChatOptions): Promise<string>;
}

export interface ChatModelConfig {
  adapter: "openai-compatible" | "anthropic";
  model: string;
  /** OpenAI 兼容服务的地址，例如 https://api.deepseek.com/v1；Anthropic 可省略 */
  baseUrl?: string;
  /** 旧写法：存放密钥的环境变量名，等同于 apiKey: { env } */
  apiKeyEnv?: string;
  /** 密钥来源：环境变量、钥匙串或屈原模块；密钥本身不进配置文件 */
  apiKey?: CredentialSpec;
  /** 额外请求头（不放密钥），用于接各家网关的自定义字段 */
  headers?: Record<string, string>;
  timeoutMs?: number;
}

/** 调用时才取密钥：钥匙串读取是异步的，也避免没用到的模型提前弹授权窗 */
export type KeyGetter = () => Promise<string | undefined>;

export class ModelError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = "ModelError";
  }
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export function credentialOf(config: ChatModelConfig): CredentialSpec | undefined {
  return config.apiKey ?? (config.apiKeyEnv ? { env: config.apiKeyEnv } : undefined);
}

export function keyGetter(config: ChatModelConfig, secrets: SecretSource): KeyGetter {
  const spec = credentialOf(config);
  if (!spec) return async () => undefined;
  return async () => {
    try {
      return await secrets.get(spec);
    } catch (e) {
      throw new ModelError(`${e instanceof Error ? e.message : String(e)}，无法调用 ${config.model}`);
    }
  };
}

export function withTimeout(ms: number, outer?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(ms);
  return outer ? AbortSignal.any([outer, timeout]) : timeout;
}
