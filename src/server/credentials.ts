// 统一的凭据来源：环境变量、macOS 钥匙串，或复用本机"屈原"语音模块的配置。
// 配置文件里只写"去哪里取"，密钥本身从不进配置、日志或前端。
import { execFile } from "node:child_process";

export const QUYUAN_KEYCHAIN = { service: "md.talos.quyuan", account: "aliyun-api-key" } as const;
export const QUYUAN_DEFAULTS_DOMAIN = "md.talos.quyuan";

export { CredentialSchema, type CredentialSpec } from "../shared/providers-config";
import type { CredentialSpec } from "../shared/providers-config";

export class CredentialError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CredentialError";
  }
}

/** 运行系统命令的接口，测试时替换 */
export type CommandRunner = (file: string, args: readonly string[]) => Promise<string>;

export const runCommand: CommandRunner = (file, args) =>
  new Promise((resolve, reject) => {
    execFile(file, [...args], { timeout: 60_000 }, (error, stdout) => (error ? reject(error) : resolve(stdout)));
  });

export interface SecretSource {
  get(spec: CredentialSpec): Promise<string>;
  describe(spec: CredentialSpec): string;
}

/** 按来源取密钥，同一来源只取一次（钥匙串首次读取时 macOS 可能弹窗请求授权） */
export function createSecretSource(env: NodeJS.ProcessEnv, run: CommandRunner = runCommand): SecretSource {
  const cache = new Map<string, Promise<string>>();
  const describe = (spec: CredentialSpec) =>
    "env" in spec ? `环境变量 ${spec.env}` : "keychain" in spec ? `钥匙串 ${spec.keychain.service}/${spec.keychain.account}` : "屈原模块的阿里云密钥";

  async function load(spec: CredentialSpec): Promise<string> {
    if ("env" in spec) {
      const value = env[spec.env];
      if (!value) throw new CredentialError(`环境变量 ${spec.env} 未设置`);
      return value;
    }
    const { service, account } = "keychain" in spec ? spec.keychain : QUYUAN_KEYCHAIN;
    try {
      const value = (await run("security", ["find-generic-password", "-s", service, "-a", account, "-w"])).trim();
      if (!value) throw new Error("empty");
      return value;
    } catch {
      throw new CredentialError(`读不到${describe(spec)}（不存在，或没有允许本程序读取钥匙串）`);
    }
  }

  return {
    describe,
    get(spec) {
      const key = JSON.stringify(spec);
      let pending = cache.get(key);
      if (!pending) {
        pending = load(spec);
        // 失败不缓存，用户授权或补好配置后可以重试
        pending.catch(() => cache.delete(key));
        cache.set(key, pending);
      }
      return pending;
    },
  };
}

export interface QuyuanSettings {
  workspaceId: string;
  region: string;
  model: string;
}

/** 读取屈原模块保存的业务空间、地域、模型（都不是密钥） */
export async function readQuyuanSettings(run: CommandRunner = runCommand): Promise<QuyuanSettings> {
  const read = async (key: string, fallback?: string) => {
    try {
      const value = (await run("defaults", ["read", QUYUAN_DEFAULTS_DOMAIN, key])).trim();
      if (value) return value;
    } catch {
      // 没设置时用默认值
    }
    if (fallback !== undefined) return fallback;
    throw new CredentialError(`屈原模块还没有设置 ${key}，请先在屈原/Cockpit 设置里填写`);
  };
  return {
    workspaceId: await read("quyuan.workspace-id"),
    region: await read("quyuan.region", "cn-beijing"),
    model: await read("quyuan.model", "qwen3.5-omni-flash-realtime"),
  };
}
