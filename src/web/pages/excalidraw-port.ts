// 把 Excalidraw 接成页面会话需要的 CanvasPort：只保存未删除的元素和视图位置。
import { restoreElements } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types/types";
import type { PageScene } from "../../shared/pages";
import type { CanvasPort } from "./page-session";

export function createExcalidrawPort(getApi: () => ExcalidrawImperativeAPI | null): CanvasPort {
  return {
    read() {
      const api = getApi();
      if (!api) return { elements: [], appState: {} };
      const s = api.getAppState();
      return {
        elements: [...api.getSceneElements()],
        appState: { viewBackgroundColor: s.viewBackgroundColor, scrollX: s.scrollX, scrollY: s.scrollY, zoom: s.zoom.value },
      };
    },
    load(scene: PageScene) {
      const api = getApi();
      if (!api) return;
      const a = scene.appState;
      api.updateScene({
        // restoreElements 会补齐旧版本或手改文件里缺的字段
        elements: restoreElements(scene.elements as never, null),
        appState: {
          viewBackgroundColor: a.viewBackgroundColor ?? api.getAppState().viewBackgroundColor,
          scrollX: a.scrollX ?? 0,
          scrollY: a.scrollY ?? 0,
          zoom: { value: (a.zoom ?? 1) as never },
        },
      });
      // 换页后不能撤销回上一页的内容
      api.history.clear();
    },
  };
}

/** 浏览器本地记住上次打开的页；隐私模式等读写失败时当作没有记录 */
export const rememberLastPage = {
  get(): string | null {
    try {
      return localStorage.getItem("teaching-pen:last-page");
    } catch {
      return null;
    }
  },
  set(id: string): void {
    try {
      localStorage.setItem("teaching-pen:last-page", id);
    } catch {
      // 记不住也不影响使用
    }
  },
};
