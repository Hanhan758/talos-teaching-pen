// 一个大模型的设置：服务商预设、地址、模型名、密钥来源。
import type { ModelConfig } from "../../shared/providers-config";
import type { SettingsInfo } from "../../shared/settings";
import { CredentialField, Field } from "./fields";
import { applyPreset, CUSTOM, MODEL_PRESETS, presetOf } from "./presets";

export function ModelFields(props: { model: ModelConfig; onChange(model: ModelConfig): void; info: SettingsInfo }) {
  const { model, onChange, info } = props;
  const preset = presetOf(model);
  const credential = model.apiKey ?? (model.apiKeyEnv ? { env: model.apiKeyEnv } : undefined);
  return (
    <>
      <Field label="服务商">
        {(id) => (
          <select id={id} value={preset} onChange={(e) => e.target.value !== CUSTOM && onChange(applyPreset(model, e.target.value, info.secretStorage === "env-file"))}>
            {MODEL_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            <option value={CUSTOM}>自定义（任意兼容服务）</option>
          </select>
        )}
      </Field>
      <Field label="接口类型" hint="绝大多数服务选「OpenAI 兼容」；Claude 原生协议选 Anthropic">
        {(id) => (
          <select id={id} value={model.adapter} onChange={(e) => onChange({ ...model, adapter: e.target.value as ModelConfig["adapter"] })}>
            <option value="openai-compatible">OpenAI 兼容（/chat/completions）</option>
            <option value="anthropic">Anthropic</option>
          </select>
        )}
      </Field>
      <Field label="接口地址" hint={model.adapter === "anthropic" ? "留空使用官方地址" : "到 /v1 为止，不含 /chat/completions"}>
        {(id) => (
          <input id={id} value={model.baseUrl ?? ""} spellCheck={false} placeholder="https://…/v1"
            onChange={(e) => onChange({ ...model, baseUrl: e.target.value.trim() || undefined })} />
        )}
      </Field>
      <Field label="模型名">
        {(id) => <input id={id} value={model.model} spellCheck={false} onChange={(e) => onChange({ ...model, model: e.target.value.trim() })} />}
      </Field>
      <CredentialField info={info} value={credential} suggestedName={preset === CUSTOM ? "my-model" : preset}
        onChange={(apiKey) => {
          const { apiKeyEnv: _old, ...rest } = model;
          onChange({ ...rest, apiKey });
        }} />
    </>
  );
}
