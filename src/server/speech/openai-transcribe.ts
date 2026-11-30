// 通用"整段转写"适配器：任何兼容 OpenAI /audio/transcriptions 的服务都能接，
// 例如 OpenAI Whisper、Groq、硅基流动、本机 whisper.cpp / faster-whisper 服务。
// 后端按停顿切句，每句发一次请求。
import type { CredentialSpec, SecretSource } from "../credentials";
import type { FetchLike } from "../llm/chat-model";
import { createSegmenter, encodeWav, type SegmenterOptions } from "./segmenter";
import type { SpeechHandlers, SpeechProvider, SpeechStream } from "./speech-provider";

export interface OpenAITranscribeConfig {
  baseUrl: string;
  model: string;
  language: string;
  prompt?: string;
  apiKey?: CredentialSpec;
  headers?: Record<string, string>;
  timeoutMs: number;
  segmenter?: Partial<SegmenterOptions>;
}

/** 转写一段完整音频；设置页的"测试连接"也用它 */
export function createTranscriber(config: OpenAITranscribeConfig, deps: { secrets: SecretSource; fetch?: FetchLike }) {
  const url = config.baseUrl.replace(/\/+$/, "") + "/audio/transcriptions";
  const doFetch = deps.fetch ?? fetch;
  return async function transcribe(pcm: Int16Array, sampleRate: number): Promise<string> {
    const key = config.apiKey ? await deps.secrets.get(config.apiKey) : undefined;
    const form = new FormData();
    form.append("file", new Blob([encodeWav(pcm, sampleRate)], { type: "audio/wav" }), "speech.wav");
    form.append("model", config.model);
    form.append("language", config.language);
    form.append("response_format", "json");
    if (config.prompt) form.append("prompt", config.prompt);
    const res = await doFetch(url, {
      method: "POST",
      headers: { ...config.headers, ...(key ? { authorization: `Bearer ${key}` } : {}) },
      body: form,
      signal: AbortSignal.timeout(config.timeoutMs),
    });
    if (!res.ok) throw new Error(`${config.model} 转写失败：HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
    const data = (await res.json()) as { text?: unknown };
    return typeof data.text === "string" ? data.text.trim() : "";
  };
}

export function createOpenAITranscribeProvider(config: OpenAITranscribeConfig, deps: { secrets: SecretSource; fetch?: FetchLike }): SpeechProvider {
  const transcribe = createTranscriber(config, deps);
  return {
    id: `openai-transcribe:${config.model}`,
    open(h: SpeechHandlers): SpeechStream {
      const segmenter = createSegmenter(config.segmenter);
      const sampleRate = config.segmenter?.sampleRate ?? 16_000;
      let closed = false;
      // 按顺序出结果：后一句不会抢在前一句前面
      let chain: Promise<void> = Promise.resolve();
      const send = (segment: Int16Array) => {
        h.state("transcribing");
        chain = chain.then(async () => {
          try {
            const text = await transcribe(segment, sampleRate);
            if (!closed && text) h.text(text, true);
          } catch (e) {
            if (!closed) h.error(e instanceof Error ? e.message : String(e));
          }
          if (!closed) h.state("listening");
        });
      };
      h.state("listening");
      return {
        pushAudio(pcm) {
          if (closed) return;
          const samples = new Int16Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.byteLength / 2));
          const { segments, started } = segmenter.push(samples.slice());
          if (started) h.state("hearing");
          segments.forEach(send);
        },
        close() {
          // 关麦即停：没说完的半句不再送去转写，免得关掉后还冒出指令
          if (closed) return;
          closed = true;
          h.state("closed");
        },
      };
    },
  };
}
