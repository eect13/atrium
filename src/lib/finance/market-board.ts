import { BOOK_CCY, type BoardSort, type BoardTab, type BookCcy, type WatchItem, type WatchKind } from "../core/types.ts";
import { CCY_META } from "../core/format.ts";
import { nameWeight } from "./psei-weight.ts";

export type { BoardSort, BoardTab };

/** Official PSEi 30 — PSE CN-2026-0035, effective 3 Aug 2026. IMI and CNVRG are out; MYNLD is in. */
export const BLUECHIPS = new Set([
  "AC",
  "ACEN",
  "AEV",
  "ALI",
  "AREIT",
  "BDO",
  "BPI",
  "CBC",
  "CNPF",
  "DMC",
  "EMI",
  "GLO",
  "GTCAP",
  "ICT",
  "JFC",
  "JGS",
  "LTG",
  "MBT",
  "MER",
  "MONDE",
  "MYNLD",
  "PGOLD",
  "PLUS",
  "RCR",
  "SCC",
  "SM",
  "SMC",
  "SMPH",
  "TEL",
  "URC",
]);

export const PSEI_NAMES: Record<string, string> = {
  AC: "Ayala Corp",
  ACEN: "ACEN",
  AEV: "Aboitiz Equity",
  ALI: "Ayala Land",
  AREIT: "AREIT",
  BDO: "BDO Unibank",
  BPI: "Bank of the PH Islands",
  CBC: "China Bank",
  CNPF: "Century Pacific",
  DMC: "DMCI Holdings",
  EMI: "Emperador",
  GLO: "Globe",
  GTCAP: "GT Capital",
  ICT: "ICTSI",
  JFC: "Jollibee",
  JGS: "JG Summit",
  LTG: "LT Group",
  MBT: "Metrobank",
  MER: "Meralco",
  MONDE: "Monde Nissin",
  MYNLD: "Maynilad",
  PGOLD: "Puregold",
  PLUS: "DigiPlus",
  RCR: "RL Commercial REIT",
  SCC: "Semirara",
  SM: "SM Investments",
  SMC: "San Miguel",
  SMPH: "SM Prime",
  TEL: "PLDT",
  URC: "Universal Robina",
};

export const REITS = new Set([
  "AREIT",
  "RCR",
  "MREIT",
  "FILRT",
  "PREIT",
  "DDMP",
  "CREIT",
  "VREIT",
  "SRET",
  "KEEPR",
]);

export const DIVIDENDS = new Set([
  "TEL",
  "MER",
  "DMC",
  "SCC",
  "GLO",
  "URC",
  "PGOLD",
  "LTG",
  "AEV",
  "SMC",
  "BDO",
  "BPI",
  "MBT",
  "CBC",
  "PLUS",
  "CNPF",
]);

/** Universal banks in the official PSEi 30. CFA bank work is P/B and ROE, not a DCF of FCF. */
export const BANK_TICKERS = new Set(["BDO", "BPI", "MBT", "CBC"]);
export const BANK_ORDER = ["BDO", "BPI", "MBT", "CBC"] as const;

