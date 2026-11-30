import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startTeachingPen } from "./app";
import { resolveStatic } from "./static-files";

function project() {
  const root = mkdtempSync(join(tmpdir(), "tp-app-"));
  mkdirSync(join(root, "config"));
  writeFileSync(join(root, "config/providers.json"), JSON.stringify({ intent: { provider: "rule" }, drawing: { provider: "none" }, speech: { provider: "web-speech" } }));
  writeFileSync(join(root, ".env"), "TP_APP_ONLY=1\n");
  const web = join(root, "web");
  mkdirSync(join(web, "assets"), { recursive: true });
  writeFileSync(join(web, "index.html"), "<title>教学画笔</title>");
  writeFileSync(join(web, "assets/a.js"), "1");
  return { root, web };
}

describe("静态文件", () => {
  it("只给 root 里的文件，无扩展名路径回到首页", () => {
    const { web } = project();
    expect(resolveStatic(web, "/")).toBe(join(web, "index.html"));
    expect(resolveStatic(web, "/assets/a.js?v=1")).toBe(join(web, "assets/a.js"));
    expect(resolveStatic(web, "/pages/2")).toBe(join(web, "index.html"));
    expect(resolveStatic(web, "/missing.js")).toBeNull();
    expect(resolveStatic(web, "/../../etc/passwd")).toBe(join(web, "index.html"));
    expect(resolveStatic(web, "/../../etc/passwd.txt")).toBeNull();
    expect(resolveStatic(web, "/%E0%A4%A")).toBeNull();
  });
});

describe("可启动后端", () => {
  it("提供网页和接口，关闭后释放端口，不改宿主环境变量", async () => {
    const { root, web } = project();
    const logs: string[] = [];
    const pen = await startTeachingPen({ root, port: 0, staticDir: web, env: {}, log: (m) => logs.push(m) });
    const page = await fetch(pen.url + "/");
    expect(page.headers.get("cache-control")).toBe("no-cache");
    expect(await page.text()).toContain("教学画笔");
    expect((await fetch(pen.url + "/assets/a.js")).headers.get("cache-control")).toContain("immutable");
    expect(await (await fetch(pen.url + "/api/providers")).json()).toMatchObject({ intent: "rule", speechMode: "browser" });
    expect((await fetch(pen.url + "/api/nope")).status).toBe(404);
    expect((await fetch(pen.url + "/api/intent", { method: "POST", body: "{bad" })).status).toBe(400);
    expect(process.env.TP_APP_ONLY).toBeUndefined();
    expect(logs.at(-1)).toMatch(/listening/);
    await pen.close();
    await expect(fetch(pen.url + "/")).rejects.toThrow();
  });

  it("端口被占用时报错", async () => {
    const { root } = project();
    const a = await startTeachingPen({ root, port: 0, env: {} });
    const port = Number(new URL(a.url).port);
    await expect(startTeachingPen({ root, port, env: {} })).rejects.toThrow(/EADDRINUSE/);
    await a.close();
  });
});
