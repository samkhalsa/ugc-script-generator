import type { ScriptBeat } from "./schema.js";

// Stock clips for list scripts: each item shows a free stock image in a box, and the creator needs
// a link to it. The links come from Pexels' search API (free licence, no attribution), never from
// the model: a made-up link is worse than none. Off without PEXELS_API_KEY, and then the script
// keeps the description of each clip and no link.

export interface StockHit {
  url: string;
  description: string;
}
export type StockSearch = (q: string) => Promise<StockHit[]>;

/** Up to two landscape photos for a search, best first. Empty on any failure: a missing link is fine, a broken draft is not. */
export async function pexelsSearch(q: string, http: typeof fetch = fetch): Promise<StockHit[]> {
  const key = process.env.PEXELS_API_KEY;
  if (!key || !q.trim()) return [];
  try {
    const res = await http(`https://api.pexels.com/v1/search?per_page=2&orientation=landscape&query=${encodeURIComponent(q.trim().slice(0, 100))}`, { headers: { Authorization: key }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return [];
    const data = (await res.json()) as { photos?: { url?: unknown; alt?: unknown }[] };
    return (data.photos ?? [])
      .filter((p): p is { url: string; alt?: unknown } => typeof p.url === "string" && /^https:\/\/www\.pexels\.com\//.test(p.url))
      .map((p) => ({ url: p.url, description: typeof p.alt === "string" && p.alt.trim() ? p.alt.trim().slice(0, 120) : q.trim() }));
  } catch {
    return [];
  }
}

const MAX_SEARCHES = 14;

/** Give every inset a main link and an alternate. Returns how many insets there were and how many got a link. */
export async function fillInsets(beats: ScriptBeat[], search: StockSearch | null): Promise<{ beats: ScriptBeat[]; wanted: number; found: number }> {
  let wanted = 0;
  let found = 0;
  const out: ScriptBeat[] = [];
  for (const b of beats) {
    if (!b.inset || b.product) {
      out.push(b.inset && b.product ? { ...b, inset: null } : b);
      continue;
    }
    wanted++;
    const hits = search && wanted <= MAX_SEARCHES && b.inset.description.trim() ? await search(b.inset.description) : [];
    if (hits.length) found++;
    out.push({ ...b, inset: { description: b.inset.description, url: hits[0]?.url ?? null, alt_description: hits[1]?.description ?? null, alt_url: hits[1]?.url ?? null } });
  }
  return { beats: out, wanted, found };
}
