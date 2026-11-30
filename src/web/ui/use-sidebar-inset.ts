// Excalidraw 右侧侧栏（素材库）打开时量出它的宽度，让右下角操作区让到侧栏左边。
// 侧栏几乎占满整屏（手机）时不让位，避免操作区被挤出屏幕。
import { useEffect, useState } from "react";

const SIDEBAR = ".excalidraw .default-sidebar";

function measure(): number {
  const el = document.querySelector<HTMLElement>(SIDEBAR);
  if (!el) return 0;
  const width = el.getBoundingClientRect().width;
  return width > 0 && width < window.innerWidth * 0.7 ? Math.round(width) : 0;
}

export function useSidebarInset(): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const update = () => setInset(measure());
    const root = document.querySelector(".excalidraw") ?? document.body;
    const mo = new MutationObserver(update);
    mo.observe(root, { childList: true, subtree: true });
    window.addEventListener("resize", update);
    update();
    return () => {
      mo.disconnect();
      window.removeEventListener("resize", update);
    };
  }, []);
  return inset;
}
