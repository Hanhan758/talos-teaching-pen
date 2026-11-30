import { applyPreset, describeCredential, MODEL_PRESETS, presetOf, switchDrawing, switchIntent, switchSpeech } from "./presets";

describe("设置预设", () => {
  it("按地址认出服务商，地址末尾斜杠不影响，对不上算自定义", () => {
    expect(presetOf({ adapter: "openai-compatible", baseUrl: "https://api.deepseek.com/v1/" })).toBe("deepseek");
    expect(presetOf({ adapter: "anthropic" })).toBe("anthropic");
    expect(presetOf({ adapter: "openai-compatible", baseUrl: "https://my.gateway/v1" })).toBe("custom");
  });

  it("换预设带上地址和模型，预设没指定密钥时保留原来的", () => {
    const base = { adapter: "openai-compatible" as const, model: "x", baseUrl: "https://a/v1", apiKeyEnv: "OLD_KEY" };
    const ds = applyPreset(base, "deepseek");
    expect(ds).toEqual({ adapter: "openai-compatible", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat", apiKey: { env: "OLD_KEY" } });
    expect(applyPreset(ds, "dashscope").apiKey).toEqual({ quyuan: true });
    expect(applyPreset(ds, "anthropic").baseUrl).toBeUndefined();
    expect(applyPreset(ds, "nope")).toBe(ds);
    expect(MODEL_PRESETS.every((p) => p.model)).toBe(true);
  });

  it("切换实现给出能用的默认值，画图默认沿用指令理解的模型", () => {
    const intent = switchIntent("llm", { provider: "rule" });
    expect(intent).toMatchObject({ provider: "llm", fallbackToRule: true, model: { model: "qwen-plus" } });
    expect(switchIntent("llm", intent)).toBe(intent);
    expect(switchIntent("rule", intent)).toEqual({ provider: "rule" });
    const custom = { provider: "llm" as const, fallbackToRule: false, model: { adapter: "anthropic" as const, model: "c" } };
    expect(switchDrawing("llm", { provider: "none" }, custom)).toEqual({ provider: "llm", model: custom.model });
    expect(switchDrawing("llm", { provider: "none" }, { provider: "rule" })).toMatchObject({ model: { model: "qwen-plus" } });
    expect(switchDrawing("none", { provider: "llm", model: custom.model }, custom)).toEqual({ provider: "none" });
    const web = { provider: "web-speech" as const };
    expect(switchSpeech("web-speech", web)).toBe(web);
    expect(switchSpeech("qwen-realtime", web)).toMatchObject({ useQuyuanSettings: true });
    expect(switchSpeech("openai-transcribe", web)).toMatchObject({ model: "whisper-1", language: "zh" });
    expect(switchSpeech("web-speech", switchSpeech("qwen-realtime", web))).toEqual(web);
  });

  it("Windows 的百炼模型和流式语音共用本机环境变量", () => {
    const credential = { env: "DASHSCOPE_API_KEY" };
    expect(switchIntent("llm", { provider: "rule" }, true)).toMatchObject({ model: { apiKey: credential } });
    expect(switchDrawing("llm", { provider: "none" }, { provider: "rule" }, true)).toMatchObject({ model: { apiKey: credential } });
    expect(switchSpeech("qwen-realtime", { provider: "web-speech" }, true)).toMatchObject({
      useQuyuanSettings: false, apiKey: credential, url: expect.stringContaining("dashscope.aliyuncs.com"),
    });
  });

  it("密钥来源说明", () => {
    expect(describeCredential(undefined)).toBe("不需要密钥");
    expect(describeCredential({ quyuan: true })).toMatch(/屈原/);
    expect(describeCredential({ env: "A" })).toBe("环境变量 A");
    expect(describeCredential({ keychain: { service: "s", account: "a" } })).toBe("钥匙串 s / a");
  });
});
