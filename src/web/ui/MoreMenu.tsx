import type { ProvidersInfo } from "../../shared/api";
import { ChipIcon, GearIcon, TrashIcon } from "./icons";
import { usePopover } from "./use-popover";

export function MoreMenu(props: { providers: ProvidersInfo | null; canDelete: boolean; onDeletePage(): void; onOpenSettings(): void }) {
  const { open, toggle, close, ref } = usePopover<HTMLDivElement>();
  const p = props.providers;
  return (
    <div className="pop-anchor" ref={ref}>
      <button className="tp-btn ghost icon-only" aria-expanded={open} aria-haspopup="menu" aria-label="设置" title="设置" onClick={toggle}>
        <GearIcon size={18} />
      </button>
      {open && (
        <div className="tp-popover more" role="menu" aria-label="设置">
          <div className="menu-info">
            <ChipIcon />
            <dl>
              <dt>指令理解</dt><dd>{p?.intent ?? "后端未连接"}</dd>
              <dt>矢量图生成</dt><dd>{p?.drawing ?? "—"}</dd>
              <dt>语音识别</dt><dd>{p?.speech ?? "—"}</dd>
              <dt>对话总结</dt><dd>{p?.summary === "none" ? "未配置大模型" : (p?.summary ?? "—")}</dd>
            </dl>
          </div>
          <button role="menuitem" className="menu-item" onClick={() => { close(); props.onOpenSettings(); }}>
            <GearIcon />模型设置
          </button>
          <button role="menuitem" className="menu-item danger" disabled={!props.canDelete}
            onClick={() => { close(); props.onDeletePage(); }}>
            <TrashIcon />删除本页
          </button>
        </div>
      )}
    </div>
  );
}
