// 打一个能直接发给朋友的安装包（zip）：插件本体 + 精选素材库 + 朋友用的默认配置 + 安装/卸载脚本 + 使用说明。
// 只按白名单复制，不带本机的 .env、providers.local.json、data/（画布、日志、录音转写）。
// 用法：npm run pack:share [-- --out <目录>] [-- --target mac|win]。macOS 默认打两版，Windows 默认打 Windows 版。
import { execFileSync, execSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { copyTree } from "./copy-tree.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outArg = process.argv.indexOf("--out");
const outDir = outArg > 0 ? process.argv[outArg + 1] : join(homedir(), "Desktop");
const version = JSON.parse(readFileSync(join(root, "dsh-plugin/package.json"), "utf8")).version;
const NAME = "TALOS教学画笔";

const TARGETS = {
  mac: {
    zipName: `${NAME}-Mac-v${version}.zip`,
    providers: "share/providers.json",
    files: { "安装.command": "share/安装.command", "卸载.command": "share/卸载.command", "使用说明.txt": "share/使用说明.txt" },
  },
  win: {
    zipName: `${NAME}-Windows-v${version}.zip`,
    providers: "share/windows/providers.json",
    files: {
      "安装.bat": "share/windows/install.bat",
      "卸载.bat": "share/windows/uninstall.bat",
      "scripts/install.ps1": "share/windows/install.ps1",
      "scripts/uninstall.ps1": "share/windows/uninstall.ps1",
      "scripts/common.ps1": "share/windows/common.ps1",
      "使用说明.txt": "share/windows/使用说明.txt",
    },
  },
};
const targetArg = process.argv.indexOf("--target");
const defaults = process.platform === "darwin" ? ["mac", "win"] : ["win"];
const wanted = targetArg > 0 ? [process.argv[targetArg + 1]] : defaults;
for (const target of wanted) {
  if (!Object.hasOwn(TARGETS, target)) throw new Error(`不认识的 --target：${target}（可选 mac、win）`);
  if (target === "mac" && process.platform !== "darwin") throw new Error("Mac 安装包需要在 macOS 上构建");
}

// 交给系统命令解释器解析固定命令，使 Windows 也能执行 npm.cmd。
execSync("npm run build:plugin", { cwd: root, stdio: "inherit" });

const BOM = "﻿";
/** Windows 记事本和 PowerShell 5.1 要 CRLF；.ps1 不带 BOM 时中文会乱码 */
const toWindowsText = (file) => {
  const text = readFileSync(file, "utf8").replace(/^﻿/, "").replace(/\r?\n/g, "\r\n");
  writeFileSync(file, /\.(ps1|txt)$/.test(file) ? BOM + text : text);
};

function assemble(target, spec) {
  const stage = mkdtempSync(join(tmpdir(), `tp-share-${target}-`));
  const pkg = join(stage, NAME);
  mkdirSync(pkg);
  const copy = (from, to = from) => {
    copyTree(join(root, from), join(pkg, to));
  };
  for (const f of ["package.json", "index.js", "client.js", "server.mjs", "cordis.patch.yml", "icon.svg", "locale", "web"]) copy(`dsh-plugin/${f}`);
  copy("library");
  copy(spec.providers, "config/providers.json");
  for (const [to, from] of Object.entries(spec.files)) copy(from, to);
  if (target === "mac") for (const f of ["安装.command", "卸载.command"]) chmodSync(join(pkg, f), 0o755);
  if (target === "win") for (const to of Object.keys(spec.files)) toWindowsText(join(pkg, to));
  return { stage, pkg };
}

// 3) 安全检查：不许带密钥、本机配置和个人数据
function check(pkg) {
  const files = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else files.push(relative(pkg, p).split(sep).join("/"));
    }
  };
  walk(pkg);
  const required = [
    "dsh-plugin/server.mjs", "dsh-plugin/web/index.html", "dsh-plugin/locale/zh.json", "dsh-plugin/locale/en.json",
    "dsh-plugin/web/excalidraw-assets/Virgil.woff2", "config/providers.json",
    "library/00-教学画笔精选（合集）.excalidrawlib", "library/LICENSE",
  ];
  for (const file of required) {
    if (!files.includes(file) || statSync(join(pkg, file)).size === 0) {
      throw new Error(`安装包缺少必需文件：${file}`);
    }
  }
  const html = readFileSync(join(pkg, "dsh-plugin/web/index.html"), "utf8");
  const js = html.match(/<script[^>]+src="(\/assets\/[^"]+\.js)"/)?.[1];
  const css = html.match(/<link[^>]+href="(\/assets\/[^"]+\.css)"/)?.[1];
  if (![js, css].every((asset) => asset && files.includes("dsh-plugin/web" + asset))) {
    throw new Error("安装包缺少画板首页引用的脚本或样式");
  }
  const forbidden = files.filter((f) => /(^|\/)(\.env|providers\.local\.json|data\/|node_modules\/)/.test(f) || /\.(log|tmp)$/.test(f));
  if (forbidden.length) throw new Error(`安装包里混进了不该带的文件：${forbidden.join(", ")}`);
  const secretLike = files.filter((f) => /\.(json|js|mjs|txt|command|md|ps1|bat)$/.test(f))
    .filter((f) => /\bsk-[A-Za-z0-9]{16,}/.test(readFileSync(join(pkg, f), "utf8")));
  if (secretLike.length) throw new Error(`这些文件里像是有 API Key：${secretLike.join(", ")}`);
  return files;
}

// 跨平台生成 Windows ZIP 时显式使用 UTF-8，保证资源管理器能读出中文文件名。
const ZIP_WINDOWS = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory($env:TALOS_PACK_SOURCE, $env:TALOS_PACK_ZIP, [System.IO.Compression.CompressionLevel]::Optimal, $true, [System.Text.Encoding]::UTF8)
`;
const ZIP_UTF8 = `
import os, sys, zipfile
src, out = sys.argv[1], sys.argv[2]
base = os.path.dirname(src)
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    for d, dirs, files in os.walk(src):
        dirs.sort()
        for f in sorted(files):
            p = os.path.join(d, f)
            z.write(p, os.path.relpath(p, base))
`;
mkdirSync(outDir, { recursive: true });
for (const target of wanted) {
  const spec = TARGETS[target];
  const { stage, pkg } = assemble(target, spec);
  const files = check(pkg);
  const zip = join(outDir, spec.zipName);
  if (existsSync(zip)) rmSync(zip);
  if (target === "mac") {
    execFileSync("ditto", ["-c", "-k", "--sequesterRsrc", "--keepParent", pkg, zip]);
  } else if (process.platform === "win32") {
    execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ZIP_WINDOWS], {
      env: { ...process.env, TALOS_PACK_SOURCE: pkg, TALOS_PACK_ZIP: resolve(zip) },
    });
  } else {
    execFileSync("python3", ["-I", "-c", ZIP_UTF8, pkg, zip]);
  }
  rmSync(stage, { recursive: true, force: true });
  const mb = (statSync(zip).size / 1024 / 1024).toFixed(1);
  console.log(`✓ ${target === "mac" ? "Mac" : "Windows"} 安装包：${zip}（${mb} MB，${files.length} 个文件）`);
}