/** Bloomberg-style sleeve for the sheet. Banks and the two index REITs only. */
export function peerTickers(ticker: string): string[] | undefined {
  const t = ticker.replace(/^\^/, "").replace(/\.PS$/i, "").replace(/^PSE-/, "").trim().toUpperCase();
  if (BANK_TICKERS.has(t)) return [...BANK_ORDER];
  if (t === "AREIT" || t === "RCR") return ["AREIT", "RCR"];
  return undefined;
}
export const BINANCE_PAIRS: Record<string, { gecko: string; ticker: string; name: string }> = {
  BTCUSDT: { gecko: "bitcoin", ticker: "BTC", name: "Bitcoin" },
  ETHUSDT: { gecko: "ethereum", ticker: "ETH", name: "Ethereum" },
  SOLUSDT: { gecko: "solana", ticker: "SOL", name: "Solana" },
  XRPUSDT: { gecko: "ripple", ticker: "XRP", name: "XRP" },
  BNBUSDT: { gecko: "binancecoin", ticker: "BNB", name: "BNB" },
  DOGEUSDT: { gecko: "dogecoin", ticker: "DOGE", name: "Dogecoin" },
  ADAUSDT: { gecko: "cardano", ticker: "ADA", name: "Cardano" },
  TRXUSDT: { gecko: "tron", ticker: "TRX", name: "TRON" },
  AVAXUSDT: { gecko: "avalanche-2", ticker: "AVAX", name: "Avalanche" },
  LINKUSDT: { gecko: "chainlink", ticker: "LINK", name: "Chainlink" },
  TONUSDT: { gecko: "the-open-network", ticker: "TON", name: "Toncoin" },
  SUIUSDT: { gecko: "sui", ticker: "SUI", name: "Sui" },
  DOTUSDT: { gecko: "polkadot", ticker: "DOT", name: "Polkadot" },
  LTCUSDT: { gecko: "litecoin", ticker: "LTC", name: "Litecoin" },
  BCHUSDT: { gecko: "bitcoin-cash", ticker: "BCH", name: "Bitcoin Cash" },
  SHIBUSDT: { gecko: "shiba-inu", ticker: "SHIB", name: "Shiba Inu" },
  UNIUSDT: { gecko: "uniswap", ticker: "UNI", name: "Uniswap" },
  USDCUSDT: { gecko: "usd-coin", ticker: "USDC", name: "USD Coin" },
};

export const DEFAULT_GECKO_IDS = Object.values(BINANCE_PAIRS).map((p) => p.gecko);

export const CRYPTO_GROUPS = [
  { id: "all", label: "All" },
  { id: "majors", label: "Majors" },
  { id: "l1", label: "Layer 1" },
  { id: "defi", label: "DeFi" },
  { id: "memes", label: "Memes" },
  { id: "stable", label: "Stablecoins" },
] as const;

export type CryptoGroup = (typeof CRYPTO_GROUPS)[number]["id"];

export const CRYPTO_CATEGORY: Record<string, Exclude<CryptoGroup, "all">> = {
  BTC: "majors",
  ETH: "majors",
  BNB: "majors",
  XRP: "majors",
  LTC: "majors",
  BCH: "majors",
  SOL: "l1",
  ADA: "l1",
  TRX: "l1",
  AVAX: "l1",
  TON: "l1",
  SUI: "l1",
  DOT: "l1",
  LINK: "defi",
  UNI: "defi",
  DOGE: "memes",
  SHIB: "memes",
  USDT: "stable",
  USDC: "stable",
};

export function cryptoGroupOf(symbolOrLabel: string): Exclude<CryptoGroup, "all"> | undefined {
  const raw = symbolOrLabel
    .trim()
    .toUpperCase()
    .replace(/-USD[T]?$/, "");
  const key = raw.length > 4 && raw.endsWith("USDT") ? raw.slice(0, -4) : raw;
  const byBinance = Object.values(BINANCE_PAIRS).find(
    (p) => p.gecko.toUpperCase() === key || p.ticker === key,
  );
  if (byBinance) return CRYPTO_CATEGORY[byBinance.ticker];
  if (key === "TETHER") return "stable";
  return CRYPTO_CATEGORY[key];
}

const BOOK_CCY_SET = new Set<string>(BOOK_CCY);

export function parseFxPair(raw: string): { id: string; base: BookCcy; quote: BookCcy; label: string } | null {
  const cleaned = raw.trim().toUpperCase().replace(/[\s/_-]+/g, "").replace(/=X$/i, "");
  if (!cleaned) return null;
  if (cleaned.length === 3 && cleaned !== "USD" && BOOK_CCY_SET.has(cleaned)) {
    const quote = cleaned as BookCcy;
    return { id: `USD${quote}`, base: "USD", quote, label: `USD/${quote}` };
  }
  if (cleaned.length === 6) {
    const base = cleaned.slice(0, 3);
    const quote = cleaned.slice(3, 6);
    if (base !== quote && BOOK_CCY_SET.has(base) && BOOK_CCY_SET.has(quote)) {
      return { id: `${base}${quote}`, base: base as BookCcy, quote: quote as BookCcy, label: `${base}/${quote}` };
    }
  }
  return null;
}

