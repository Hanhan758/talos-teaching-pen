import { createSecretSource, readQuyuanSettings, type CommandRunner } from "./credentials";

const keychain = (entries: Record<string, string>): CommandRunner & { calls: number } => {
  const fn = Object.assign(async (_file: string, args: readonly string[]) => {
    fn.calls++;
    const value = entries[`${args[2]}/${args[4]}`];
    if (value === undefined) throw new Error("not found");
    return value + "\n";
  }, { calls: 0 });
  return fn;
};

describe("凭据来源", () => {
  it("环境变量、钥匙串、屈原模块三种来源", async () => {
    const run = keychain({ "svc/acc": "k1", "md.talos.quyuan/aliyun-api-key": "qk" });
    const s = createSecretSource({ MY_KEY: "env-k" }, run);
    await expect(s.get({ env: "MY_KEY" })).resolves.toBe("env-k");
    await expect(s.get({ keychain: { service: "svc", account: "acc" } })).resolves.toBe("k1");
    await expect(s.get({ quyuan: true })).resolves.toBe("qk");
    expect(s.describe({ quyuan: true })).toMatch(/屈原/);
    expect(s.describe({ env: "X" })).toBe("环境变量 X");
  });

  it("成功的结果只取一次，失败的不缓存", async () => {
    const run = keychain({ "svc/acc": "k1" });
    const s = createSecretSource({}, run);
    await s.get({ keychain: { service: "svc", account: "acc" } });
    await s.get({ keychain: { service: "svc", account: "acc" } });
    expect(run.calls).toBe(1);
    await expect(s.get({ keychain: { service: "no", account: "x" } })).rejects.toThrow(/读不到钥匙串 no\/x/);
    await expect(s.get({ keychain: { service: "no", account: "x" } })).rejects.toThrow();
    expect(run.calls).toBe(3);
    await expect(s.get({ env: "MISSING" })).rejects.toThrow(/未设置/);
    await expect(createSecretSource({}, keychain({ "svc/acc": "  " })).get({ keychain: { service: "svc", account: "acc" } })).rejects.toThrow();
  });

  it("读取屈原模块设置，缺地域和模型时用默认值，缺业务空间报错", async () => {
    const run: CommandRunner = async (_f, args) => {
      if (args[2] === "quyuan.workspace-id") return "ws-1\n";
      throw new Error("missing");
    };
    await expect(readQuyuanSettings(run)).resolves.toEqual({ workspaceId: "ws-1", region: "cn-beijing", model: "qwen3.5-omni-flash-realtime" });
    await expect(readQuyuanSettings(async () => "")).rejects.toThrow(/workspace-id/);
  });
});
