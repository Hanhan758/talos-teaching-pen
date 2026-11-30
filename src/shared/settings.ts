// 设置页与后端之间的数据格式。
import type { ProvidersConfig } from "./providers-config";

export type SettingsSection = "intent" | "drawing" | "speech";

/** 设置页存密钥时用的钥匙串服务名 */
export const SETTINGS_KEYCHAIN_SERVICE = "talos-teaching-pen";

export interface SettingsInfo {
  config: ProvidersConfig;
  /** local：config/providers.local.json；default：还没保存过，显示的是 providers.json */
  source: "local" | "default";
  /** 已设置的、像密钥的环境变量名（只给名字，不给值） */
  envKeys: string[];
  quyuan: { keyAvailable: boolean; workspaceId?: string; region?: string };
  keychainService: string;
  secretStorage: "env-file" | "keychain";
}

export interface SettingsTestResult {
  ok: boolean;
  message: string;
  elapsedMs: number;
}
