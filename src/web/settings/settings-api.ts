// 设置页调用的后端接口。
import type { CredentialSpec, ProvidersConfig } from "../../shared/providers-config";
import type { SettingsInfo, SettingsSection, SettingsTestResult } from "../../shared/settings";

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `请求失败（${res.status}）`);
  return data;
}

export const settingsApi = {
  load: () => call<SettingsInfo>("GET", "/api/settings"),
  save: (config: ProvidersConfig) => call<SettingsInfo>("PUT", "/api/settings", { config }),
  test: (section: SettingsSection, config: ProvidersConfig) => call<SettingsTestResult>("POST", "/api/settings/test", { section, config }),
  saveSecret: (name: string, value: string) => call<{ credential: CredentialSpec }>("POST", "/api/settings/secret", { name, value }).then((r) => r.credential),
};
