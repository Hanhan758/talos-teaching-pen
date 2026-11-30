// Excalidraw 的薄封装：执行器只通过这里读写场景，方便以后换画布版本。
import type { Viewport } from "./geometry";
import type { SceneElementLike } from "./items";

// Excalidraw 元素字段很多，这里只约束执行器用到的部分
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type El = SceneElementLike & Record<string, any>;

export interface Scene {
  elements(): El[];
  /** 新元素追加，已有 id 的元素替换 */
  upsert(changed: readonly El[]): void;
  clear(): void;
  viewport(): Viewport;
  convert(skeletons: readonly Record<string, unknown>[]): El[];
}

interface ExcalidrawApiLike {
  getSceneElements(): readonly unknown[];
  getSceneElementsIncludingDeleted(): readonly unknown[];
  // 参数类型放宽：Excalidraw 的元素类型很严格，执行器构造的是同形对象
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  updateScene(scene: { elements: readonly any[] }): void;
  getAppState(): { scrollX: number; scrollY: number; width: number; height: number; zoom: { value: number } };
}

export function createExcalidrawScene(
  api: ExcalidrawApiLike,
  convert: (skeletons: readonly Record<string, unknown>[]) => readonly unknown[],
): Scene {
  return {
    elements: () => api.getSceneElements() as El[],
    upsert(changed) {
      const byId = new Map(changed.map((e) => [e.id, e]));
      const current = api.getSceneElementsIncludingDeleted() as El[];
      const known = new Set(current.map((e) => e.id));
      api.updateScene({
        elements: [...current.map((e) => byId.get(e.id) ?? e), ...changed.filter((e) => !known.has(e.id))],
      });
    },
    clear: () => api.updateScene({ elements: [] }),
    viewport() {
      const s = api.getAppState();
      const z = s.zoom.value;
      return { x: -s.scrollX, y: -s.scrollY, width: s.width / z, height: s.height / z };
    },
    convert: (skeletons) => convert(skeletons) as El[],
  };
}