export function fxPairItem(base: BookCcy, quote: BookCcy): WatchItem {
  const sym = `${base}${quote}`;
  const baseName = CCY_META[base]?.name ?? base;
  const quoteName = CCY_META[quote]?.name ?? quote;
  const name = quote === "PHP" ? baseName : `${baseName} / ${quoteName}`;
  return {
    id: sym.toLowerCase(),
    symbol: sym,
    label: `${base}/${quote}`,
    name,
    kind: "fx",
  };
}

export function resolveSearchWatch(
  hit: { symbol: string; name: string; type: string; exch: string },
  catalog: WatchItem[] = [],
): WatchItem {
  const ps = /\.PS$/i.test(hit.symbol);
  const symbol = ps ? hit.symbol.replace(/\.PS$/i, "").toUpperCase() : hit.symbol;
  const exch = hit.exch.toUpperCase();
  const type = hit.type.toUpperCase();
  const kind: WatchKind =
    ps || exch.includes("PSE") || exch.includes("PHILIPPINE")
      ? "stock"
      : type === "CRYPTOCURRENCY"
        ? "crypto"
        : type === "CURRENCY"
          ? "fx"
          : type === "FUTURE" || type === "COMMODITY"
            ? "cmdty"
            : "global";
  if (kind === "crypto") {
    const ticker = hit.symbol.replace(/-USD[T]?$/i, "").toUpperCase();
    const binance = BINANCE_PAIRS[`${ticker}USDT`];
    if (binance) {
      const cat = catalog.find((w) => w.kind === "crypto" && w.symbol === binance.gecko);
      if (cat) return cat;
      return { id: binance.ticker.toLowerCase(), symbol: binance.gecko, label: binance.ticker, name: binance.name, kind: "crypto" };
    }
    return { id: `yh-${hit.symbol}`, symbol: hit.symbol.toUpperCase(), label: ticker, name: hit.name, kind: "crypto" };
  }
  if (kind === "fx") {
    const parsed = parseFxPair(hit.symbol);
    if (parsed) {
      const cat = catalog.find((w) => w.kind === "fx" && w.symbol === parsed.id);
      if (cat) return cat;
      return fxPairItem(parsed.base, parsed.quote);
    }
    return { id: `yh-${hit.symbol}`, symbol: hit.symbol, label: hit.symbol, name: hit.name, kind: "fx" };
  }
  return {
    id: kind === "stock" ? `pse-${symbol}` : `yh-${hit.symbol}`,
    symbol,
    label: kind === "stock" ? symbol : hit.symbol,
    name: hit.name,
    kind,
  };
}

const FX_SEARCH_ALIASES: Record<string, string> = {
  CNY: "yuan rmb renminbi china chinese",
  JPY: "yen japan japanese",
  EUR: "euro europe european",
  GBP: "pound sterling uk british",
  KRW: "won korea korean",
  SGD: "singapore",
  HKD: "hong kong",
  TWD: "taiwan",
  THB: "baht thailand thai",
  MYR: "ringgit malaysia malaysian",
  INR: "rupee india indian",
  AED: "dirham uae dubai emirates",
  AUD: "australian australia",
  CAD: "canadian canada",
  CHF: "swiss franc switzerland",
  USD: "dollar us america",
  PHP: "peso philippine philippines",
};

export const PRIMARY_TABS: { id: BoardTab; label: string; short?: string }[] = [
  { id: "watcher", label: "Watcher" },
  { id: "all", label: "All" },
  { id: "cmdty", label: "Commodities", short: "Cmdty" },
  { id: "screen", label: "Screener" },
  { id: "crypto", label: "Crypto" },
  { id: "fx", label: "FX" },
];

export const PSE_TABS: { id: BoardTab; label: string }[] = [
  { id: "blue", label: "PSEi 30" },
  { id: "reit", label: "PSE REITs" },
  { id: "div", label: "PSE Dividends" },
];

export const BOARD_TABS: { id: BoardTab; label: string; short?: string }[] = [...PRIMARY_TABS, ...PSE_TABS];

