// 开发入口：只监听 127.0.0.1，保管密钥并转发模型请求；网页由 Vite 提供。
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startTeachingPen } from "./app";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");

await startTeachingPen({
  root: ROOT,
  port: Number(process.env.TEACHING_PEN_PORT ?? 5335),
  dataDir: process.env.TEACHING_PEN_DATA,
  staticDir: process.env.TEACHING_PEN_STATIC,
  log: (m) => console.log(`[teaching-pen] ${m}`),
});
