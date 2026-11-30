// 按停顿把连续语音切成一句一句：给只支持"整段音频转写"的接口用（Whisper 一类）。
// 纯函数式的状态机，不依赖任何服务，便于单元测试。

export interface SegmenterOptions {
  sampleRate: number;
  /** 一帧多长（毫秒） */
  frameMs: number;
  /** 静音多久算一句结束 */
  silenceMs: number;
  /** 一句最长多久，超过就强制切开 */
  maxSegmentMs: number;
  /** 太短的声音当作噪声丢掉 */
  minSpeechMs: number;
  /** 开口前保留多少，避免吞掉第一个字 */
  preRollMs: number;
  /** 最低能量阈值（PCM16 均方根） */
  minRms: number;
}

export const DEFAULT_SEGMENTER: SegmenterOptions = {
  sampleRate: 16_000, frameMs: 20, silenceMs: 700, maxSegmentMs: 15_000, minSpeechMs: 300, preRollMs: 200, minRms: 500,
};

export interface Segmenter {
  /** 喂入任意长度的 PCM16；返回这次凑齐的完整句子 */
  push(pcm: Int16Array): { segments: Int16Array[]; speaking: boolean; started: boolean };
  /** 结束时把没说完的那句也交出来 */
  flush(): Int16Array[];
}

function rms(frame: Int16Array): number {
  let sum = 0;
  for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i];
  return Math.sqrt(sum / (frame.length || 1));
}

function concat(parts: readonly Int16Array[]): Int16Array {
  const out = new Int16Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

export function createSegmenter(options: Partial<SegmenterOptions> = {}): Segmenter {
  const o = { ...DEFAULT_SEGMENTER, ...options };
  const frameLen = Math.round((o.sampleRate * o.frameMs) / 1000);
  const silenceFrames = Math.ceil(o.silenceMs / o.frameMs);
  const maxFrames = Math.ceil(o.maxSegmentMs / o.frameMs);
  const minSpeechFrames = Math.ceil(o.minSpeechMs / o.frameMs);
  const preRollFrames = Math.ceil(o.preRollMs / o.frameMs);
  let pending = new Int16Array(0);
  let noise = o.minRms / 3;
  let preRoll: Int16Array[] = [];
  let current: Int16Array[] = [];
  let speechFrames = 0;
  let silentRun = 0;
  let inSpeech = false;

  const finish = (): Int16Array | null => {
    const keep = speechFrames >= minSpeechFrames ? concat(current) : null;
    current = [];
    speechFrames = 0;
    silentRun = 0;
    inSpeech = false;
    return keep;
  };

  return {
    push(pcm) {
      const data = concat([pending, pcm]);
      const segments: Int16Array[] = [];
      let started = false;
      let offset = 0;
      for (; offset + frameLen <= data.length; offset += frameLen) {
        const frame = data.slice(offset, offset + frameLen);
        const level = rms(frame);
        const loud = level > Math.max(o.minRms, noise * 3);
        if (!inSpeech) {
          // 安静时慢慢跟踪底噪，环境吵的教室里阈值会自动抬高
          if (!loud) noise = noise * 0.95 + level * 0.05;
          preRoll = [...preRoll, frame].slice(-preRollFrames);
          if (loud) {
            inSpeech = true;
            started = true;
            current = [...preRoll];
            preRoll = [];
            speechFrames = 1;
          }
          continue;
        }
        current.push(frame);
        if (loud) {
          speechFrames++;
          silentRun = 0;
        } else {
          silentRun++;
        }
        if (silentRun >= silenceFrames || current.length >= maxFrames) {
          const seg = finish();
          if (seg) segments.push(seg);
        }
      }
      pending = data.slice(offset);
      return { segments, speaking: inSpeech, started };
    },
    flush() {
      if (!inSpeech) return [];
      const seg = finish();
      return seg ? [seg] : [];
    },
  };
}

/** PCM16 单声道 → WAV 文件字节 */
export function encodeWav(pcm: Int16Array, sampleRate: number): Uint8Array {
  const bytes = new Uint8Array(44 + pcm.length * 2);
  const view = new DataView(bytes.buffer);
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + pcm.length * 2, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) view.setInt16(44 + i * 2, pcm[i], true);
  return bytes;
}
