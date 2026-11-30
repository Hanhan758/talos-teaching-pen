// 模型设置：指令理解、矢量画图、语音识别三块，各自可测连通；保存后立即生效，不用重启。
import { type ReactNode, useEffect, useRef, useState } from "react";
import { type ProvidersConfig, ProvidersConfigSchema } from "../../shared/providers-config";
import type { SettingsInfo, SettingsSection, SettingsTestResult } from "../../shared/settings";
import { Field } from "./fields";
import { ModelFields } from "./ModelFields";
import { switchDrawing, switchIntent } from "./presets";
import { settingsApi } from "./settings-api";
import { SpeechFields } from "./SpeechFields";
import "./settings.css";

type TestState = Partial<Record<SettingsSection, SettingsTestResult | "running">>;

function Section(props: { title: string; desc: string; section: SettingsSection; test: TestState; onTest(s: SettingsSection): void; children: ReactNode }) {
  const result = props.test[props.section];
  return (
    <section className="set-section">
      <header>
        <div>
          <h3>{props.title}</h3>
          <p>{props.desc}</p>
        </div>
        <button type="button" className="tp-btn outline" disabled={result === "running"} onClick={() => props.onTest(props.section)}>
          {result === "running" ? "测试中…" : "测试连接"}
        </button>
      </header>
      {props.children}
      {result && result !== "running" && (
        <p className={"set-result " + (result.ok ? "ok" : "bad")} role="status">
          {result.ok ? "✓ " : "✗ "}{result.message}<span>{result.elapsedMs} ms</span>
        </p>
      )}
    </section>
  );
}

export function SettingsDialog(props: { onClose(): void; onSaved(): void }) {
  const [info, setInfo] = useState<SettingsInfo | null>(null);
  const [config, setConfig] = useState<ProvidersConfig | null>(null);
  const [test, setTest] = useState<TestState>({});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(props.onClose);
  closeRef.current = props.onClose;

  // 只在打开时读一次：父组件重绘不能冲掉正在编辑的内容
  useEffect(() => {
    let alive = true;
    settingsApi.load().then(
      (i) => alive && (setInfo(i), setConfig(i.config)),
      (e) => alive && setError(e instanceof Error ? e.message : String(e)),
    );
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current();
    window.addEventListener("keydown", onKey);
    dialogRef.current?.focus();
    return () => {
      alive = false;
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  const update = (next: ProvidersConfig) => {
    setConfig(next);
    setError("");
    // 设置变了，之前的测试结果不再作数
    setTest((t) => Object.fromEntries(Object.entries(t).filter(([, v]) => v === "running")) as TestState);
  };

  const runTest = async (section: SettingsSection) => {
    if (!config) return;
    setTest((t) => ({ ...t, [section]: "running" }));
    const result = await settingsApi.test(section, config).catch((e): SettingsTestResult => ({ ok: false, message: e instanceof Error ? e.message : String(e), elapsedMs: 0 }));
    setTest((t) => ({ ...t, [section]: result }));
  };

  const save = async () => {
    if (!config) return;
    const checked = ProvidersConfigSchema.safeParse(config);
    if (!checked.success) return setError("还有没填对的地方：" + checked.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("；"));
    setSaving(true);
    try {
      await settingsApi.save(checked.data);
      props.onSaved();
      props.onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="set-backdrop" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className="set-dialog" role="dialog" aria-modal="true" aria-labelledby="set-title" tabIndex={-1} ref={dialogRef}>
        <header className="set-head">
          <h2 id="set-title">模型设置</h2>
          <button type="button" className="tp-btn ghost icon-only" aria-label="关闭" onClick={props.onClose}>✕</button>
        </header>
        <div className="set-body">
          {!config || !info ? (
            <p className="set-hint">{error || "读取设置中…"}</p>
          ) : (
            <>
              <p className="set-note">
                保存后立即生效，不用重启。密钥只存在钥匙串或环境变量里，设置文件只记"去哪里取"。
                {info.source === "default" && " 当前显示的是默认设置，保存后写入 config/providers.local.json。"}
              </p>
              <Section title="指令理解" desc="把说的话变成画图操作" section="intent" test={test} onTest={runTest}>
                <Field label="方式">
                  {(id) => (
                    <select id={id} value={config.intent.provider} onChange={(e) => update({ ...config, intent: switchIntent(e.target.value as "rule" | "llm", config.intent, info.secretStorage === "env-file") })}>
                      <option value="llm">大模型（听得懂各种说法）</option>
                      <option value="rule">内置规则（免费，只认固定说法）</option>
                    </select>
                  )}
                </Field>
                {config.intent.provider === "llm" && (
                  <>
                    <ModelFields info={info} model={config.intent.model} onChange={(model) => config.intent.provider === "llm" && update({ ...config, intent: { ...config.intent, model } })} />
                    <Field label="出错时">
                      {(id) => (
                        <label className="set-check" htmlFor={id}>
                          <input id={id} type="checkbox" checked={config.intent.provider === "llm" && config.intent.fallbackToRule}
                            onChange={(e) => config.intent.provider === "llm" && update({ ...config, intent: { ...config.intent, fallbackToRule: e.target.checked } })} />
                          模型调用失败时改用内置规则
                        </label>
                      )}
                    </Field>
                  </>
                )}
              </Section>
              <Section title="矢量画图" desc="图标库里没有的东西，让模型现画线条图" section="drawing" test={test} onTest={runTest}>
                <Field label="方式">
                  {(id) => (
                    <select id={id} value={config.drawing.provider} onChange={(e) => update({ ...config, drawing: switchDrawing(e.target.value as "none" | "llm", config.drawing, config.intent, info.secretStorage === "env-file") })}>
                      <option value="llm">大模型现画</option>
                      <option value="none">只用图标库</option>
                    </select>
                  )}
                </Field>
                {config.drawing.provider === "llm" && (
                  <ModelFields info={info} model={config.drawing.model} onChange={(model) => update({ ...config, drawing: { provider: "llm", model } })} />
                )}
              </Section>
              <Section title="语音识别" desc="说「画板，……」时把声音转成文字" section="speech" test={test} onTest={runTest}>
                <SpeechFields info={info} speech={config.speech} onChange={(speech) => update({ ...config, speech })} />
              </Section>
            </>
          )}
        </div>
        <footer className="set-foot">
          {error && config && <p className="set-error" role="alert">{error}</p>}
          <button type="button" className="tp-btn ghost" onClick={props.onClose}>取消</button>
          <button type="button" className="tp-btn primary big" disabled={!config || saving} onClick={save}>{saving ? "保存中…" : "保存并生效"}</button>
        </footer>
      </div>
    </div>
  );
}
