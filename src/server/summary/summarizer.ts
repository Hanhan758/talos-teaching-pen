// 对话总结：短文一次总结；长文先按句子切段、各段提要，再把提要合成一份结构化总结。
// 任意 ChatModel 都能用（复用指令理解或矢量图的模型配置）。
import type { SummaryResult } from "../../shared/api";
import type { ChatModel } from "../llm/chat-model";
import { extractJson } from "../llm/registry";

const SUMMARY_PROMPT = `你是讲课与对话记录的总结助手。下面是语音识别得到的文字记录，可能有错别字、口头禅和重复，也没有区分说话人。
请抓住真正讲了什么，输出 JSON，不要解释：
{"title":"不超过 16 字的标题","overview":"一到两句话的总体概述","points":["要点，每条一句话，3 到 8 条，按讲述顺序"],"actions":["结论、待办或需要跟进的事；没有就给空数组"]}`;

const CHUNK_PROMPT = `你在帮忙总结一段很长的讲课或对话记录，现在给你的是其中一个分段（语音识别文字，可能有错别字）。
用 3 到 6 条简短的中文要点提炼这一段讲了什么，每条以「- 」开头；保留具体的名词、数字和结论，不要写开场白。`;

const SENTENCE_END = /[。！？!?；;\n]/u;

/** 按句子把长文切成不超过 max 字的段；没有标点的超长句子硬切。拼回去与原文完全一致 */
export function splitTranscript(text: string, max: number): string[] {
  if (text.length <= max) return [text];
  const parts: string[] = [];
  let rest = text;
  while (rest.length > max) {
    let cut = -1;
    for (let i = max - 1; i >= Math.floor(max / 2); i--) {
      if (SENTENCE_END.test(rest[i])) {
        cut = i + 1;
        break;
      }
    }
    if (cut < 0) cut = max;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  if (rest) parts.push(rest);
  return parts;
}

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim()) : [];

function toResult(reply: string, chunks: number): SummaryResult {
  try {
    const data = extractJson(reply) as Record<string, unknown>;
    return {
      title: typeof data.title === "string" && data.title.trim() ? data.title.trim() : "对话总结",
      overview: typeof data.overview === "string" ? data.overview.trim() : "",
      points: strings(data.points),
      actions: strings(data.actions),
      chunks,
    };
  } catch {
    return { title: "对话总结", overview: reply.trim(), points: [], actions: [], chunks };
  }
}

async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

export interface Summarizer {
  readonly id: string;
  summarize(transcript: string): Promise<SummaryResult>;
}

export function createSummarizer(model: ChatModel, opts: { chunkChars?: number; concurrency?: number } = {}): Summarizer {
  const chunkChars = opts.chunkChars ?? 6000;
  const concurrency = opts.concurrency ?? 3;
  return {
    id: model.id,
    async summarize(transcript) {
      const text = transcript.trim();
      if (!text) throw new Error("没有可总结的内容");
      const parts = splitTranscript(text, chunkChars);
      let material = text;
      if (parts.length > 1) {
        const notes = await mapLimit(parts, concurrency, (part, i) =>
          model.complete(
            [
              { role: "system", content: CHUNK_PROMPT },
              { role: "user", content: `第 ${i + 1}/${parts.length} 段：\n${part}` },
            ],
            { maxTokens: 600, temperature: 0.2 },
          ),
        );
        material = notes.map((n, i) => `【第 ${i + 1} 段提要】\n${n.trim()}`).join("\n\n");
      }
      const reply = await model.complete(
        [
          { role: "system", content: SUMMARY_PROMPT },
          { role: "user", content: (parts.length > 1 ? "以下是按顺序排列的各段提要：\n\n" : "记录：\n") + material },
        ],
        { maxTokens: 1200, temperature: 0.2 },
      );
      return toResult(reply, parts.length);
    },
  };
}
