// Iconify 开源图标：按图标 id 下载 SVG；值为英文词时先搜索，优先线条风图标集。
const API = "https://api.iconify.design";
const PREFIX_ORDER = ["tabler", "lucide", "ph", "mdi"] as const;

const cache = new Map<string, Promise<{ id: string; svg: string }>>();

export function pickIcon(candidates: readonly string[]): string | undefined {
  const rank = (id: string) => {
    const i = PREFIX_ORDER.findIndex((p) => id.startsWith(p + ":"));
    return i < 0 ? PREFIX_ORDER.length : i;
  };
  return [...candidates].sort((a, b) => rank(a) - rank(b))[0];
}

async function search(word: string, fetchImpl: typeof fetch): Promise<string> {
  const res = await fetchImpl(`${API}/search?query=${encodeURIComponent(word)}&prefixes=${PREFIX_ORDER.join(",")}&limit=32`);
  if (!res.ok) throw new Error(`图标搜索失败：${res.status}`);
  const id = pickIcon(((await res.json()) as { icons?: string[] }).icons ?? []);
  if (!id) throw new Error(`图标库里没有「${word}」`);
  return id;
}

export function fetchIcon(spec: string, fetchImpl: typeof fetch = fetch): Promise<{ id: string; svg: string }> {
  const hit = cache.get(spec);
  if (hit) return hit;
  const task = (async () => {
    const id = spec.includes(":") ? spec : await search(spec, fetchImpl);
    const [prefix, name] = id.split(":");
    const res = await fetchImpl(`${API}/${prefix}/${name}.svg`);
    if (!res.ok) throw new Error(`图标下载失败：${id}`);
    return { id, svg: await res.text() };
  })();
  cache.set(spec, task);
  task.catch(() => cache.delete(spec));
  return task;
}