export const BOARD_SORTS: { id: BoardSort; label: string }[] = [
  { id: "name", label: "Name" },
  { id: "wt", label: "Weight" },
  { id: "chg", label: "Change" },
  { id: "vol", label: "Volume" },
  { id: "last", label: "Last" },
];

export const SCREEN_SORTS: { id: BoardSort; label: string }[] = [
  { id: "pe", label: "PE" },
  { id: "cap", label: "Cap" },
];

export type TapeQuote = {
  id?: string;
  label?: string;
  price: number;
  change?: number;
  kind: WatchKind;
  ccy: string;
  php?: number;
  usd?: number;
  spark?: number[];
  volume?: number;
  avgVolume?: number;
  name?: string;
  high?: number;
  low?: number;
  pe?: number;
  marketCap?: number;
  yieldPct?: number;
  forwardPe?: number;
  pb?: number;
  roe?: number;
  weekHigh?: number;
  weekLow?: number;
  weekChange?: number;
  sma50?: number;
  sma200?: number;
  rsi?: number;
  beta?: number;
};

export type BoardRow = {
  key: string;
  item: WatchItem;
  q?: TapeQuote;
  watching: boolean;
};

export function inSleeve(set: Set<string>, ...ids: Array<string | undefined | null>) {
  for (const raw of ids) {
    if (!raw) continue;
    const u = raw.toUpperCase();
    if (set.has(u)) return true;
    const stripped = u.replace(/^PSE-/, "");
    if (set.has(stripped)) return true;
  }
  return false;
}

export function sparkFromMove(price: number, change?: number): number[] | undefined {
  if (!Number.isFinite(price) || price <= 0 || change == null || !Number.isFinite(change)) return undefined;
  const prev = price / (1 + change / 100);
  if (!Number.isFinite(prev) || prev <= 0) return undefined;
  return [prev, price];
}

export function downsample(values: number[], n: number): number[] {
  if (values.length <= n) return values;
  if (n <= 1) return [values[values.length - 1] ?? 0];
  const step = (values.length - 1) / (n - 1);
  return Array.from({ length: n }, (_, i) => values[Math.round(i * step)] ?? 0);
}

function needleOf(q: string) {
  return q
    .trim()
    .toLowerCase()
    .replace(/^\$/, "")
    .replace(/^pse[:\s-]+/, "");
}

function fxAliasesFor(label: string, symbol: string): string {
  const parsed = parseFxPair(symbol) ?? parseFxPair(label);
  const parts: string[] = ["forex fx currency"];
  if (parsed) {
    if (parsed.base === "PHP" || parsed.quote === "PHP") parts.push("peso");
    const a = FX_SEARCH_ALIASES[parsed.base];
    const b = FX_SEARCH_ALIASES[parsed.quote];
    if (a) parts.push(a);
    if (b) parts.push(b);
  } else if (/php/i.test(`${label} ${symbol}`)) {
    parts.push("peso");
  }
  return parts.join(" ");
}

function hayOf(item: { label: string; symbol: string; name?: string; kind?: string }) {
  const extra =
    item.kind === "fx"
      ? fxAliasesFor(item.label, item.symbol)
      : item.kind === "crypto"
        ? "crypto coin usd usdt"
        : item.kind === "stock"
          ? "stock pse"
          : item.kind === "global"
            ? "index stock nyse nasdaq global"
            : item.kind === "cmdty"
              ? "commodity gold oil metals"
              : "";
  return `${item.label} ${item.symbol} ${item.name ?? ""} ${item.kind ?? ""} ${extra}`.toLowerCase();
}

export function matchQuery(q: string, item: { label: string; symbol: string; name?: string; kind?: string }) {
  const needle = needleOf(q);
  if (!needle) return true;
  const label = item.label.toLowerCase();
  const symbol = item.symbol.toLowerCase();
  if (label === needle || symbol === needle) return true;
  if (label.startsWith(needle) || symbol.startsWith(needle)) return true;
  const hay = hayOf(item);
  return needle.split(/[\s/]+/).filter(Boolean).every((t) => hay.includes(t));
}

