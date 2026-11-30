// Host 侧：随 DeepSeek Harness 启动教学画笔后端（只监听 127.0.0.1），界面由 client.js 嵌入。
// 后端读写的仍是项目目录里的 config/、.env 和 data/pages，与独立运行时共用同一份画布。
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const name = "talos-teaching-pen";
export const TEACHING_PEN_PORT = 5336;

export function apply(ctx) {
  const here = dirname(fileURLToPath(import.meta.url));
  // Harness 不保存插件的控制台输出，另写一份到项目的 data/logs/teaching-pen.log（已忽略提交）
  const logFile = join(here, "..", "data", "logs", "teaching-pen.log");
  try { mkdirSync(dirname(logFile), { recursive: true }); } catch (_e) { /* 写不了日志不影响使用 */ }
  const log = (message) => {
    const line = `${new Date().toISOString()} ${message}`;
    console.log(`[teaching-pen] ${line}`);
    try { appendFileSync(logFile, line + "\n"); } catch (_e) { /* 同上 */ }
  };
  let running = null;
  let disposed = false;

  import("./server.mjs")
    .then(({ startTeachingPen }) => startTeachingPen({
      root: join(here, ".."),
      port: TEACHING_PEN_PORT,
      staticDir: join(here, "web"),
      log,
    }))
    .then((server) => {
      if (disposed) return server.close();
      running = server;
    })
    .catch((error) => log(`启动失败：${error && error.code === "EADDRINUSE" ? `端口 ${TEACHING_PEN_PORT} 已被占用` : error && error.message}`));

  const stop = () => {
    disposed = true;
    if (running) void running.close();
    running = null;
  };
  if (typeof ctx.effect === "function") ctx.effect(() => stop, "teaching pen server");
  else ctx.on("dispose", stop);
}
