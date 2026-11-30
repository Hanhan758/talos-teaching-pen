// 多页画布：前后端共用的页面结构。
export interface PageMeta {
  id: string;
  title: string;
  /** 毫秒时间戳 */
  updatedAt: number;
}

/** 一页画布保存的内容：Excalidraw 元素 + 少量视图状态 */
export interface PageScene {
  elements: unknown[];
  appState: {
    viewBackgroundColor?: string;
    scrollX?: number;
    scrollY?: number;
    zoom?: number;
  };
}

export interface PageDocument extends PageMeta {
  scene: PageScene;
}

export interface PageListResponse {
  pages: PageMeta[];
}

export const PAGE_ID_PATTERN = /^p_[a-z0-9]{6,24}$/;