/** Higher is a closer ticker match. Used so “BDO” is not buried under a 24h sort. */
export function queryScore(q: string, item: { label: string; symbol: string; name?: string; kind?: string }) {
  const needle = needleOf(q);
  if (!needle) return 0;
  const label = item.label.toLowerCase();
  const symbol = item.symbol.toLowerCase();
  const name = (item.name ?? "").toLowerCase();
  const compact = (s: string) => s.replace(/[/\s-]/g, "");
  if (label === needle || symbol === needle) return 100;
  if (compact(label) === compact(needle) || compact(symbol) === compact(needle)) return 95;
  if (label.startsWith(needle) || symbol.startsWith(needle)) return 80;
  if (name === needle) return 70;
  const nameHead = name.split(/[\s/]+/)[0] ?? "";
  if (nameHead === needle) return 62;
  if (name.startsWith(needle)) return 55;
  if (name.includes(needle)) return 40;
  if (matchQuery(needle, item)) return 20;
  return 0;
}

export function rankByQuery<T extends { item: { label: string; symbol: string; name?: string; kind?: string } }>(
  rows: T[],
  q: string,
): T[] {
  const needle = needleOf(q);
  if (!needle) return rows;
  return [...rows].sort((a, b) => queryScore(needle, b.item) - queryScore(needle, a.item));
}

export function findInstrument(
  q: string,
  catalog: Array<{ id: string; label: string; symbol: string; name?: string; kind: WatchItem["kind"] }>,
): WatchItem | undefined {
  const needle = q
    .trim()
    .toLowerCase()
    .replace(/^\$/, "")
    .replace(/^pse[:\s-]+/, "");
  if (needle.length < 2) return undefined;
  const asWatch = (i: (typeof catalog)[number]): WatchItem => ({
    id: i.id,
    symbol: i.symbol,
    label: i.label,
    name: i.name,
    kind: i.kind,
  });
  const exact = catalog.filter(
    (i) => i.label.toLowerCase() === needle || i.symbol.toLowerCase() === needle || i.id.toLowerCase() === needle,
  );
  if (exact.length === 1) return asWatch(exact[0]!);
  if (exact.length > 1) {
    const labeled = exact.find((i) => i.label.toLowerCase() === needle);
    return asWatch(labeled ?? exact[0]!);
  }
  const named = catalog.filter((i) => (i.name ?? "").toLowerCase() === needle);
  if (named.length === 1) return asWatch(named[0]!);
  const starts = catalog.filter(
    (i) => i.label.toLowerCase().startsWith(needle) || (i.name ?? "").toLowerCase().startsWith(needle),
  );
  if (starts.length === 1) return asWatch(starts[0]!);
  const hits = catalog.filter((i) => matchQuery(needle, i));
  if (hits.length === 1) return asWatch(hits[0]!);
  return undefined;
}

export function tabForKind(kind: WatchItem["kind"]): BoardTab {
  if (kind === "crypto") return "crypto";
  if (kind === "fx") return "fx";
  if (kind === "global") return "global";
  if (kind === "cmdty") return "cmdty";
  return "all";
}

export function pairLabel(
  item: { kind: string; label: string },
  q?: { ccy?: string } | null,
  cryptoUsdt?: boolean,
) {
  if (item.kind === "crypto") {
    if (cryptoUsdt) return `${item.label} / USDT`;
    return `${item.label} / ${q?.ccy ?? "PHP"}`;
  }
  return item.label;
}

export function positionValue(qty?: number, php?: number) {
  if (qty == null || php == null || !Number.isFinite(qty) || !Number.isFinite(php)) return 0;
  return qty * php;
}

export function positionPnl(qty?: number, php?: number, avg?: number) {
  if (qty == null || php == null || avg == null) return undefined;
  if (![qty, php, avg].every(Number.isFinite)) return undefined;
  return qty * (php - avg);
}

export function turnover(q?: {
  price?: number;
  php?: number;
  volume?: number;
  kind?: string;
  ccy?: string;
}) {
  if (!q) return 0;
  const vol = q.volume ?? 0;
  if (q.kind === "stock") return (q.php ?? q.price ?? 0) * vol;
  return vol;
}

