// 逐笔绘制与平滑过渡。所有动画都按真实时间推进，帧率低时自动跳帧，总时长不变。
import { freedraw, withPoints } from "./elements";
import type { El, Scene } from "./scene";

// 页面或所在窗口在后台时浏览器会暂停 requestAnimationFrame（有时 document.hidden 仍为 false），
// 所以动画帧和短定时器谁先到用谁，保证指令队列不会卡住。
const frame = () =>
  new Promise<void>((resolve) => {
    let settled = false;
    const done = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };
    requestAnimationFrame(done);
    setTimeout(done, 50);
  });

/** 在 durationMs 内每帧回调进度 0→1 */
export async function tween(durationMs: number, onProgress: (k: number) => void): Promise<void> {
  const t0 = performance.now();
  for (;;) {
    await frame();
    const k = Math.min(1, (performance.now() - t0) / durationMs);
    onProgress(k);
    if (k >= 1) return;
  }
}

/**
 * 把多笔点列依次画到画布上，总时长按点数分配。decorate 给每笔加分组与标记。
 * 返回画完的元素。
 */
export async function drawStrokes(
  scene: Scene,
  strokes: readonly (readonly [number, number])[][],
  decorate: (e: El) => El,
  totalMs = 900,
): Promise<El[]> {
  const total = strokes.reduce((n, s) => n + s.length, 0) || 1;
  const done: El[] = [];
  for (const stroke of strokes) {
    let el = decorate(freedraw(scene, stroke.slice(0, 2)));
    scene.upsert([el]);
    await tween((stroke.length / total) * totalMs, (k) => {
      el = withPoints(el, stroke.slice(0, Math.max(2, Math.ceil(stroke.length * k))));
      scene.upsert([el]);
    });
    done.push(el);
  }
  return done;
}
