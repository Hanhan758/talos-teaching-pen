// Excalidraw 0.17 默认从 unpkg 拉字体和语言包，国内常连不上，安装后复制到本地 public/。
// 开发模式用 excalidraw-assets-dev，构建产物用 excalidraw-assets，两份都要。
import { cpSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
for (const dir of ["excalidraw-assets", "excalidraw-assets-dev"]) {
  const from = join(root, "node_modules/@excalidraw/excalidraw/dist", dir);
  if (existsSync(from)) {
    cpSync(from, join(root, "public", dir), { recursive: true });
    console.log(`copied ${dir} -> public/`);
  }
}
