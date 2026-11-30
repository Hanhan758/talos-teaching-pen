// Anthropic 原生协议适配器（Claude 系列）。
import {
  type ChatMessage, type ChatModel, type ChatModelConfig, type ChatOptions, type FetchLike, type KeyGetter,
  ModelError, withTimeout,
} from "./chat-model";

const DEFAULT_BASE_URL = "https://api.anthropic.com/v1";

export function createAnthropicModel(
  config: ChatModelConfig,
  getKey: KeyGetter,
  fetchImpl: FetchLike = fetch,
): ChatModel {
  const url = (config.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "") + "/messages";
  return {
    id: `anthropic:${config.model}`,
    async complete(messages: readonly ChatMessage[], options: ChatOptions = {}) {
      const apiKey = await getKey();
      if (!apiKey) throw new ModelError("anthropic 适配器需要密钥（apiKey 或 apiKeyEnv）");
      const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
      const turns = messages.filter((m) => m.role !== "system").map((m) => ({ role: m.role, content: m.content }));
      const res = await fetchImpl(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...config.headers,
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: config.model,
          max_tokens: options.maxTokens ?? 1024,
          temperature: options.temperature ?? 0.2,
          ...(system ? { system } : {}),
          messages: turns,
        }),
        signal: withTimeout(config.timeoutMs ?? 30_000, options.signal),
      });
      if (!res.ok) throw new ModelError(`${config.model} 返回 ${res.status}: ${(await res.text()).slice(0, 300)}`, res.status);
      const data = (await res.json()) as { content?: { type: string; text?: string }[] };
      const text = data.content?.filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
      if (!text) throw new ModelError(`${config.model} 的响应里没有文本内容`);
      return text;
    },
  };
}
