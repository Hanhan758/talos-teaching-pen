// 设置页的基础表单件：一行字段、密钥来源选择。
import { type ReactNode, useId, useState } from "react";
import type { CredentialSpec } from "../../shared/providers-config";
import type { SettingsInfo } from "../../shared/settings";
import { settingsApi } from "./settings-api";

export function Field(props: { label: string; hint?: ReactNode; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="set-field">
      <label htmlFor={id}>{props.label}</label>
      <div className="set-control">
        {props.children(id)}
        {props.hint && <p className="set-hint">{props.hint}</p>}
      </div>
    </div>
  );
}

type CredentialKind = "quyuan" | "keychain" | "env" | "none";
const kindOf = (c: CredentialSpec | undefined): CredentialKind => (!c ? "none" : "quyuan" in c ? "quyuan" : "env" in c ? "env" : "keychain");

export function CredentialField(props: {
  value: CredentialSpec | undefined;
  onChange(value: CredentialSpec | undefined): void;
  info: SettingsInfo;
  /** 新建钥匙串条目时建议的名称，例如 deepseek */
  suggestedName: string;
}) {
  const { value, onChange, info } = props;
  const kind = kindOf(value);
  const [secret, setSecret] = useState("");
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const account = value && "keychain" in value ? value.keychain.account : props.suggestedName;
  const envDatalist = useId();
  const envFile = info.secretStorage === "env-file";
  const envAccount = value && "env" in value && /^([A-Z][A-Z0-9_]{0,63})_API_KEY$/.exec(value.env)?.[1];

  const switchKind = (next: CredentialKind) => {
    setNote(null);
    if (next === "none") onChange(undefined);
    else if (next === "quyuan") onChange({ quyuan: true });
    else if (next === "env") onChange({ env: envFile ? props.suggestedName.toUpperCase().replace(/[^A-Z0-9]/g, "_") + "_API_KEY" : info.envKeys[0] ?? "API_KEY" });
    else onChange({ keychain: { service: info.keychainService, account } });
  };

  const storeSecret = async () => {
    setSaving(true);
    setNote(null);
    try {
      onChange(await settingsApi.saveSecret(envFile && envAccount ? envAccount : account, secret.trim()));
      setSecret("");
      setNote({ ok: true, text: "密钥已保存" });
    } catch (e) {
      setNote({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Field label="密钥" hint={kind === "quyuan" && !info.quyuan.keyAvailable ? "⚠️ 钥匙串里没找到屈原模块的密钥，请先在屈原里填好" : undefined}>
      {(id) => (
        <div className="set-stack">
          <select id={id} value={kind} onChange={(e) => switchKind(e.target.value as CredentialKind)}>
            {(!envFile || kind === "quyuan") && <option value="quyuan">用屈原模块的阿里云密钥</option>}
            {(!envFile || kind === "keychain") && <option value="keychain">存在钥匙串里的密钥</option>}
            <option value="env">环境变量 / .env</option>
            <option value="none">不需要密钥（本机服务）</option>
          </select>
          {value && "keychain" in value && (
              <input aria-label="钥匙串条目名称" value={value.keychain.account} spellCheck={false}
                onChange={(e) => onChange({ keychain: { ...value.keychain, account: e.target.value } })} />
          )}
          {((kind === "keychain" && !envFile) || (envFile && envAccount)) && (
            <div className="set-row">
              <input aria-label="新密钥" type="password" placeholder="粘贴新密钥（已存过可留空）" value={secret}
                autoComplete="off" onChange={(e) => setSecret(e.target.value)} />
              <button type="button" className="tp-btn outline" disabled={!secret.trim() || saving} onClick={storeSecret}>
                {saving ? "保存中…" : "保存密钥"}
              </button>
            </div>
          )}
          {value && "env" in value && (
            <>
              <input aria-label="环境变量名" list={envDatalist} value={value.env} spellCheck={false}
                onChange={(e) => onChange({ env: e.target.value.toUpperCase() })} />
              <datalist id={envDatalist}>{info.envKeys.map((k) => <option key={k} value={k} />)}</datalist>
            </>
          )}
          {note && <p className={"set-hint " + (note.ok ? "ok" : "bad")}>{note.text}</p>}
        </div>
      )}
    </Field>
  );
}
