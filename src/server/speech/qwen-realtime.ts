// 千问 Realtime 语音转写（与本机"屈原"语音模块同一协议）：只转写不回答。
// 地址、业务空间、地域、模型可以写在配置里，也可以直接复用屈原模块的设置和钥匙串密钥。
import WebSocket from "ws";
import type { SecretSource, CredentialSpec, QuyuanSettings } from "../credentials";
import { type SpeechHandlers, type SpeechProvider, type SpeechStream } from "./speech-provider";

export interface QwenRealtimeConfig {
  /** 完整 wss 地址；不填时按 workspaceId + region + model 拼出屈原模块用的地址 */
  url?: string;
  workspaceId?: string;
  region?: string;
  model?: string;
  transcriptionModel: string;
  /** true：缺的业务空间/地域/模型从屈原模块读取，密钥默认也用屈原模块的 */
  useQuyuanSettings: boolean;
  apiKey?: CredentialSpec;
  headers?: Record<string, string>;
  connectTimeoutMs: number;
}

export interface QwenDeps {
  secrets: SecretSource;
  quyuanSettings: () => Promise<QuyuanSettings>;
  /** 测试时替换成本地假服务器 */
  connect?: (url: string, headers: Record<string, string>) => WebSocket;
}

const MAX_QUEUED_BYTES = 16_000 * 2 * 5; // 连接建立前最多缓存 5 秒音频

export async function resolveQwenUrl(config: QwenRealtimeConfig, quyuan: () => Promise<QuyuanSettings>): Promise<string> {
  if (config.url) return config.url;
  const fallback = config.useQuyuanSettings ? await quyuan() : null;
  const workspaceId = config.workspaceId ?? fallback?.workspaceId;
  const region = config.region ?? fallback?.region ?? "cn-beijing";
  const model = config.model ?? fallback?.model ?? "qwen3.5-omni-flash-realtime";
  if (!workspaceId) throw new Error("qwen-realtime 需要 url 或 workspaceId（也可以设 useQuyuanSettings 复用屈原模块的设置）");
  return `wss://${workspaceId}.${region}.maas.aliyuncs.com/api-ws/v1/realtime?model=${encodeURIComponent(model)}`;
}

/** 只转写的会话设置：不生成回答、不调工具，按语义断句 */
export function transcriptionSession(transcriptionModel: string) {
  return {
    type: "session.update",
    session: {
      modalities: ["text"],
      instructions: "只做语音转写，不要回答。",
      audio: { input: { format: { type: "pcm", sample_rate: 16_000 } } },
      input_audio_transcription: { model: transcriptionModel },
      turn_detection: {
        type: "semantic_vad",
        threshold: 0.1,
        prefix_padding_ms: 500,
        silence_duration_ms: 700,
        create_response: false,
        interrupt_response: false,
      },
      tools: [],
    },
  };
}

export function createQwenRealtimeProvider(config: QwenRealtimeConfig, deps: QwenDeps): SpeechProvider {
  const credential: CredentialSpec | undefined = config.apiKey ?? (config.useQuyuanSettings ? { quyuan: true } : undefined);
  const connect = deps.connect ?? ((url, headers) => new WebSocket(url, { headers }));
  return {
    id: `qwen-realtime:${config.transcriptionModel}`,
    open(h: SpeechHandlers): SpeechStream {
      let socket: WebSocket | null = null;
      let ready = false;
      let closed = false;
      let queued: Buffer[] = [];
      let queuedBytes = 0;
      const partial = new Map<string, string>();
      h.state("connecting");

      const fail = (message: string) => {
        if (closed) return;
        h.error(message);
        stream.close();
      };
      const send = (payload: unknown) => socket?.readyState === WebSocket.OPEN && socket.send(JSON.stringify(payload));
      const append = (pcm: Buffer) => send({ type: "input_audio_buffer.append", audio: pcm.toString("base64") });
      const timer = setTimeout(() => fail("千问 Realtime 连接超时，请检查网络、地域和业务空间设置"), config.connectTimeoutMs);

      void (async () => {
        try {
          const [url, key] = await Promise.all([
            resolveQwenUrl(config, deps.quyuanSettings),
            credential ? deps.secrets.get(credential) : Promise.resolve(undefined),
          ]);
          if (closed) return;
          socket = connect(url, { ...config.headers, ...(key ? { Authorization: `Bearer ${key}` } : {}) });
          socket.on("message", (data) => {
            let event: Record<string, unknown>;
            try {
              event = JSON.parse(String(data));
            } catch {
              return;
            }
            handle(event);
          });
          socket.on("error", (e) => fail(`千问 Realtime 连接出错：${e.message}`));
          socket.on("unexpected-response", (_req, res) => fail(`千问 Realtime 拒绝连接：HTTP ${res.statusCode}`));
          socket.on("close", () => {
            if (!closed) fail("千问 Realtime 连接已断开");
          });
        } catch (e) {
          fail(e instanceof Error ? e.message : String(e));
        }
      })();

      function handle(event: Record<string, unknown>) {
        const type = String(event.type ?? "");
        const key = String(event.item_id ?? "");
        switch (type) {
          case "session.created":
            send(transcriptionSession(config.transcriptionModel));
            break;
          case "session.updated":
            if (ready) break;
            ready = true;
            clearTimeout(timer);
            for (const chunk of queued) append(chunk);
            queued = [];
            queuedBytes = 0;
            h.state("listening");
            break;
          case "input_audio_buffer.speech_started":
            h.state("hearing");
            break;
          case "input_audio_buffer.speech_stopped":
            h.state("transcribing");
            break;
          case "conversation.item.input_audio_transcription.delta": {
            // 有的版本给全量 text，有的给增量 delta
            const text = typeof event.text === "string" ? event.text : (partial.get(key) ?? "") + String(event.delta ?? "");
            partial.set(key, text);
            if (text) h.text(text, false);
            break;
          }
          case "conversation.item.input_audio_transcription.completed": {
            const text = String(event.transcript ?? partial.get(key) ?? "").trim();
            partial.delete(key);
            if (text) h.text(text, true);
            h.state("listening");
            break;
          }
          case "conversation.item.input_audio_transcription.failed":
          case "error": {
            const err = event.error as { message?: string } | undefined;
            h.error(err?.message ?? "千问 Realtime 返回错误");
            break;
          }
        }
      }

      const stream: SpeechStream = {
        pushAudio(pcm) {
          if (closed || !pcm.length) return;
          if (ready) return void append(pcm);
          if (queuedBytes + pcm.length > MAX_QUEUED_BYTES) return;
          queued.push(pcm);
          queuedBytes += pcm.length;
        },
        close() {
          if (closed) return;
          closed = true;
          clearTimeout(timer);
          socket?.removeAllListeners();
          socket?.on("error", () => {});
          if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) socket.terminate();
          h.state("closed");
        },
      };
      return stream;
    },
  };
}
