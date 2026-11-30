// 可启动的教学画笔后端：开发时由 index.ts 启动，装进 DeepSeek Harness 时由插件 Host 启动。
import { createServer, type IncomingMessage, type Server } from "node:http";
import { dirname, join } from "node:path";
import { buildProviders, loadProvidersConfig, readEnvFile } from "./config";
import { createSecretSource } from "./credentials";
import { handleLibrary } from "./library/library-routes";
import { createLibraryStore } from "./library/library-store";
import { handlePages } from "./pages/page-routes";
import { createPageStore } from "./pages/page-store";
import { handleDrawSvg, handleIntent, handleProviders, type RouteResult } from "./routes";
import { createSettingsService } from "./settings/settings-service";
import { handleSettings } from "./settings/settings-routes";
import { handleSummarize } from "./summary/summary-routes";
import { attachSpeechSocket, isLocalOrigin } from "./speech/speech-socket";
import { serveStatic } from "./static-files";

const MAX_BODY = 256 * 1024;
// 一页画布可能有上千笔手绘线，保存接口放宽到 8MB
const MAX_PAGE_BODY = 8 * 1024 * 1024;
const LIBRARY_SEED = "00-教学画笔精选（合集）.excalidrawlib";

export interface TeachingPenOptions {
  /** 项目目录：读 config/、.env、library/，默认数据放 data/pages，素材库存 data/library.json */
  root: string;
  port: number;
  dataDir?: string;
  /** 构建好的网页目录；不给时只提供 /api（开发模式由 Vite 提供网页） */
  staticDir?: string;
  env?: NodeJS.ProcessEnv;
  log?: (message: string) => void;
}

export interface RunningTeachingPen {
  url: string;
  close(): Promise<void>;
}

async function readJson(req: IncomingMessage, limit = MAX_BODY): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new Error("请求体过大");
    chunks.push(chunk as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

/**
 * 只接受本机页面：Host 必须是本机地址（防 DNS 重绑定），有 Origin 时也必须是本机。
 * 设置接口能改密钥发往哪里，不能让别的网站借浏览器调用。
 */
export function isLocalRequest(host: string | undefined, origin: string | undefined): boolean {
  if (!host) return false;
  const hostname = host.startsWith("[") ? host.slice(0, host.indexOf("]") + 1) : host.split(":")[0];
  return LOCAL_HOSTS.has(hostname) && isLocalOrigin(origin);
}

export async function startTeachingPen(options: TeachingPenOptions): Promise<RunningTeachingPen> {
  const log = options.log ?? (() => {});
  const env = { ...(options.env ?? process.env), ...readEnvFile(options.root) };
  let providers = buildProviders(loadProvidersConfig(options.root), createSecretSource(env), log);
  const settings = createSettingsService({
    root: options.root,
    env,
    apply: (config) => {
      providers = buildProviders(config, createSecretSource(env), log);
      log(`设置已更新：指令理解=${providers.intent.id} 矢量图=${providers.drawing.id} 语音=${providers.speechId}`);
    },
  });
  const dataDir = options.dataDir ?? join(options.root, "data/pages");
  const pages = createPageStore(dataDir);
  // 素材库放在页面目录旁边；没保存过时用项目自带的精选合集
  const library = createLibraryStore(join(dirname(dataDir), "library.json"), join(options.root, "library", LIBRARY_SEED));
  log(`指令理解=${providers.intent.id} 矢量图=${providers.drawing.id} 语音=${providers.speechId} 页面目录=${dataDir}`);

  const server: Server = createServer(async (req, res) => {
    const url = req.url ?? "/";
    if (!isLocalRequest(req.headers.host, req.headers.origin)) {
      res.writeHead(403, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: "只接受本机页面的请求" }));
      return;
    }
    if (options.staticDir && req.method === "GET" && !url.startsWith("/api/") && serveStatic(options.staticDir, url, res)) return;
    let result: RouteResult;
    try {
      const pageResult = (await handlePages(pages, req.method ?? "GET", url, () => readJson(req, MAX_PAGE_BODY)))
        ?? (await handleLibrary(library, req.method ?? "GET", url, () => readJson(req, MAX_PAGE_BODY)))
        ?? (await handleSettings(settings, req.method ?? "GET", url, () => readJson(req)));
      if (pageResult) result = pageResult;
      else if (req.method === "POST" && url === "/api/intent") result = await handleIntent(providers, await readJson(req));
      else if (req.method === "POST" && url === "/api/summarize") result = await handleSummarize(providers.summarizer, await readJson(req, MAX_PAGE_BODY));
      else if (req.method === "POST" && url === "/api/draw-svg") result = await handleDrawSvg(providers, await readJson(req));
      else if (req.method === "GET" && url === "/api/providers") result = handleProviders(providers);
      else result = { status: 404, body: { error: "not found" } };
    } catch (e) {
      result = { status: 400, body: { error: e instanceof Error ? e.message : "bad request" } };
    }
    if (result.status >= 500) log(`${url} ${result.status} ${JSON.stringify(result.body).slice(0, 200)}`);
    res.writeHead(result.status, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(result.body));
  });
  const sockets = attachSpeechSocket(server, () => providers.speech, log);

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  const port = (server.address() as { port: number }).port;
  const url = `http://127.0.0.1:${port}`;
  log(`listening on ${url}`);
  return {
    url,
    close: () =>
      new Promise<void>((resolve) => {
        sockets.clients.forEach((c) => c.terminate());
        sockets.close();
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
