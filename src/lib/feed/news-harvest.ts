import { httpText } from "../core/http.ts";
import {
  asStories,
  fillRumorLane,
  NEWS_LANE_MIN,
  newsAsked,
  prepRelated,
  relatedNewsUrl,
  undatedRelatedNewsUrl,
  rumorFillUrls,
  rumorNewsUrls,
  wireName,
  type RelatedStory,
} from "./news.ts";
import { isPseiItem } from "../finance/yahoo.ts";

export type RelatedDesk = {
  facts: RelatedStory[];
  rumors: RelatedStory[];
  earlier: RelatedStory[];
  missed: string[];
  asked: string[];
};

export type StoryBatch = { stories: RelatedStory[]; missed: string[] };
export type StoryPull = (urls: string[]) => Promise<StoryBatch>;

const HARVEST_TTL_MS = 10 * 60 * 1000;
const HARVEST_CAP = 64;

type CacheRow = { at: number; desk: RelatedDesk };
const harvestCache = new Map<string, CacheRow>();

export function harvestCacheKey(item: { kind: string; symbol: string; label: string; name?: string }) {
  return [item.kind, item.symbol, item.label, item.name ?? ""].join("\n").toLowerCase();
}

export function clearHarvestCache() {
  harvestCache.clear();
}

function fresh(row: CacheRow, now: number) {
  return now >= row.at && now - row.at < HARVEST_TTL_MS;
}

function dropStale(now: number) {
  for (const [key, row] of harvestCache) {
    if (!fresh(row, now)) harvestCache.delete(key);
  }
}

function remember(key: string, now: number, desk: RelatedDesk) {
  dropStale(now);
  harvestCache.delete(key);
  harvestCache.set(key, { at: now, desk });
  while (harvestCache.size > HARVEST_CAP) {
    const oldest = harvestCache.keys().next().value;
    if (oldest === undefined) break;
    harvestCache.delete(oldest);
  }
}

async function pullStories(urls: string[]): Promise<StoryBatch> {
  const stories: RelatedStory[] = [];
  const missed: string[] = [];
  const size = 4;
  for (let i = 0; i < urls.length; i += size) {
    const batch = urls.slice(i, i + size);
    const got = await Promise.all(
      batch.map(async (url) => {
        try {
          return { url, rows: asStories(await httpText(url)), ok: true as const };
        } catch {
          return { url, rows: [] as RelatedStory[], ok: false as const };
        }
      }),
    );
    for (const row of got) {
      if (!row.ok) missed.push(wireName(row.url));
      else stories.push(...row.rows);
    }
    if (i + size < urls.length) await new Promise((resolve) => setTimeout(resolve, 40));
  }
  return { stories, missed: [...new Set(missed)] };
}

async function loadHarvest(item: {
  label: string;
  symbol: string;
  name?: string;
  kind: string;
}, pull: StoryPull): Promise<RelatedDesk> {
  const urls: string[] = [];
  for (const window of ["1d", "7d", "30d"] as const) urls.push(relatedNewsUrl(item, window));
  const talk = item.kind === "stock" || item.kind === "global" || item.kind === "fx" || item.kind === "cmdty" || isPseiItem(item);
  if (talk) {
    urls.push(...rumorNewsUrls(item, "7d"));
    urls.push(...rumorNewsUrls(item, "30d"));
  }
  let pulled = await pull(urls);
  let related = prepRelated(pulled.stories, item);
  // Dated Google RSS can return 0 or only 1–2 hits for quieter tickers. An undated retry fills older history.
  if (related.length < 3) {
    const wide = await pull([undatedRelatedNewsUrl(item)]);
    pulled = {
      stories: [...pulled.stories, ...wide.stories],
      missed: [...new Set([...pulled.missed, ...wide.missed])],
    };
    related = prepRelated(pulled.stories, item);
  }
  let picked = fillRumorLane(related);
  if (picked.rumors.length < NEWS_LANE_MIN && talk) {
    const more = await pull(rumorFillUrls(item, "30d"));
    pulled = {
      stories: [...pulled.stories, ...more.stories],
      missed: [...new Set([...pulled.missed, ...more.missed])],
    };
    related = prepRelated(pulled.stories, item);
    picked = fillRumorLane(related);
  }
  return { facts: picked.facts, rumors: picked.rumors, earlier: picked.earlier, missed: pulled.missed, asked: newsAsked(item) };
}

function worthCaching(desk: RelatedDesk) {
  const stories = desk.facts.length + desk.rumors.length + desk.earlier.length;
  return desk.missed.length === 0 && stories > 0;
}

/** A full harvest is reused for ten minutes. A named miss is not cached. */
export async function harvestRelatedStories(
  item: {
    label: string;
    symbol: string;
    name?: string;
    kind: string;
  },
  opts?: { pull?: StoryPull; now?: number },
): Promise<RelatedDesk> {
  const now = opts?.now ?? Date.now();
  const key = harvestCacheKey(item);
  const hit = harvestCache.get(key);
  if (hit && fresh(hit, now)) {
    harvestCache.delete(key);
    harvestCache.set(key, hit);
    return hit.desk;
  }
  if (hit) harvestCache.delete(key);
  const desk = await loadHarvest(item, opts?.pull ?? pullStories);
  if (worthCaching(desk)) remember(key, now, desk);
  return desk;
}

export async function fetchRelatedStories({
  data,
}: {
  data: { label: string; symbol: string; name?: string; kind: string };
}) {
  return harvestRelatedStories(data);
}

/**
 * Fast widget/briefing loader for watched tickers: 1 undated query per ticker so we get the latest
 * headlines available even if the stock has been quiet for weeks or months, sorted newest-first.
 */
export async function fetchWatchHeadlines(
  items: { label: string; symbol: string; name?: string; kind: string }[],
  opts?: { limit?: number; pull?: StoryPull },
): Promise<{ stories: (RelatedStory & { ticker: string })[]; missed: string[] }> {
  const sample = items.slice(0, 5);
  const limit = opts?.limit ?? 8;
  if (!sample.length) return { stories: [], missed: [] };
  const pull = opts?.pull ?? pullStories;
  const rows: (RelatedStory & { ticker: string })[] = [];
  const missed: string[] = [];
  const batchSize = 3;

  for (let i = 0; i < sample.length; i += batchSize) {
    const chunk = sample.slice(i, i + batchSize);
    const results = await Promise.all(
      chunk.map(async (item) => {
        const hit = await pull([undatedRelatedNewsUrl(item)]);
        const picked = prepRelated(hit.stories, item);
        return {
          ticker: item.label,
          picked: picked.slice(0, 4).map((s) => ({ ...s, ticker: item.label })),
          missed: hit.missed,
        };
      }),
    );
    for (const r of results) {
      rows.push(...r.picked);
      missed.push(...r.missed);
    }
    if (i + batchSize < sample.length) await new Promise((resolve) => setTimeout(resolve, 40));
  }

  const seen = new Set<string>();
  const deduped: (RelatedStory & { ticker: string })[] = [];
  for (const s of rows.toSorted((a, b) => (Date.parse(b.date || "") || 0) - (Date.parse(a.date || "") || 0))) {
    if (!s.link || seen.has(s.link)) continue;
    seen.add(s.link);
    deduped.push(s);
    if (deduped.length >= limit) break;
  }
  return { stories: deduped, missed: [...new Set(missed)] };
}
