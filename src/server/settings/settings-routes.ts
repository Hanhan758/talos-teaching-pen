// /api/settings：GET 读、PUT 存（立即生效）、POST /test 测连通、POST /secret 存密钥到钥匙串。
import { z } from "zod";
import type { RouteResult } from "../routes";
import type { SettingsService } from "./settings-service";

const TestSchema = z.object({ section: z.enum(["intent", "drawing", "speech"]), config: z.unknown() });
const SecretSchema = z.object({ name: z.unknown(), value: z.unknown() });

const failure = (e: unknown, status = 400): RouteResult => ({
  status,
  body: { error: e instanceof z.ZodError ? e.issues.map((i) => i.message).join("；") : e instanceof Error ? e.message : String(e) },
});

export async function handleSettings(service: SettingsService, method: string, url: string, readBody: () => Promise<unknown>): Promise<RouteResult | null> {
  const path = url.split("?")[0];
  if (!path.startsWith("/api/settings")) return null;
  try {
    if (path === "/api/settings" && method === "GET") return { status: 200, body: await service.info() };
    if (path === "/api/settings" && method === "PUT") {
      const body = (await readBody()) as { config?: unknown };
      service.save(body.config);
      return { status: 200, body: await service.info() };
    }
    if (path === "/api/settings/test" && method === "POST") {
      const body = TestSchema.parse(await readBody());
      return { status: 200, body: await service.test(body.section, body.config) };
    }
    if (path === "/api/settings/secret" && method === "POST") {
      const body = SecretSchema.parse(await readBody());
      return { status: 200, body: { credential: await service.saveSecret(body.name, body.value) } };
    }
  } catch (e) {
    return failure(e);
  }
  return { status: 404, body: { error: "not found" } };
}
