// 生成 DeepSeek Harness 插件的构建产物：dsh-plugin/web（网页）与 dsh-plugin/server.mjs（后端单文件）。
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "dsh-plugin");

execFileSync(process.execPath, [join(root, "node_modules/vite/bin/vite.js"), "build", "--outDir", join(out, "web"), "--emptyOutDir"], { cwd: root, stdio: "inherit" });
// 开发版字体包只给 Vite 开发服务器用
rmSync(join(out, "web/excalidraw-assets-dev"), { recursive: true, force: true });

await build({
  entryPoints: [join(root, "src/server/app.ts")],
  outfile: join(out, "server.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  // ws 是 CommonJS，打进 ESM 后需要 require
  banner: { js: "import { createRequire as __tpRequire } from 'node:module'; const require = __tpRequire(import.meta.url);" },
  external: ["bufferutil", "utf-8-validate"],
  logLevel: "info",
});
