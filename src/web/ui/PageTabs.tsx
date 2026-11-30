import type { PageSessionState } from "../pages/page-session";
import { PlusIcon } from "./icons";

const clock = (t: number) => new Date(t).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

export function saveText(s: PageSessionState): { text: string; tone: "ok" | "busy" | "bad" } {
  switch (s.status) {
    case "loading":
      return { text: "正在打开…", tone: "busy" };
    case "dirty":
      return { text: "即将保存", tone: "busy" };
    case "saving":
      return { text: "保存中…", tone: "busy" };
    case "error":
      return { text: `保存失败：${s.error ?? "未知错误"}`, tone: "bad" };
    case "saved":
      return { text: s.savedAt ? `已保存 ${clock(s.savedAt)}` : "已保存", tone: "ok" };
  }
}

export function PageTabs(props: { state: PageSessionState; onOpen(id: string): void; onNew(): void; onRetry(): void }) {
  const { state } = props;
  const save = saveText(state);
  return (
    <div className="page-group">
      <div className="segmented" role="tablist" aria-label="画布页">
        {state.pages.map((p, i) => (
          <button key={p.id} role="tab" aria-selected={p.id === state.currentId} title={p.title}
            className={"seg" + (p.id === state.currentId ? " current" : "")}
            onClick={() => p.id !== state.currentId && props.onOpen(p.id)}>
            {i + 1}
          </button>
        ))}
        <button className="seg add" aria-label="新建一页" title="新建一页（也可以说「新建一页」）" onClick={props.onNew}>
          <PlusIcon />
        </button>
      </div>
      <span className={"save " + save.tone} aria-live="polite" title={save.text}>
        <i className="dot" aria-hidden="true" />
        <span className="save-text">{save.text}</span>
        {state.status === "error" && <button className="text-btn" onClick={props.onRetry}>重试</button>}
      </span>
    </div>
  );
}
