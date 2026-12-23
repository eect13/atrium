const SOURCE_TAIL = /\s+[-–—|]\s*(?:help\.)?x\.com\s*$/i;
const PROFILE_ON_X = /\(@[\w.]+\)\s+on X(?:\s+[-–—]\s*x\.com)?\s*$/i;
const EMOJI_BITS = /\p{Extended_Pictographic}|\p{Emoji_Component}|[\uFE0F\u200D]/gu;

export const NEWS_TAGS = [
  "World",
  "Business",
  "Markets",
  "Tech",
  "AI",
  "Science",
  "Sports",
  "Entertainment",
  "Opinion",
  "Philippines",
] as const;
export type NewsTag = (typeof NEWS_TAGS)[number];

const CAT_TAG: Record<string, NewsTag> = {
  ph: "Philippines",
  philippines: "Philippines",
  top: "World",
  world: "World",
  tech: "Tech",
  ai: "AI",
  sports: "Sports",
  business: "Business",
  entertainment: "Entertainment",
  science: "Science",
  markets: "Markets",
  opinion: "Opinion",
  x: "World",
};

export function asNewsTag(raw: string | undefined): NewsTag {
  const k = (raw ?? "").trim().toLowerCase();
  if (!k) return "World";
  const mapped = CAT_TAG[k];
  if (mapped) return mapped;
  return NEWS_TAGS.find((t) => t.toLowerCase() === k) ?? "World";
}

export function asNewsFilter(raw: string | undefined): NewsTag | "All" {
  const k = (raw ?? "").trim();
  if (!k || /^all$/i.test(k)) return "All";
  return NEWS_TAGS.find((t) => t.toLowerCase() === k.toLowerCase()) ?? "All";
}

