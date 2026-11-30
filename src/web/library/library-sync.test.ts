import { createLibrarySync, type LibraryItemLike } from "./library-sync";

const items = (...ids: string[]): LibraryItemLike[] => ids.map((id) => ({ id }));

function harness(loadResult: LibraryItemLike[] | Error) {
  const saved: string[][] = [];
  const errors: unknown[] = [];
  let pending: (() => void) | null = null;
  const sync = createLibrarySync(
    {
      load: async () => {
        if (loadResult instanceof Error) throw loadResult;
        return loadResult;
      },
      save: async (list) => {
        saved.push(list.map((i) => i.id));
      },
    },
    {
      onError: (e) => errors.push(e),
      schedule: (fn) => {
        pending = fn;
        return () => (pending = null);
      },
    },
  );
  const flush = async () => {
    const run = pending;
    pending = null;
    run?.();
    await Promise.resolve();
  };
  return { sync, saved, errors, flush, hasPending: () => pending !== null };
}

describe("素材库同步", () => {
  it("读入后内容没变不保存，增删后合并成一次保存", async () => {
    const h = harness(items("a", "b"));
    expect(await h.sync.load()).toEqual(items("a", "b"));
    h.sync.onChange(items("a", "b"));
    expect(h.hasPending()).toBe(false);
    h.sync.onChange(items("a", "b", "c"));
    h.sync.onChange(items("b", "c"));
    await h.flush();
    expect(h.saved).toEqual([["b", "c"]]);
    h.sync.onChange(items("b", "c"));
    expect(h.hasPending()).toBe(false);
  });

  it("读取失败时返回空库且不保存", async () => {
    const h = harness(new Error("后端没开"));
    expect(await h.sync.load()).toEqual([]);
    h.sync.onChange(items());
    h.sync.onChange(items("x"));
    await h.flush();
    expect(h.saved).toEqual([]);
    expect(h.errors).toHaveLength(1);
  });

  it("保存失败后下次改动会重试", async () => {
    let fail = true;
    const saved: string[][] = [];
    let pending: (() => void) | null = null;
    const errors: unknown[] = [];
    const sync = createLibrarySync(
      {
        load: async () => items("a"),
        save: async (list) => {
          if (fail) throw new Error("磁盘满了");
          saved.push(list.map((i) => i.id));
        },
      },
      { onError: (e) => errors.push(e), schedule: (fn) => ((pending = fn), () => (pending = null)) },
    );
    await sync.load();
    sync.onChange(items("a", "b"));
    pending!();
    await new Promise((r) => setTimeout(r, 0));
    expect(errors).toHaveLength(1);
    fail = false;
    sync.onChange(items("a", "b"));
    pending!();
    await new Promise((r) => setTimeout(r, 0));
    expect(saved).toEqual([["a", "b"]]);
  });
});