export function displayLast(
  q?: { kind: string; price: number; ccy: string; php?: number; usd?: number } | null,
  opts?: { cryptoUsdt?: boolean },
) {
  if (!q) return undefined;
  if (q.kind === "crypto" && opts?.cryptoUsdt && q.usd != null) {
    return { price: q.usd, ccy: "USD" as const, php: q.php };
  }
  return { price: q.price, ccy: q.ccy, php: q.php };
}

export function normalizeTab(raw?: string): BoardTab {
  if (raw === "pse" || raw === "global") return "all";
  if (raw === "starred") return "watcher";
  if (
    raw === "all" ||
    raw === "watcher" ||
    raw === "blue" ||
    raw === "reit" ||
    raw === "div" ||
    raw === "crypto" ||
    raw === "fx" ||
    raw === "cmdty" ||
    raw === "screen"
  ) {
    return raw;
  }
  return "watcher";
}

export function normalizeSort(raw?: string): BoardSort {
  if (raw === "name" || raw === "chg" || raw === "vol" || raw === "last" || raw === "pe" || raw === "cap" || raw === "wt") return raw;
  return "chg";
}

export function pseSleeveTab(tab: BoardTab) {
  return tab === "all" || tab === "blue" || tab === "reit" || tab === "div";
}

/** Weight is the PSEi 30 sort. It applies only when a Philippines book is open. Other All boards stay on % change. */
export function tabSortPatch(
  next: BoardTab,
  current?: { tab?: BoardTab; sort?: BoardSort },
  opts?: { pse?: boolean },
): { tab: BoardTab; sort?: BoardSort; sortDir?: 1 | -1 } {
  const cur = current?.sort ?? "chg";
  const pse = opts?.pse === true;
  if (pse && pseSleeveTab(next) && cur === "chg") return { tab: next, sort: "wt", sortDir: -1 };
  const tapeTab = next === "watcher" || next === "crypto" || next === "fx" || next === "global" || next === "cmdty";
  if (cur === "wt" && (tapeTab || (!pse && pseSleeveTab(next)))) return { tab: next, sort: "chg", sortDir: -1 };
  return { tab: next };
}

function numSort(a: number | undefined, b: number | undefined, dir: 1 | -1) {
  const am = a == null || !Number.isFinite(a);
  const bm = b == null || !Number.isFinite(b);
  if (am && bm) return 0;
  if (am) return 1;
  if (bm) return -1;
  return (a - b) * dir;
}

export function sortRows(
  rows: BoardRow[],
  sort: BoardSort,
  dir: 1 | -1,
  opts?: { cryptoUsdt?: boolean },
): BoardRow[] {
  const lastOf = (r: BoardRow) => {
    if (opts?.cryptoUsdt && r.q?.kind === "crypto" && r.q.usd != null) return r.q.usd;
    return r.q?.price;
  };
  const wtOf = (r: BoardRow) => nameWeight(r.item.symbol) ?? nameWeight(r.item.label);
  return rows.slice().toSorted((a, b) => {
    if (sort === "name") return a.item.label.localeCompare(b.item.label) * dir;
    if (sort === "chg") return numSort(a.q?.change, b.q?.change, dir);
    if (sort === "vol") return (turnover(a.q) - turnover(b.q)) * dir;
    if (sort === "pe") return numSort(a.q?.pe, b.q?.pe, dir);
    if (sort === "cap") return numSort(a.q?.marketCap, b.q?.marketCap, dir);
    if (sort === "wt") return numSort(wtOf(a), wtOf(b), dir);
    return numSort(lastOf(a), lastOf(b), dir);
  });
}

function asStock(ticker: string, name?: string, catalog?: WatchItem): WatchItem {
  return (
    catalog ?? {
      id: `pse-${ticker.toLowerCase()}`,
      symbol: ticker,
      label: ticker,
      name: name ?? PSEI_NAMES[ticker],
      kind: "stock",
    }
  );
}