/** Persisted filter. Known sections stay. An explicit desk country (Vietnam) stays. Anything else is All. */
export function keepNewsChip(raw: string | undefined): string {
  const known = asNewsFilter(raw);
  if (known !== "All") return known;
  const k = (raw ?? "").trim().replace(/\s+/g, " ");
  if (!k || /^all$/i.test(k)) return "All";
  if (/^[A-Za-z][A-Za-z .'’-]{1,32}$/.test(k)) return k;
  return "All";
}

/** Desk country beside the outlet when it is not already the section. Never read from the title. */
export function storyDesk(s: { category?: string; region?: string }): string {
  const section = asNewsTag(s.category);
  const place = (s.region ?? "").trim();
  if (!place || /^world$/i.test(place) || place === section) return "";
  return place;
}
export function tagStory(s: { title?: string; desc?: string; src?: string; category?: string; region?: string }): string {
  const section = asNewsTag(s.category);
  const place = (s.region ?? "").trim();
  if (section === "World" && place && !/^world$/i.test(place)) return place;
  return section;
}

export function newsTagList<T extends { title: string; desc?: string; src?: string; category?: string; region?: string }>(
  items: T[],
): string[] {
  const seen = new Set<string>();
  for (const it of items) seen.add(tagStory(it));
  const known = NEWS_TAGS.filter((t) => seen.has(t));
  const extra = [...seen].filter((t) => !(NEWS_TAGS as readonly string[]).includes(t)).sort((a, b) => a.localeCompare(b));
  return [...known, ...extra];
}

const JUNK_STORY =
  /\b(call for (?:applications|proposals)|fundsforngos|sponsored content|apply now|register now|this is today'?s edition of the download|sign up for (?:our )?newsletter|partner content|advertorial|experience ai cohort|scholarship(?:s)? (?:for|program))\b/i;
const JUNK_COHORT = /\bcohort\b[\s\S]{0,48}\bngos?\b/i;

const OUTLET_TAIL =
  /\s+[-–—]\s*(?:[\w.-]+\.(?:com|net|org|ph)|inquirer(?:\.net)?|philstar|rappler|bbc(?: news)?|reuters|bloomberg|the guardian|al jazeera|abs-cbn|gma(?: news)?|variety|techcrunch|the verge|ars technica|manila (?:bulletin|times)|bilyonaryo)\s*$/i;

const CLICKBAIT = /^(look|watch|photos?|in photos|breaking|update)[:.\s]/i;

const STOP = new Set([
  "the",
  "a",
  "an",
  "to",
  "of",
  "in",
  "on",
  "for",
  "and",
  "as",
  "at",
  "by",
  "is",
  "it",
  "its",
  "with",
  "from",
  "after",
  "over",
  "into",
]);

const HTML_NAMED: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  mdash: "—",
  ndash: "–",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
};

function decodeHtmlEntities(s: string) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (raw, token: string) => {
    if (token[0] === "#") {
      const code =
        token[1] === "x" || token[1] === "X"
          ? Number.parseInt(token.slice(2), 16)
          : Number.parseInt(token.slice(1), 10);
      return Number.isInteger(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : raw;
    }
    return HTML_NAMED[token.toLowerCase()] ?? raw;
  });
}

/**
 * Strip HTML tags (including entity-encoded and double-encoded RSS tags like
 * `&lt;a href="..."&gt;` from Google News, plus truncated trailing `<a href=...` fragments)
 * down to clean plain text.
 */
export function stripHtmlText(raw: string): string {
  if (!raw) return "";
  const unwrapped = raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  // Decode entities BEFORE stripping tags so `&lt;a href="..."&gt;` is stripped properly.
  const decoded = decodeHtmlEntities(decodeHtmlEntities(unwrapped));
  const noBlocks = decoded
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ");
  const stripped = noBlocks
    .replace(/<[^>]+>/g, " ")
    .replace(/<[a-z/!][^>]*$/i, "");
  return decodeHtmlEntities(stripped)
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function cleanHeadline(title: string) {
  return stripHtmlText(title)
    .replace(SOURCE_TAIL, "")
    .replace(PROFILE_ON_X, "")
    .replace(OUTLET_TAIL, "")
    .replace(/\s+/g, " ")
    .trim();
}

function isJunk(title: string, src = "", link = "") {
  return JUNK_STORY.test(title) || JUNK_COHORT.test(title) || JUNK_STORY.test(src) || JUNK_STORY.test(link);
}

/** Drop emoji-only tweets, X chrome, ads, and untitled rows. Keep real headlines. */
export function keepStory(story: { title: string; link?: string; src?: string; category?: string }) {
  const raw = story.title.trim();
  if (!raw || /^untitled$/i.test(raw)) return false;
  const link = story.link ?? "";
  if (/help\.x\.com/i.test(raw) || /help\.x\.com/i.test(link)) return false;
  if (PROFILE_ON_X.test(raw)) return false;

  const title = cleanHeadline(raw);
  if (!title || /^untitled$/i.test(title) || /^x\.com$/i.test(title)) return false;
  if (isJunk(title, story.src ?? "", link)) return false;

  const noEmoji = title.replace(EMOJI_BITS, " ");
  const letters = noEmoji.match(/\p{L}/gu) ?? [];
  const words = noEmoji.match(/\p{L}[\p{L}'’-]{1,}/gu) ?? [];
  if (letters.length < 8 || words.length < 2) return false;

  const fromX =
    story.category === "X" ||
    story.src === "X" ||
    /(?:^|[./])x\.com(?:\/|$)/i.test(link) ||
    SOURCE_TAIL.test(raw);

  if (fromX) {
    if (letters.length < 28 || words.length < 6) return false;
    if (title.length < 40 && !/[.!?…]/.test(title)) return false;
  }
  return true;
}

/** Collapse near-duplicates, prefer fresh copy, then mix sources and tags. */
export function mixStories<T extends { title?: string; src?: string; category?: string; date?: string; link?: string; desc?: string }>(
  items: T[],
  limit = 40,
  now = Date.now(),
): T[] {
  const clustered = clusterStories(items, now);
  const out: T[] = [];
  const used = new Set<number>();
  let lastSrc = "";
  let lastTag = "";
  const srcCount = new Map<string, number>();
  const tagCount = new Map<string, number>();

  while (out.length < limit && used.size < clustered.length) {
    let best = -1;
    let bestScore = -Infinity;
    for (let i = 0; i < clustered.length; i += 1) {
      if (used.has(i)) continue;
      const row = clustered[i]!;
      const src = row.src;
      const tag = row.tag;
      const seenSrc = srcCount.get(src) ?? 0;
      const seenTag = tagCount.get(tag) ?? 0;
      let n = row.score;
      if (src === lastSrc) n -= 0.42;
      if (tag === lastTag) n -= 0.18;
      n -= seenSrc * 0.1;
      n -= seenTag * 0.04;
      if (seenSrc >= 3) n -= 0.22;
      n -= i * 1e-6;
      if (n > bestScore) {
        bestScore = n;
        best = i;
      }
    }
    if (best < 0) break;
    const pick = clustered[best]!;
    used.add(best);
    out.push(pick.item);
    lastSrc = pick.src;
    lastTag = pick.tag;
    srcCount.set(lastSrc, (srcCount.get(lastSrc) ?? 0) + 1);
    tagCount.set(lastTag, (tagCount.get(lastTag) ?? 0) + 1);
  }
  return out;
}

type IndexedStory<T> = {
  item: T;
  score: number;
  idx: number;
  src: string;
  tag: string;
  tokens: string[];
  tokenSet: Set<string>;
  linkKey: string;
  fp: string;
  prefix4: string;
};

function clusterStories<T extends { title?: string; src?: string; category?: string; date?: string; link?: string; desc?: string }>(
  items: T[],
  now: number,
): IndexedStory<T>[] {
  const scored: IndexedStory<T>[] = [];
  for (let idx = 0; idx < items.length; idx += 1) {
    const item = items[idx]!;
    const title = item.title ?? "";
    if (!title || isJunk(title, item.src ?? "", item.link ?? "")) continue;
    const tokens = storyTokens(title);
    const tokenSet = new Set(tokens);
    const fp = (tokens.slice(0, 7).join(" ") || title.toLowerCase().slice(0, 48)).trim();
    const prefix4 = tokens.length >= 3 ? tokens.slice(0, 4).join(" ") : "";
    const tag = tagStory({
      title,
      desc: item.desc,
      src: item.src,
      category: item.category,
    });
    scored.push({
      item,
      score: storyScore(item, now),
      idx,
      src: item.src || "_",
      tag,
      tokens,
      tokenSet,
      linkKey: canonicalLink(item.link),
      fp,
      prefix4,
    });
  }
  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);

  const kept: IndexedStory<T>[] = [];
  const seenLinks = new Set<string>();
  const seenFps = new Set<string>();
  const seenPrefix4 = new Set<string>();
  const byToken = new Map<string, number[]>();
  // Reusable zero-GC scratch arrays for exact Jaccard candidate counting.
  const counts = new Uint16Array(scored.length);
  const touched: number[] = [];

  for (const row of scored) {
    if (row.linkKey && seenLinks.has(row.linkKey)) continue;
    if (row.fp && seenFps.has(row.fp)) continue;
    if (row.prefix4 && seenPrefix4.has(row.prefix4)) continue;

    let isDup = false;
    if (row.tokens.length >= 4) {
      touched.length = 0;
      for (const tok of row.tokenSet) {
        const list = byToken.get(tok);
        if (!list) continue;
        for (let j = 0; j < list.length; j += 1) {
          const kIdx = list[j]!;
          const c = counts[kIdx]!;
          if (c === 0) touched.push(kIdx);
          counts[kIdx] = c + 1;
        }
      }
      const mySize = row.tokenSet.size;
      for (let j = 0; j < touched.length; j += 1) {
        const kIdx = touched[j]!;
        const shared = counts[kIdx]!;
        counts[kIdx] = 0;
        if (!isDup) {
          const candSize = kept[kIdx]!.tokenSet.size;
          if (candSize >= 4 && shared / (mySize + candSize - shared) >= 0.62) {
            isDup = true;
          }
        }
      }
    }
    if (isDup) continue;

    const kIdx = kept.length;
    kept.push(row);
    if (row.linkKey) seenLinks.add(row.linkKey);
    if (row.fp) seenFps.add(row.fp);
    if (row.prefix4) seenPrefix4.add(row.prefix4);
    if (row.tokenSet.size >= 4) {
      for (const tok of row.tokenSet) {
        let list = byToken.get(tok);
        if (!list) {
          list = [];
          byToken.set(tok, list);
        }
        list.push(kIdx);
      }
    }
  }
  return kept;
}

function storyTokens(title: string) {
  return title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP.has(w));
}

export function storyFingerprint(title: string) {
  const words = storyTokens(title);
  return (words.slice(0, 7).join(" ") || title.toLowerCase().slice(0, 48)).trim();
}

function canonicalLink(link?: string) {
  if (!link) return "";
  try {
    const u = new URL(link);
    if (u.hostname.includes("news.google.com")) return "";
    u.hash = "";
    u.search = "";
    return u.toString().replace(/\/+$/, "").toLowerCase();
  } catch {
    return link.replace(/[?#].*$/, "").replace(/\/+$/, "").toLowerCase();
  }
}

function storyScore(
  item: { src?: string; date?: string; title?: string; link?: string; desc?: string },
  now: number,
) {
  const hours = hoursAgo(item.date, now);
  let n = recencyPoints(hours);
  const link = (item.link ?? "").toLowerCase();
  const title = item.title ?? "";
  const desc = item.desc ?? "";
  if (/news\.google\.com/.test(link)) n -= 0.1;
  if (CLICKBAIT.test(title) || /\blive:/i.test(title)) n -= 0.16;
  if (title.length >= 36 && title.length <= 140) n += 0.06;
  if (title.length > 180) n -= 0.08;
  if (!item.date) n -= 0.08;
  if (desc.length >= 40) n += 0.03;
  return n;
}

function hoursAgo(date: string | undefined, now: number) {
  if (!date) return 72;
  const t = Date.parse(date);
  if (!Number.isFinite(t)) return 72;
  return Math.max(0, (now - t) / 3_600_000);
}

function recencyPoints(hours: number) {
  return Math.max(0.05, Math.exp(-hours / 26));
}

/** Compact age for a story timestamp. Hidden when the date is missing or stale. */
export function storyAge(date?: string, now = Date.now()): string | undefined {
  if (!date) return undefined;
  const t = Date.parse(date);
  if (!Number.isFinite(t)) return undefined;
  const h = Math.max(0, (now - t) / 3_600_000);
  if (h < 1) return `${Math.max(1, Math.round(h * 60))}m`;
  if (h < 24) return `${Math.round(h)}h`;
  const d = Math.round(h / 24);
  if (d > 21) return undefined;
  return `${d}d`;
}

