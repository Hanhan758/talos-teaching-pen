// 按配置创建大模型实例。新增协议时在这里登记一个工厂即可。
import type { SecretSource } from "../credentials";
import { type ChatModel, type ChatModelConfig, type FetchLike, type KeyGetter, keyGetter, ModelError } from "./chat-model";
import { createAnthropicModel } from "./anthropic";
import { createOpenAICompatibleModel } from "./openai-compatible";

type Factory = (config: ChatModelConfig, getKey: KeyGetter, fetchImpl?: FetchLike) => ChatModel;

const FACTORIES: Readonly<Record<ChatModelConfig["adapter"], Factory>> = {
  "openai-compatible": createOpenAICompatibleModel,
  anthropic: createAnthropicModel,
};

export function createChatModel(config: ChatModelConfig, secrets: SecretSource, fetchImpl?: FetchLike): ChatModel {
  const factory = FACTORIES[config.adapter];
  if (!factory) throw new ModelError(`未知的模型适配器：${String(config.adapter)}`);
  return factory(config, keyGetter(config, secrets), fetchImpl);
}

/** 从模型回复里取出 JSON：容忍 ```json 代码块和前后说明文字 */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = (fenced ? fenced[1] : text).trim();
  const start = body.search(/[[{]/);
  if (start < 0) throw new ModelError("模型回复里没有 JSON");
  const open = body[start];
  const close = open === "[" ? "]" : "}";
  const end = body.lastIndexOf(close);
  if (end <= start) throw new ModelError("模型回复里的 JSON 不完整");
  try {
    return JSON.parse(body.slice(start, end + 1));
  } catch {
    throw new ModelError("模型回复里的 JSON 无法解析");
  }
}