/** All / Bluechips / REITs / Dividends. Bluechips is the official PSEi 30 — IMI is never included. */
export function stockBoardRows(
  tab: BoardTab,
  quotes: Record<string, TapeQuote>,
  catalog: WatchItem[],
  isWatching: (item: WatchItem) => boolean,
  liveBlue?: Set<string>,
): BoardRow[] {
  if (tab !== "all" && tab !== "blue" && tab !== "reit" && tab !== "div") return [];
  const blue = liveBlue && liveBlue.size >= 20 ? liveBlue : BLUECHIPS;
  const sleeve = tab === "blue" ? blue : tab === "reit" ? REITS : tab === "div" ? DIVIDENDS : null;

  const bySym = new Map<string, WatchItem>();
  const add = (item: WatchItem) => {
    if (item.kind !== "stock") return;
    const sym = item.symbol.toUpperCase();
    if (sleeve && !sleeve.has(sym)) return;
    if (!bySym.has(sym)) bySym.set(sym, { ...item, symbol: sym, label: item.label || sym });
  };

  for (const c of catalog) add(c);
  for (const q of Object.values(quotes)) {
    if (q.kind !== "stock") continue;
    const sym = String(q.id ?? q.label ?? "").toUpperCase();
    if (!sym) continue;
    add(
      asStock(sym, q.name, catalog.find((c) => c.symbol.toUpperCase() === sym && c.kind === "stock")),
    );
  }
  if (sleeve) {
    for (const ticker of sleeve) {
      if (bySym.has(ticker)) continue;
      const hit = catalog.find((c) => c.symbol.toUpperCase() === ticker && c.kind === "stock");
      bySym.set(ticker, asStock(ticker, PSEI_NAMES[ticker], hit));
    }
  }

  return [...bySym.values()].map((item) => ({
    key: item.id,
    item,
    q: quotes[item.symbol],
    watching: isWatching(item),
  }));
}

function asQuoted(q: TapeQuote, kind: WatchItem["kind"], catalog: WatchItem[]): WatchItem {
  const id = String(q.id ?? q.label ?? "");
  const hit =
    catalog.find((c) => c.kind === kind && (c.symbol === id || c.label === q.label || c.id === id)) ??
    catalog.find((c) => c.kind === kind && c.symbol.toUpperCase() === id.toUpperCase());
  return (
    hit ?? {
      id: kind === "stock" ? `pse-${id.toLowerCase()}` : id,
      symbol: id,
      label: q.label || id,
      name: q.name,
      kind,
    }
  );
}

export function kindBoardRows(
  kind: WatchKind,
  quotes: Record<string, TapeQuote>,
  catalog: WatchItem[],
  isWatching: (item: WatchItem) => boolean,
): BoardRow[] {
  const byKey = new Map<string, BoardRow>();
  const put = (item: WatchItem, q?: TapeQuote) => {
    const k = item.symbol.toUpperCase();
    if (byKey.has(k)) return;
    byKey.set(k, {
      key: item.id,
      item,
      q: q ?? quotes[item.symbol] ?? quotes[item.id],
      watching: isWatching(item),
    });
  };
  for (const q of Object.values(quotes)) {
    if (q.kind !== kind) continue;
    put(asQuoted(q, kind, catalog), q);
  }
  for (const c of catalog) {
    if (c.kind !== kind) continue;
    put(c);
  }
  return [...byKey.values()];
}

/** Watcher + PSE + crypto + FX + global + commodities — used when the board search has a query. */
export function universeRows(
  quotes: Record<string, TapeQuote>,
  watch: WatchItem[],
  catalog: WatchItem[],
  isWatching: (item: WatchItem) => boolean,
  liveBlue?: Set<string>,
): BoardRow[] {
  const byKey = new Map<string, BoardRow>();
  const put = (r: BoardRow) => {
    const k = `${r.item.kind}:${r.item.symbol.toUpperCase()}`;
    if (!byKey.has(k)) byKey.set(k, r);
  };
  for (const w of watch) {
    put({ key: w.id, item: w, q: quotes[w.symbol] ?? quotes[w.id], watching: true });
  }
  for (const r of stockBoardRows("all", quotes, catalog, isWatching, liveBlue)) put(r);
  for (const kind of ["crypto", "fx", "global", "cmdty"] as const) {
    for (const r of kindBoardRows(kind, quotes, catalog, isWatching)) put(r);
  }
  return [...byKey.values()];
}
