// 麦克风采样 → 16kHz 单声道 PCM16。纯函数，便于测试。
import { SPEECH_SAMPLE_RATE } from "../../shared/speech";

/** 按区间求平均降采样（顺带低通），再量化成 Int16 */
export function downsampleToInt16(input: Float32Array, inRate: number, outRate = SPEECH_SAMPLE_RATE): Int16Array {
  if (inRate < outRate) throw new Error(`采样率 ${inRate} 低于 ${outRate}`);
  const ratio = inRate / outRate;
  const out = new Int16Array(Math.floor(input.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const from = Math.floor(i * ratio);
    const to = Math.max(from + 1, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = from; j < to; j++) sum += input[j];
    const v = Math.max(-1, Math.min(1, sum / (to - from)));
    out[i] = v < 0 ? Math.round(v * 0x8000) : Math.round(v * 0x7fff);
  }
  return out;
}

/** 把零碎的音频块攒成固定时长再发，减少网络帧数。降采样在攒够之后做，避免块边界丢样本 */
export function createChunker(inRate: number, chunkMs: number, emit: (pcm: Int16Array) => void) {
  const ratio = inRate / SPEECH_SAMPLE_RATE;
  const need = Math.round((inRate * chunkMs) / 1000 / ratio) * ratio;
  let buffer: Float32Array[] = [];
  let size = 0;
  return {
    push(frame: Float32Array) {
      buffer = [...buffer, frame];
      size += frame.length;
      if (size < need) return;
      const all = new Float32Array(size);
      let offset = 0;
      for (const f of buffer) (all.set(f, offset), (offset += f.length));
      // 只取整数倍比例的部分降采样，余下的留到下一块
      const usable = Math.floor(size / ratio) * ratio;
      const take = Math.floor(usable);
      emit(downsampleToInt16(all.subarray(0, take), inRate));
      buffer = take < size ? [all.slice(take)] : [];
      size -= take;
    },
  };
}
