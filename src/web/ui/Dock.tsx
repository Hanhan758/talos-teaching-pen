// 右下角操作区：上面是语音模块，下面是折叠条（页码、保存、最新状态），点按展开页签、示例、更多与完整状态。
import { useState, type CSSProperties } from "react";
import type { ProvidersInfo } from "../../shared/api";
import type { PageSessionState } from "../pages/page-session";
import { ExamplesMenu } from "./ExamplesMenu";
import { ChevronIcon } from "./icons";
import { MoreMenu } from "./MoreMenu";
import { PageTabs, saveText } from "./PageTabs";
import { usePopover } from "./use-popover";
import { useSidebarInset } from "./use-sidebar-inset";
import type { Recorder } from "../transcript/use-recorder";
import { VoiceButton, VoicePanel, type Heard, type VoiceTab } from "./VoiceDock";

export interface DockProps {
  pageState: PageSessionState;
  providers: ProvidersInfo | null;
  status: string;
  heard: Heard | null;
  recorder: Recorder;
  busy: boolean;
  listening: boolean;
  onCommand(text: string): void;
  onToggleMic(): void;
  onOpenPage(id: string): void;
  onNewPage(): void;
  onRetrySave(): void;
  onDeletePage(): void;
  onOpenSettings(): void;
}

function pageLabel(s: PageSessionState) {
  const total = s.pages.length;
  if (!total) return "画板";
  const index = s.pages.findIndex((p) => p.id === s.currentId) + 1;
  return `第 ${index || 1}/${total} 页`;
}

export function Dock(p: DockProps) {
  const voice = usePopover<HTMLDivElement>();
  const [expanded, setExpanded] = useState(false);
  const [tab, setTab] = useState<VoiceTab>("draw");
  const warn = p.status.startsWith("⚠️");
  const statusText = warn ? p.status.replace(/^⚠️\s*/, "") : p.status;
  const save = saveText(p.pageState);
  const sidebarInset = useSidebarInset();

  // 点语音按钮：展开识别输入框并顺手开麦；再点一次收起（麦克风保持开着）
  const onFab = () => {
    if (voice.open) return voice.close();
    voice.toggle();
    if (!p.listening) p.onToggleMic();
  };

  return (
    <div className={"corner-dock" + (sidebarInset ? " with-sidebar" : "")}
      style={sidebarInset ? ({ "--tp-inset": `${sidebarInset}px` } as CSSProperties) : undefined}>
      <div className="voice-anchor" ref={voice.ref}>
        <VoiceButton open={voice.open} listening={p.listening} busy={p.busy} recording={p.recorder.state.recording} onClick={onFab} />
        {voice.open && (
          <VoicePanel listening={p.listening} busy={p.busy} heard={p.heard} status={p.status}
            tab={tab} onTab={setTab} recorder={p.recorder}
            onClose={voice.close} onToggleMic={p.onToggleMic} onCommand={p.onCommand} />
        )}
      </div>

      {expanded && (
        <div className="dock-details" id="dock-details">
          <PageTabs state={p.pageState} onOpen={p.onOpenPage} onNew={p.onNewPage} onRetry={p.onRetrySave} />
          <div className="dock-tools">
            <ExamplesMenu onPick={p.onCommand} />
            <MoreMenu providers={p.providers} canDelete={p.pageState.pages.length > 0} onDeletePage={p.onDeletePage} onOpenSettings={p.onOpenSettings} />
          </div>
          <div className={"dock-status" + (warn ? " warn" : "")} aria-live="polite">
            {p.busy && <i className="spinner" aria-hidden="true" />}
            <span>{statusText}</span>
          </div>
        </div>
      )}

      <button className={"dock-pill" + (expanded ? " open" : "") + (warn ? " warn" : "")}
        aria-expanded={expanded} aria-controls="dock-details" onClick={() => setExpanded((v) => !v)}
        title={expanded ? "收起" : "展开页签、示例和状态"}>
        <i className={"pill-dot " + save.tone} aria-hidden="true" />
        <span className="pill-page">{pageLabel(p.pageState)}</span>
        <span className="pill-sep" aria-hidden="true" />
        {p.busy && <i className="spinner" aria-hidden="true" />}
        <span className="pill-status">{statusText}</span>
        <span className="pill-chevron" aria-hidden="true"><ChevronIcon /></span>
      </button>
    </div>
  );
}
