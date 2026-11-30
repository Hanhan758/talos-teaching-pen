// 打开麦克风，持续输出 16kHz PCM16 小块（约 100ms 一块）。
import { createChunker } from "./pcm";

export interface MicStream {
  stop(): void;
}

const WORKLET = `
class TpCapture extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch && ch.length) this.port.postMessage(ch.slice(0));
    return true;
  }
}
registerProcessor("tp-capture", TpCapture);
`;

export async function openMicStream(onChunk: (pcm: Int16Array) => void): Promise<MicStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("这个浏览器不能使用麦克风");
  const media = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  const ctx = new AudioContext();
  try {
    // 音频引擎不是在点击的那一刻创建的，Chrome 会让它处于暂停状态，不恢复就采不到声音
    if (ctx.state !== "running") await ctx.resume();
    const url = URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" }));
    await ctx.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);
    const source = ctx.createMediaStreamSource(media);
    const node = new AudioWorkletNode(ctx, "tp-capture");
    const chunker = createChunker(ctx.sampleRate, 100, onChunk);
    node.port.onmessage = (e: MessageEvent<Float32Array>) => chunker.push(e.data);
    source.connect(node);
    // 不接到扬声器，避免回声；部分浏览器需要接一个静音输出才会持续调用 process
    const mute = ctx.createGain();
    mute.gain.value = 0;
    node.connect(mute).connect(ctx.destination);
    return {
      stop() {
        node.port.onmessage = null;
        media.getTracks().forEach((t) => t.stop());
        void ctx.close();
      },
    };
  } catch (e) {
    media.getTracks().forEach((t) => t.stop());
    void ctx.close();
    throw e;
  }
}
