// 语音识别的设置：千问 Realtime（屈原语音模块）、任意 OpenAI 兼容转写、浏览器自带识别。
import type { SpeechConfig } from "../../shared/providers-config";
import type { SettingsInfo } from "../../shared/settings";
import { CredentialField, Field } from "./fields";
import { switchSpeech, TRANSCRIBE_PRESETS } from "./presets";

export function SpeechFields(props: { speech: SpeechConfig; onChange(speech: SpeechConfig): void; info: SettingsInfo }) {
  const { speech, onChange, info } = props;
  return (
    <>
      <Field label="识别服务">
        {(id) => (
          <select id={id} value={speech.provider} onChange={(e) => onChange(switchSpeech(e.target.value as SpeechConfig["provider"], speech, info.secretStorage === "env-file"))}>
            <option value="qwen-realtime">千问 Realtime（屈原语音模块同款，流式）</option>
            <option value="openai-transcribe">OpenAI 兼容转写（按句识别）</option>
            <option value="web-speech">浏览器自带识别（免密钥，国内可能用不了）</option>
          </select>
        )}
      </Field>
      {speech.provider === "qwen-realtime" && (
        <>
          {(info.secretStorage !== "env-file" || speech.useQuyuanSettings) && <Field label="屈原设置" hint={info.quyuan.workspaceId ? `屈原模块：业务空间 ${info.quyuan.workspaceId} · ${info.quyuan.region}` : "屈原模块还没填业务空间"}>
            {(id) => (
              <label className="set-check" htmlFor={id}>
                <input id={id} type="checkbox" checked={speech.useQuyuanSettings}
                  onChange={(e) => onChange({ ...speech, useQuyuanSettings: e.target.checked, apiKey: e.target.checked ? speech.apiKey : speech.apiKey ?? (info.secretStorage === "env-file" ? { env: "DASHSCOPE_API_KEY" } : { quyuan: true }) })} />
                复用屈原模块的业务空间、地域和密钥
              </label>
            )}
          </Field>}
          {!speech.useQuyuanSettings && (
            <>
              <Field label="业务空间 ID">
                {(id) => <input id={id} value={speech.workspaceId ?? ""} spellCheck={false} onChange={(e) => onChange({ ...speech, workspaceId: e.target.value.trim() || undefined })} />}
              </Field>
              <Field label="地域">
                {(id) => <input id={id} value={speech.region ?? ""} placeholder="cn-beijing" spellCheck={false} onChange={(e) => onChange({ ...speech, region: e.target.value.trim() || undefined })} />}
              </Field>
            </>
          )}
          <Field label="转写模型">
            {(id) => <input id={id} value={speech.transcriptionModel} spellCheck={false} onChange={(e) => onChange({ ...speech, transcriptionModel: e.target.value.trim() })} />}
          </Field>
          {!speech.useQuyuanSettings && (
            <CredentialField info={info} value={speech.apiKey} suggestedName="dashscope" onChange={(apiKey) => onChange({ ...speech, apiKey })} />
          )}
        </>
      )}
      {speech.provider === "openai-transcribe" && (
        <>
          <Field label="服务商">
            {(id) => (
              <select id={id} value={TRANSCRIBE_PRESETS.find((p) => p.baseUrl === speech.baseUrl)?.id ?? "custom"}
                onChange={(e) => {
                  const p = TRANSCRIBE_PRESETS.find((x) => x.id === e.target.value);
                  if (p) onChange({ ...speech, baseUrl: p.baseUrl, model: p.model });
                }}>
                {TRANSCRIBE_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                <option value="custom">自定义</option>
              </select>
            )}
          </Field>
          <Field label="接口地址" hint="到 /v1 为止，不含 /audio/transcriptions">
            {(id) => <input id={id} value={speech.baseUrl} spellCheck={false} onChange={(e) => onChange({ ...speech, baseUrl: e.target.value.trim() })} />}
          </Field>
          <Field label="模型名">
            {(id) => <input id={id} value={speech.model} spellCheck={false} onChange={(e) => onChange({ ...speech, model: e.target.value.trim() })} />}
          </Field>
          <Field label="语言">
            {(id) => <input id={id} value={speech.language} spellCheck={false} onChange={(e) => onChange({ ...speech, language: e.target.value.trim() })} />}
          </Field>
          <CredentialField info={info} value={speech.apiKey} suggestedName="transcribe" onChange={(apiKey) => onChange({ ...speech, apiKey })} />
        </>
      )}
    </>
  );
}
