// 生产模式下由后端直接提供网页（插件里没有 Vite）。只读 root 目录内的文件。
import { createReadStream, statSync } from "node:fs";
import type { ServerResponse } from "node:http";
import { extname, join, normalize, sep } from "node:path";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
};

/** 把请求路径映射成 root 下的文件；越出 root 或不存在返回 null。没有扩展名的路径回到 index.html */
export function resolveStatic(root: string, urlPath: string): string | null {
  let path: string;
  try {
    path = decodeURIComponent(urlPath.split("?")[0]);
  } catch {
    return null;
  }
  const rel = normalize(path).replace(/^([/\\])+/, "");
  const file = join(root, rel || "index.html");
  if (file !== root && !file.startsWith(root.endsWith(sep) ? root : root + sep)) return null;
  const isFile = (f: string) => {
    try {
      return statSync(f).isFile();
    } catch {
      return false;
    }
  };
  if (isFile(file)) return file;
  if (!extname(rel) && isFile(join(root, "index.html"))) return join(root, "index.html");
  return null;
}

export function serveStatic(root: string, urlPath: string, res: ServerResponse): boolean {
  const file = resolveStatic(root, urlPath);
  if (!file) return false;
  const type = TYPES[extname(file)] ?? "application/octet-stream";
  // 带哈希的构建产物可以长期缓存，页面本身每次都重新取
  const cache = file.includes(`${sep}assets${sep}`) ? "public, max-age=31536000, immutable" : "no-cache";
  res.writeHead(200, { "content-type": type, "cache-control": cache });
  createReadStream(file).pipe(res);
  return true;
}
