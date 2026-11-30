// OpenAI 兼容协议适配器：覆盖 OpenAI、DeepSeek、通义千问、智谱 GLM、Kimi、Ollama、LM Studio 等。
import {
  type ChatMessage, type ChatModel, type ChatModelConfig, type ChatOptions, type FetchLike, type KeyGetter,
  ModelError, withTimeout,
} from "./chat-model";

export function createOpenAICompatibleModel(
  config: ChatModelConfig,
  getKey: KeyGetter,
  fetchImpl: FetchLike = fetch,
): ChatModel {
  if (!config.baseUrl) throw new ModelError("openai-compatible 适配器需要 baseUrl");
  const url = config.baseUrl.replace(/\/+$/, "") + "/chat/completions";
  return {
    id: `openai-compatible:${config.model}`,
    async complete(messages: readonly ChatMessage[], options: ChatOptions = {}) {
      const apiKey = await getKey();
      const res = await fetchImpl(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...config.headers,
          ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: config.model,
          messages,
          max_tokens: options.maxTokens ?? 1024,
          temperature: options.temperature ?? 0.2,
        }),
        signal: withTimeout(config.timeoutMs ?? 30_000, options.signal),
      });
      if (!res.ok) throw new ModelError(`${config.model} 返回 ${res.status}: ${(await res.text()).slice(0, 300)}`, res.status);
      const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      const text = data.choices?.[0]?.message?.content;
      if (typeof text !== "string") throw new ModelError(`${config.model} 的响应里没有文本内容`);
      return text;
    },
  };
}
