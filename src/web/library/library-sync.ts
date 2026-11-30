// 素材库与后端同步：打开画板时读入（首次是自带的精选合集），增删素材后自动保存。
// 读取失败时不保存，免得用空库覆盖掉已保存的素材。

export interface LibraryItemLike {
  id: string;
}

export interface LibraryTransport {
  load(): Promise<LibraryItemLike[]>;
  save(items: readonly LibraryItemLike[]): Promise<void>;
}

const idsOf = (items: readonly LibraryItemLike[]) => items.map((i) => i.id).join("\n");

export interface LibrarySync {
  /** 读入素材库；失败时返回空数组并停用保存 */
  load(): Promise<LibraryItemLike[]>;
  /** Excalidraw 的 onLibraryChange：内容没变就不存，连续改动合并成一次保存 */
  onChange(items: readonly LibraryItemLike[]): void;
}

export function createLibrarySync(
  transport: LibraryTransport,
  opts: { delayMs?: number; onError?: (e: unknown) => void; schedule?: (fn: () => void, ms: number) => () => void } = {},
): LibrarySync {
  const delay = opts.delayMs ?? 300;
  const schedule = opts.schedule ?? ((fn, ms) => {
    const t = setTimeout(fn, ms);
    return () => clearTimeout(t);
  });
  let enabled = false;
  let lastIds: string | null = null;
  let cancel: (() => void) | null = null;

  return {
    async load() {
      try {
        const items = await transport.load();
        lastIds = idsOf(items);
        enabled = true;
        return items;
      } catch (e) {
        opts.onError?.(e);
        return [];
      }
    },
    onChange(items) {
      if (!enabled) return;
      const ids = idsOf(items);
      if (ids === lastIds) return;
      cancel?.();
      cancel = schedule(() => {
        cancel = null;
        lastIds = ids;
        transport.save(items).catch((e) => {
          lastIds = null; // 下次改动时重试
          opts.onError?.(e);
        });
      }, delay);
    },
  };
}

export const httpLibraryTransport: LibraryTransport = {
  async load() {
    const res = await fetch("/api/library");
    const data = (await res.json().catch(() => ({}))) as { libraryItems?: LibraryItemLike[]; error?: string };
    if (!res.ok || !Array.isArray(data.libraryItems)) throw new Error(data.error ?? `读取素材库失败 ${res.status}`);
    return data.libraryItems;
  },
  async save(items) {
    const res = await fetch("/api/library", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ libraryItems: items }),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(data.error ?? `保存素材库失败 ${res.status}`);
    }
  },
};
