// 页面会话：唯一负责"现在是哪一页、有没有没保存的改动、什么时候保存"。
// 画布只通过 CanvasPort 读写，界面只订阅 PageSessionState，二者都不直接调页面接口。
import type { PageMeta, PageScene } from "../../shared/pages";
import type { PagesApi } from "./pages-api";

export type SaveStatus = "loading" | "saved" | "dirty" | "saving" | "error";

export interface PageSessionState {
  pages: PageMeta[];
  currentId: string | null;
  status: SaveStatus;
  savedAt: number | null;
  error: string | null;
}

export interface CanvasPort {
  read(): PageScene;
  load(scene: PageScene): void;
}

export type PageCommand = { action: "new" | "next" | "prev" } | { action: "goto"; index: number };

interface ElementVersion {
  id?: unknown;
  version?: unknown;
  isDeleted?: unknown;
}

/** 画布内容指纹：元素 id + 版本号。Excalidraw 每次修改元素都会增加 version */
export function sceneSignature(elements: readonly unknown[]): string {
  return elements
    .map((e) => {
      const el = e as ElementVersion;
      return `${String(el.id)}:${String(el.version)}:${el.isDeleted ? 1 : 0}`;
    })
    .join("|");
}

export interface PageSession {
  readonly state: PageSessionState;
  subscribe(listener: (s: PageSessionState) => void): () => void;
  init(): Promise<void>;
  /** 画布有变化时调用；只有内容真的变了才会安排保存 */
  notifyChange(elements: readonly unknown[]): void;
  flush(opts?: { keepalive?: boolean }): Promise<void>;
  open(id: string): Promise<void>;
  command(cmd: PageCommand): Promise<string>;
  removeCurrent(): Promise<void>;
  hasUnsaved(): boolean;
  dispose(): void;
}

export function createPageSession(api: PagesApi, canvas: CanvasPort, opts: { debounceMs?: number; remember?: { get(): string | null; set(id: string): void } } = {}): PageSession {
  const debounceMs = opts.debounceMs ?? 800;
  let state: PageSessionState = { pages: [], currentId: null, status: "loading", savedAt: null, error: null };
  let lastSignature = "";
  let timer: ReturnType<typeof setTimeout> | null = null;
  let saving: Promise<void> = Promise.resolve();
  const listeners = new Set<(s: PageSessionState) => void>();

  const set = (patch: Partial<PageSessionState>) => {
    state = { ...state, ...patch };
    listeners.forEach((l) => l(state));
  };
  const clearTimer = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  const indexOfCurrent = () => state.pages.findIndex((p) => p.id === state.currentId);

  async function saveNow(keepalive = false): Promise<void> {
    clearTimer();
    const id = state.currentId;
    if (!id || state.status !== "dirty") return;
    const scene = canvas.read();
    const signature = sceneSignature(scene.elements);
    set({ status: "saving" });
    try {
      const meta = await api.save(id, scene, { keepalive });
      lastSignature = signature;
      const changedSince = state.status === "dirty";
      set({
        pages: state.pages.map((p) => (p.id === meta.id ? meta : p)),
        status: changedSince ? "dirty" : "saved",
        savedAt: meta.updatedAt,
        error: null,
      });
      if (changedSince) schedule();
    } catch (e) {
      set({ status: "error", error: e instanceof Error ? e.message : String(e) });
    }
  }

  // 第一次改动后 debounceMs 内保存一次；期间的改动不再推迟计时，
  // 因为 Excalidraw 只要重绘就会回调 onChange，一直推迟就永远存不上
  function schedule() {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      saving = saving.then(() => saveNow());
    }, debounceMs);
  }

  async function flush(o: { keepalive?: boolean } = {}) {
    // 保存失败的页面也再试一次，免得切页时丢掉改动
    if (state.status === "error") set({ status: "dirty" });
    saving = saving.then(() => saveNow(o.keepalive));
    await saving;
  }

  async function open(id: string) {
    await flush();
    if (state.status === "error") throw new Error(`当前页没保存成功，先不切页：${state.error}`);
    const doc = await api.get(id);
    lastSignature = sceneSignature(doc.scene.elements);
    canvas.load(doc.scene);
    opts.remember?.set(id);
    set({ currentId: id, status: "saved", savedAt: doc.updatedAt, error: null });
  }

  async function createAndOpen(): Promise<PageMeta> {
    await flush();
    const meta = await api.create();
    set({ pages: [...state.pages, meta] });
    await open(meta.id);
    return meta;
  }

  const pageName = (i: number) => `第 ${i + 1} 页`;

  return {
    get state() {
      return state;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    async init() {
      try {
        let pages = await api.list();
        if (!pages.length) pages = [await api.create()];
        set({ pages });
        const remembered = opts.remember?.get();
        await open(pages.find((p) => p.id === remembered)?.id ?? pages[0].id);
      } catch (e) {
        set({ status: "error", error: e instanceof Error ? e.message : String(e) });
      }
    },

    notifyChange(elements) {
      if (!state.currentId || state.status === "loading") return;
      if (sceneSignature(elements) === lastSignature) return;
      // 正在保存时也标成 dirty：保存完成后会看到这个状态并再存一次。
      // 已经是 dirty 就不再通知界面——Excalidraw 每次重绘都会回调 onChange，重复通知会造成重绘死循环。
      if (state.status !== "dirty") set({ status: "dirty" });
      schedule();
    },

    flush,
    open,

    async command(cmd) {
      const i = indexOfCurrent();
      switch (cmd.action) {
        case "new": {
          await createAndOpen();
          return `新建了${pageName(state.pages.length - 1)}`;
        }
        case "next": {
          if (i >= state.pages.length - 1) {
            await createAndOpen();
            return `已经是最后一页，新建了${pageName(state.pages.length - 1)}`;
          }
          await open(state.pages[i + 1].id);
          return `翻到${pageName(i + 1)}`;
        }
        case "prev": {
          if (i <= 0) return "已经是第一页了";
          await open(state.pages[i - 1].id);
          return `翻到${pageName(i - 1)}`;
        }
        case "goto": {
          const target = state.pages[cmd.index - 1];
          if (!target) throw new Error(`没有第 ${cmd.index} 页，一共 ${state.pages.length} 页`);
          await open(target.id);
          return `翻到${pageName(cmd.index - 1)}`;
        }
      }
    },

    async removeCurrent() {
      const id = state.currentId;
      if (!id) return;
      clearTimer();
      const i = indexOfCurrent();
      const rest = await api.remove(id);
      set({ status: "saved", pages: rest });
      if (!rest.length) {
        const meta = await api.create();
        set({ pages: [meta] });
        await open(meta.id);
        return;
      }
      await open(rest[Math.min(i, rest.length - 1)].id);
    },

    hasUnsaved: () => state.status === "dirty" || state.status === "saving" || state.status === "error",

    dispose() {
      clearTimer();
      listeners.clear();
    },
  };
}
