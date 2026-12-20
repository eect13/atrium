import type { QuoteCcy, WatchItem, WatchKind } from "../core/types";
import { BOOK_CCY } from "../core/types";
import { BINANCE_PAIRS, DEFAULT_GECKO_IDS, BLUECHIPS, fxPairItem, parseFxPair, resolveSearchWatch } from "./market-board";
import { sessionSpark } from "./sparks";
import { fetchYahooLast, fetchYahooScreener, searchYahooTickers, type YahooLast, isYahooIndex, pseTickerFromYahoo } from "./yahoo";
import { WATCH_CATALOG } from "../core/types";
import { SCREEN_FETCH, isYahooScreen } from "./screener";
import { httpJson } from "../core/http";
import { deskMarket, isHomeSymbol } from "./desk-market";
import { sourceGaps } from "../core/source-gaps";
import { phpPerUnit, type BookFx } from "./books";

export type PriceMap = Record<string, { php: number; php_24h_change?: number }>;
export type PriceResult = { failed?: boolean; quotes: PriceMap };

async function remoteJson<T>(url: string, headers?: Record<string, string>): Promise<T> {
  return httpJson<T>(url, headers);
}


export async function fetchPrices({ data }: { data: { ids: string[] } }): Promise<PriceResult> {
  if (!data.ids.length) return { quotes: {} };
  try {
    const quotes = await remoteJson<PriceMap>(
      `https://api.coingecko.com/api/v3/simple/price?ids=${data.ids.join(",")}&vs_currencies=php&include_24hr_change=true`,
      { accept: "application/json" },
    );
    return { quotes };
  } catch {
    return { failed: true, quotes: {} };
  }
}

export type MarketQuote = {
  id: string;
  label: string;
  price: number;
  change?: number;
  kind: WatchKind;
  name?: string;
  volume?: number;
  avgVolume?: number;
  ccy: string;
  php?: number;
  usd?: number;
  spark?: number[];
  pair?: string;
  high?: number;
  low?: number;
  pe?: number;
  marketCap?: number;
  yieldPct?: number;
  forwardPe?: number;
  pb?: number;
  weekHigh?: number;
  weekLow?: number;
  roe?: number;
  weekChange?: number;
  sma50?: number;
  sma200?: number;
  rsi?: number;
  beta?: number;
};

export type MarketSnapshot = {
  failed?: boolean;
  gaps?: string[];
  fx: BookFx;
  movers: { gainers: MarketQuote[]; losers: MarketQuote[]; active: MarketQuote[] };
  quotes: Record<string, MarketQuote>;
  screen?: MarketQuote[];
  home?: MarketQuote[];
  asOf?: string;
  vs: QuoteCcy;
};

type GeckoRow = {
  id: string;
  symbol: string;
  name: string;
  current_price: number;
  price_change_percentage_24h: number | null;
  total_volume?: number;
  marketCap?: number;
  high?: number;
  low?: number;
  spark?: number[];
};

const VS_CODES = BOOK_CCY.map((c) => c.toLowerCase()) as Lowercase<QuoteCcy>[];
type Vs = Lowercase<QuoteCcy>;

export const VS_PARAM = Object.fromEntries(VS_CODES.map((v) => [v.toUpperCase(), v])) as Record<QuoteCcy, Vs>;

function asCcy(vs: Vs): QuoteCcy {
  return vs.toUpperCase() as QuoteCcy;
}

function buildFxQuote(id: string, base: string, quote: string, fx: MarketSnapshot["fx"], name?: string): MarketQuote | null {
  const b = base.toUpperCase();
  const q = quote.toUpperCase();
  const basePhp = phpPerUnit(b, fx);
  const quotePhp = phpPerUnit(q, fx);
  if (!basePhp || !quotePhp || !(basePhp > 0) || !(quotePhp > 0)) return null;
  const price = basePhp / quotePhp;
  if (!Number.isFinite(price) || price <= 0) return null;
  const prevBase = b === "PHP" ? 1 : fx.prevPer?.[b];
  const prevQuote = q === "PHP" ? 1 : fx.prevPer?.[q];
  let change: number | undefined;
  if (prevBase && prevQuote && prevBase > 0 && prevQuote > 0) {
    const prevRate = prevBase / prevQuote;
    if (prevRate > 0 && Number.isFinite(prevRate)) {
      change = ((price - prevRate) / prevRate) * 100;
    }
  }
  let spark: number[] | undefined;
  const bHist = b === "PHP" ? null : fx.history?.[b];
  const qHist = q === "PHP" ? null : fx.history?.[q];
  if (bHist && qHist) {
    const len = Math.min(bHist.length, qHist.length);
    if (len >= 3) {
      const series = Array.from({ length: len }, (_, i) => {
        const bv = bHist[bHist.length - len + i]!;
        const qv = qHist[qHist.length - len + i]!;
        return bv > 0 && qv > 0 ? bv / qv : 0;
      }).filter((n) => n > 0 && Number.isFinite(n));
      if (series.length >= 3) spark = series;
    }
  } else if (bHist && bHist.length >= 3 && q === "PHP") {
    spark = bHist.filter((n) => n > 0 && Number.isFinite(n));
  } else if (qHist && qHist.length >= 3 && b === "PHP") {
    spark = qHist.filter((n) => n > 0 && Number.isFinite(n)).map((n) => 1 / n);
  }
  if (spark && spark.length >= 2) {
    spark = [...spark.slice(0, -1), price];
  } else {
    spark = sparkFromChange(price, change, id);
  }
  const high = spark && spark.length >= 2 ? Math.max(...spark) : undefined;
  const low = spark && spark.length >= 2 ? Math.min(...spark) : undefined;
  const pair = `${b}/${q}`;
  return {
    id,
    label: pair,
    name: name ?? pair,
    price,
    change: change != null && Number.isFinite(change) ? change : undefined,
    kind: "fx",
    ccy: q,
    php: basePhp,
    usd: fx.usdphp ? basePhp / fx.usdphp : undefined,
    pair,
    high,
    low,
    spark,
  };
}

function phpPer(vs: Vs, fx: MarketSnapshot["fx"]) {
  if (vs === "php") return 1;
  const extra = fx.per?.[vs.toUpperCase()];
  if (extra) return extra;
  if (vs === "usd") return fx.usdphp;
  if (vs === "eur") return fx.eurphp;
  if (vs === "jpy") return fx.jpyphp;
  if (vs === "gbp") return fx.gbpphp;
  return 0;
}

function fromPhp(php: number, vs: Vs, fx: MarketSnapshot["fx"] | null): { price: number; ccy: QuoteCcy } {
  if (!fx || vs === "php") return { price: php, ccy: "PHP" };
  const per = phpPer(vs, fx);
  if (!per) return { price: php, ccy: "PHP" };
  return { price: php / per, ccy: asCcy(vs) };
}

function fxFromRates(rates: Record<string, number> | undefined): MarketSnapshot["fx"] | null {
  const php = rates?.PHP;
  const eur = rates?.EUR;
  const jpy = rates?.JPY;
  const gbp = rates?.GBP;
  if (!php) return null;
  const per: Record<string, number> = { USD: php, PHP: 1 };
  for (const [code, rate] of Object.entries(rates ?? {})) {
    const n = Number(rate);
    if (!code || !(n > 0)) continue;
    per[code.toUpperCase()] = php / n;
  }
  per.USD = php;
  per.PHP = 1;
  return {
    usdphp: php,
    eurphp: per.EUR ?? (eur ? php / eur : php),
    jpyphp: per.JPY ?? (jpy ? php / jpy : 0),
    gbpphp: per.GBP ?? (gbp ? php / gbp : 0),
    per,
  };
}

let fxHistoryCache: {
  exp: number;
  prevPer: Record<string, number>;
  history: Record<string, number[]>;
  latestRates?: Record<string, number>;
} | null = null;

async function loadFxHistory(): Promise<typeof fxHistoryCache> {
  if (fxHistoryCache && fxHistoryCache.exp > Date.now()) return fxHistoryCache;
  try {
    const end = new Date();
    const start = new Date(end.getTime() - 14 * 86_400_000);
    const a = start.toISOString().slice(0, 10);
    const b = end.toISOString().slice(0, 10);
    const json = await remoteJson<{ rates?: Record<string, Record<string, number>> }>(
      `https://api.frankfurter.dev/v1/${a}..${b}?base=USD`,
    );
    const rawDays = json.rates ?? {};
    const dates = Object.keys(rawDays).toSorted();
    if (!dates.length) return fxHistoryCache;
    const perByDay: Array<Record<string, number>> = [];
    for (const d of dates) {
      const dayRates = rawDays[d];
      const php = Number(dayRates?.PHP);
      if (!Number.isFinite(php) || php <= 0) continue;
      const per: Record<string, number> = { USD: php, PHP: 1 };
      for (const [code, rate] of Object.entries(dayRates ?? {})) {
        const n = Number(rate);
        if (!code || !(n > 0) || !Number.isFinite(n)) continue;
        per[code.toUpperCase()] = php / n;
      }
      perByDay.push(per);
    }
    if (!perByDay.length) return fxHistoryCache;
    const latest = perByDay[perByDay.length - 1]!;
    let prevPer: Record<string, number> = {};
    if (perByDay.length >= 2) {
      prevPer = perByDay[perByDay.length - 2]!;
      // If the last two entries are identical across majors, step back one more business day.
      if (
        perByDay.length >= 3 &&
        prevPer.USD === latest.USD &&
        prevPer.EUR === latest.EUR
      ) {
        prevPer = perByDay[perByDay.length - 3]!;
      }
    }
    const history: Record<string, number[]> = {};
    for (const code of Object.keys(latest)) {
      const series = perByDay.map((p) => p[code] ?? 0).filter((n) => n > 0 && Number.isFinite(n));
      if (series.length >= 3) history[code] = series;
    }
    const lastDate = dates[dates.length - 1]!;
    fxHistoryCache = {
      exp: Date.now() + 10 * 60_000,
      prevPer,
      history,
      latestRates: rawDays[lastDate],
    };
    return fxHistoryCache;
  } catch {
    return fxHistoryCache;
  }
}

async function loadFx(): Promise<MarketSnapshot["fx"] | null> {
  const [erRes, hist] = await Promise.all([
    remoteJson<{ rates?: Record<string, number> }>("https://open.er-api.com/v6/latest/USD")
      .then((json) => fxFromRates(json.rates))
      .catch(() => null),
    loadFxHistory(),
  ]);
  let base = erRes;
  if (!base && hist?.latestRates) {
    base = fxFromRates(hist.latestRates);
  }
  if (!base) {
    try {
      const json = await remoteJson<{ rates?: Record<string, number> }>(
        "https://api.frankfurter.dev/v1/latest?base=USD",
      );
      base = fxFromRates(json.rates);
    } catch {
      return null;
    }
  }
  if (!base) return null;
  if (hist) {
    return {
      ...base,
      prevPer: Object.keys(hist.prevPer).length ? hist.prevPer : undefined,
      history: Object.keys(hist.history).length ? hist.history : undefined,
    };
  }
  return base;
}

const GECKO_TICKER: Record<string, string> = Object.fromEntries(
  Object.values(BINANCE_PAIRS).map((p) => [p.gecko, p.ticker]),
);

function downsampleSpark(values: number[], n = 24) {
  if (values.length <= n) return values;
  const step = (values.length - 1) / (n - 1);
  return Array.from({ length: n }, (_, i) => values[Math.round(i * step)] ?? 0);
}

async function geckoSimple(ids: string[], vs: Vs): Promise<GeckoRow[]> {
  if (!ids.length) return [];
  try {
    const map = await remoteJson<Record<string, Record<string, number>>>(
      `https://api.coingecko.com/api/v3/simple/price?ids=${[...new Set(ids)].join(",")}&vs_currencies=${vs}&include_24hr_change=true`,
      { accept: "application/json" },
    );
    const changeKey = `${vs}_24h_change`;
    return Object.entries(map).flatMap(([id, q]) =>
      q && q[vs] != null
        ? [
            {
              id,
              symbol: GECKO_TICKER[id] ?? id.slice(0, 4),
              name: id,
              current_price: q[vs],
              price_change_percentage_24h: q[changeKey] ?? 0,
            },
          ]
        : [],
    );
  } catch {
    return [];
  }
}

async function geckoMarkets(ids: string[], vs: Vs): Promise<GeckoRow[]> {
  if (!ids.length) return [];
  try {
    const rows = await remoteJson<Array<{
      id: string;
      symbol: string;
      name: string;
      current_price: number;
      price_change_percentage_24h: number | null;
      total_volume?: number;
      market_cap?: number;
      high_24h?: number;
      low_24h?: number;
      sparkline_in_7d?: { price?: number[] };
    }>>(
      `https://api.coingecko.com/api/v3/coins/markets?vs_currency=${vs}&ids=${[...new Set(ids)].join(",")}&sparkline=true&price_change_percentage=24h`,
      { accept: "application/json" },
    );
    if (!Array.isArray(rows) || !rows.length) return [];
    return rows.map((row) => ({
      id: row.id,
      symbol: GECKO_TICKER[row.id] ?? row.symbol,
      name: row.name,
      current_price: row.current_price,
      price_change_percentage_24h: row.price_change_percentage_24h,
      total_volume: row.total_volume,
      marketCap: row.market_cap,
      high: row.high_24h,
      low: row.low_24h,
      spark: row.sparkline_in_7d?.price?.length ? downsampleSpark(row.sparkline_in_7d.price) : undefined,
    }));
  } catch {
    return [];
  }
}

let geckoCache: { key: string; exp: number; rows: GeckoRow[] } | null = null;
let binanceCache: { exp: number; rows: MarketQuote[] } | null = null;

async function loadGecko(ids: string[], vs: Vs): Promise<GeckoRow[]> {
  const key = `${vs}|${ids.toSorted().join(",")}`;
  if (geckoCache && geckoCache.key === key && geckoCache.exp > Date.now()) return geckoCache.rows;
  const market = await geckoMarkets(ids, vs);
  const rows = market.length ? market : await geckoSimple(ids, vs);
  geckoCache = { key, rows, exp: Date.now() + 45_000 };
  return rows;
}

type BinanceTicker = {
  symbol: string;
  lastPrice: string;
  priceChangePercent: string;
  quoteVolume: string;
  highPrice: string;
  lowPrice: string;
};

async function loadBinance(): Promise<MarketQuote[]> {
  if (binanceCache && binanceCache.exp > Date.now()) return binanceCache.rows;
  const symbols = Object.keys(BINANCE_PAIRS);
  const qs = `symbols=${encodeURIComponent(JSON.stringify(symbols))}`;
  const urls = [
    `https://api.binance.com/api/v3/ticker/24hr?${qs}`,
    `https://data-api.binance.vision/api/v3/ticker/24hr?${qs}`,
  ];
  for (const url of urls) {
    try {
      const rows = await remoteJson<BinanceTicker[]>(url, { accept: "application/json" });
      if (!Array.isArray(rows) || !rows.length) continue;
      const quotes = rows.flatMap((row) => {
        const meta = BINANCE_PAIRS[row.symbol];
        if (!meta) return [];
        const usd = Number(row.lastPrice);
        if (!Number.isFinite(usd) || usd <= 0) return [];
        const change = Number(row.priceChangePercent);
        const high = Number(row.highPrice);
        const low = Number(row.lowPrice);
        const q: MarketQuote = {
          id: meta.gecko,
          label: meta.ticker,
          name: meta.name,
          price: usd,
          change: Number.isFinite(change) ? change : undefined,
          kind: "crypto",
          ccy: "USD",
          usd,
          volume: Number(row.quoteVolume) || 0,
          high: Number.isFinite(high) ? high : undefined,
          low: Number.isFinite(low) ? low : undefined,
          pair: `${meta.ticker}/USDT`,
          spark: sparkFromChange(usd, Number.isFinite(change) ? change : undefined, meta.gecko),
        };
        return [q];
      });
      if (quotes.length) {
        binanceCache = { rows: quotes, exp: Date.now() + 20_000 };
        return quotes;
      }
    } catch {
      continue;
    }
  }
  return binanceCache?.rows ?? [];
}

type PseRow = {
  name?: string;
  symbol?: string;
  volume?: number;
  percentChange?: number | null;
  price?: { amount?: number } | number;
};

const PSE_URLS = [
  "https://phisix-api2.appspot.com/stocks.json",
  "https://phisix-api3.appspot.com/stocks.json",
];

const PSE_FRESH_MS = 5 * 60_000;
const PSE_STALE_MS = 12 * 60 * 60_000;

type PseTape = { rows: MarketQuote[]; asOf?: string; etag?: string; exp: number; staleExp: number };

const g = globalThis as typeof globalThis & {
  __atriumPse?: PseTape;
  __atriumPseInflight?: Promise<{ rows: MarketQuote[]; asOf?: string }>;
  __atriumMarkets?: { key: string; exp: number; staleExp: number; data: MarketSnapshot };
};

function sparkFromChange(price: number, change?: number, seed = "tape"): number[] | undefined {
  const pts = sessionSpark(price, change, seed, 36);
  return pts.length >= 2 ? pts : undefined;
}

function yahooKind(symbol: string): WatchKind {
  if (/-USD[T]?$/i.test(symbol)) return "crypto";
  if (/=X$/i.test(symbol)) return "fx";
  const hit = WATCH_CATALOG.find((w) => w.symbol === symbol && (w.kind === "global" || w.kind === "cmdty"));
  if (hit?.kind === "cmdty") return "cmdty";
  return "global";
}

function asYahooQuote(row: YahooLast, fx: MarketSnapshot["fx"] | null): MarketQuote {
  const catalog = WATCH_CATALOG.find((w) => w.symbol === row.symbol && (w.kind === "global" || w.kind === "cmdty"));
  const kind = yahooKind(row.symbol);
  const ccy = row.currency || "USD";
  const index = isYahooIndex(row.symbol);
  let usd: number | undefined;
  let php: number | undefined;
  if (ccy === "USD") {
    usd = row.price;
    php = fx?.usdphp ? row.price * fx.usdphp : undefined;
  } else if (ccy === "PHP") {
    php = row.price;
    usd = fx?.usdphp ? row.price / fx.usdphp : undefined;
  } else if (ccy === "EUR" && fx?.eurphp) {
    php = row.price * fx.eurphp;
    usd = fx.usdphp ? php / fx.usdphp : undefined;
  } else if (ccy === "GBP" && fx?.gbpphp) {
    php = row.price * fx.gbpphp;
    usd = fx.usdphp ? php / fx.usdphp : undefined;
  } else if (ccy === "JPY" && fx?.jpyphp) {
    php = row.price * fx.jpyphp;
    usd = fx.usdphp ? php / fx.usdphp : undefined;
  } else if (fx?.per?.[ccy]) {
    php = row.price * fx.per[ccy];
    usd = fx.usdphp ? php / fx.usdphp : undefined;
  }
  if (index) {
    php = undefined;
    usd = ccy === "USD" ? row.price : usd;
  }
  const cryptoTicker = kind === "crypto" ? row.symbol.replace(/-USD[T]?$/i, "").toUpperCase() : undefined;
  return {
    id: row.symbol,
    label: cryptoTicker ?? catalog?.label ?? row.symbol,
    name: catalog?.name ?? row.name,
    price: row.price,
    change: row.change,
    kind,
    ccy,
    php,
    usd,
    pair: cryptoTicker ? `${cryptoTicker}/USD` : undefined,
    volume: row.volume,
    avgVolume: row.avgVolume,
    high: row.high,
    low: row.low,
    pe: row.pe,
    marketCap: row.marketCap,
    yieldPct: row.yieldPct,
    forwardPe: row.forwardPe,
    pb: row.pb,
    weekHigh: row.weekHigh,
    weekLow: row.weekLow,
    spark: row.spark?.length ? row.spark : sparkFromChange(row.price, row.change, row.symbol),
  };
}

function parsePse(json: { stocks?: PseRow[]; stock?: PseRow[]; as_of?: string }): {
  rows: MarketQuote[];
  asOf?: string;
} {
  const list = json.stocks ?? json.stock ?? [];
  const rows = list.flatMap((row) => {
    const symbol = String(row.symbol ?? "").toUpperCase();
    const amount = typeof row.price === "number" ? row.price : row.price?.amount;
    if (!symbol || amount == null || !Number.isFinite(Number(amount))) return [];
    const change = row.percentChange;
    const q: MarketQuote = {
      id: symbol,
      label: symbol,
      name: row.name,
      price: Number(amount),
      change: change == null ? undefined : Number(change),
      volume: Number(row.volume) || 0,
      kind: "stock",
      ccy: "PHP",
      php: Number(amount),
      spark: sparkFromChange(Number(amount), change == null ? undefined : Number(change), symbol),
    };
    return [q];
  });
  return { rows, asOf: json.as_of };
}

async function fetchPse(url: string): Promise<{ rows: MarketQuote[]; asOf?: string; etag?: string }> {
  const headers: Record<string, string> = { accept: "application/json" };
  const prev = g.__atriumPse;
  if (prev?.etag) headers["if-none-match"] = prev.etag;
  try {
    const parsed = parsePse(await remoteJson<{ stocks?: PseRow[]; stock?: PseRow[]; as_of?: string }>(url, headers));
    if (!parsed.rows.length) throw new Error("empty");
    return parsed;
  } catch (err) {
    if (prev?.rows.length && String(err).includes("304")) {
      return { rows: prev.rows, asOf: prev.asOf, etag: prev.etag };
    }
    throw err;
  }
}

function stampPse(hit: { rows: MarketQuote[]; asOf?: string; etag?: string }): PseTape {
  const now = Date.now();
  return { ...hit, exp: now + PSE_FRESH_MS, staleExp: now + PSE_STALE_MS };
}

function refreshPse(): Promise<{ rows: MarketQuote[]; asOf?: string }> {
  if (g.__atriumPseInflight) return g.__atriumPseInflight;
  g.__atriumPseInflight = Promise.any(PSE_URLS.map((url) => fetchPse(url)))
    .then((hit) => {
      g.__atriumPse = stampPse(hit);
      return { rows: hit.rows, asOf: hit.asOf };
    })
    .finally(() => {
      g.__atriumPseInflight = undefined;
    });
  return g.__atriumPseInflight;
}

/** Last-session PSE tape. Fresh for 5 min, served stale for 12h while a refresh runs. */
export async function getPseTape(): Promise<{ rows: MarketQuote[]; asOf?: string }> {
  const now = Date.now();
  const hit = g.__atriumPse;
  if (hit && hit.exp > now && hit.rows.length) return hit;
  if (hit && hit.staleExp > now && hit.rows.length) {
    void refreshPse().catch(() => undefined);
    return hit;
  }
  try {
    return await refreshPse();
  } catch {
    if (hit?.rows.length) return hit;
    return { rows: [] };
  }
}

function overlayFund(target: MarketQuote, src: Partial<MarketQuote> | YahooLast): MarketQuote {
  return {
    ...target,
    pe: target.pe ?? src.pe,
    marketCap: target.marketCap ?? src.marketCap,
    yieldPct: target.yieldPct ?? src.yieldPct,
    forwardPe: target.forwardPe ?? src.forwardPe,
    pb: target.pb ?? src.pb,
    weekHigh: target.weekHigh ?? src.weekHigh,
    weekLow: target.weekLow ?? src.weekLow,
    avgVolume: target.avgVolume ?? src.avgVolume,
  };
}

function assemble(
  vs: Vs,
  fx: MarketSnapshot["fx"] | null,
  gecko: GeckoRow[],
  pse: { rows: MarketQuote[]; asOf?: string },
  binance: MarketQuote[],
  yahoo: MarketQuote[],
  screen: MarketQuote[] = [],
  home: MarketQuote[] = [],
  fxPairs: string[] = [],
  wantCrypto = true,
): MarketSnapshot {
  const quotes: Record<string, MarketQuote> = {};
  if (fx) {
    for (const item of WATCH_CATALOG) {
      if (item.kind !== "fx") continue;
      const parsed = parseFxPair(item.symbol);
      if (!parsed) continue;
      const q = buildFxQuote(parsed.id, parsed.base, parsed.quote, fx, item.name);
      if (q) quotes[q.id] = q;
    }
    for (const raw of fxPairs) {
      const parsed = parseFxPair(raw);
      if (!parsed || quotes[parsed.id]) continue;
      const meta = fxPairItem(parsed.base, parsed.quote);
      const q = buildFxQuote(parsed.id, parsed.base, parsed.quote, fx, meta.name);
      if (q) quotes[q.id] = q;
    }
  }
  const ccy = asCcy(vs);
  for (const row of gecko) {
    const php = row.current_price;
    const converted = fromPhp(php, vs, fx);
    const usd = fx?.usdphp ? php / fx.usdphp : vs === "usd" ? converted.price : undefined;
    quotes[row.id] = {
      id: row.id,
      label: row.symbol.toUpperCase(),
      name: row.name,
      price: converted.price,
      change: row.price_change_percentage_24h ?? 0,
      kind: "crypto",
      ccy: converted.ccy,
      php,
      usd,
      volume: row.total_volume,
      marketCap: row.marketCap,
      high: row.high,
      low: row.low,
      spark: row.spark?.length ? row.spark : sparkFromChange(row.current_price, row.price_change_percentage_24h ?? undefined, row.id),
      pair: `${row.symbol.toUpperCase()}/USDT`,
    };
  }
  for (const b of binance) {
    const prev = quotes[b.id];
    const usd = b.usd ?? b.price;
    const php = fx?.usdphp ? usd * fx.usdphp : prev?.php;
    const converted = php != null ? fromPhp(php, vs, fx) : { price: usd, ccy: "USD" as QuoteCcy };
    quotes[b.id] = {
      ...prev,
      ...b,
      name: prev?.name ?? b.name,
      php,
      usd,
      price: converted.price,
      ccy: converted.ccy,
      marketCap: prev?.marketCap ?? b.marketCap,
      spark: prev?.spark && prev.spark.length > 2 ? prev.spark : b.spark,
    };
  }
  if (wantCrypto && !quotes.tether && fx?.usdphp) {
    const php = fx.usdphp;
    const converted = fromPhp(php, vs, fx);
    quotes.tether = {
      id: "tether",
      label: "USDT",
      name: "Tether",
      price: converted.price,
      change: 0,
      kind: "crypto",
      ccy: converted.ccy,
      php,
      usd: 1,
      high: 1.001,
      low: 0.999,
      pair: "USDT/USD",
      spark: sparkFromChange(1, 0, "tether"),
    };
  }
  const coins = Object.values(quotes).filter((q) => q.kind === "crypto");
  const stocks = pse.rows.map((row) => {
    const converted = fromPhp(row.price, vs, fx);
    const q: MarketQuote = {
      ...row,
      price: converted.price,
      ccy: converted.ccy,
      php: row.php ?? row.price,
    };
    quotes[row.id] = q;
    return q;
  });
  for (const y of yahoo) {
    const pseSym = pseTickerFromYahoo(y.id);
    if (pseSym && quotes[pseSym]?.kind === "stock") {
      quotes[pseSym] = overlayFund(quotes[pseSym]!, y);
      continue;
    }
    const bare = y.id.toUpperCase();
    if (!y.id.includes(".") && !isYahooIndex(y.id) && BLUECHIPS.has(bare) && quotes[bare]?.kind === "stock") {
      continue;
    }
    if (quotes[y.id]?.kind === "stock") {
      quotes[y.id] = overlayFund(quotes[y.id]!, y);
      continue;
    }
    quotes[y.id] = y;
    const hit = WATCH_CATALOG.find((w) => w.symbol === y.id && (w.kind === "global" || w.kind === "cmdty"));
    if (hit && hit.id !== y.id) quotes[hit.id] = y;
  }
  for (const s of screen) {
    if (quotes[s.id]?.kind === "stock") {
      quotes[s.id] = overlayFund(quotes[s.id]!, s);
      continue;
    }
    const existing = quotes[s.id];
    quotes[s.id] = existing && existing.kind === s.kind ? overlayFund(existing, s) : s;
  }
  for (const h of home) {
    if (quotes[h.id]?.kind === "stock") {
      quotes[h.id] = overlayFund(quotes[h.id]!, h);
      continue;
    }
    const existing = quotes[h.id];
    quotes[h.id] = existing && existing.kind === h.kind ? overlayFund(existing, h) : h;
  }
  const board = (home.length ? home : stocks).filter((q) => q.kind !== "crypto" && q.kind !== "fx");
  const withChg = board.filter((r) => r.change != null && r.change !== 0);
  const ranked = (withChg.length ? withChg : coins).toSorted((a, b) => (b.change ?? 0) - (a.change ?? 0));
  const active = board
    .toSorted((a, b) => (b.price ?? 0) * (b.volume ?? 0) - (a.price ?? 0) * (a.volume ?? 0))
    .slice(0, 8);
  const failed = !fx && !coins.length && !stocks.length && !yahoo.length && !screen.length && !home.length;
  return {
    failed: failed || undefined,
    fx: fx ?? { usdphp: 0, eurphp: 0, jpyphp: 0, gbpphp: 0 },
    movers: {
      gainers: ranked.filter((c) => (c.change ?? 0) > 0).slice(0, 5),
      losers: ranked.filter((c) => (c.change ?? 0) < 0).toReversed().slice(0, 5),
      active,
    },
    quotes,
    screen,
    home: home.length ? home : undefined,
    asOf: pse.asOf,
    vs: ccy,
  };
}

export async function fetchMarkets({
  data,
}: {
  data: {
    ids?: string[];
    vs?: Vs;
    yahoo?: string[];
    fxPairs?: string[];
    wantPse?: boolean;
    wantCrypto?: boolean;
    wantHome?: boolean;
    screener?: string;
    yahooRegion?: string;
    desk?: string;
    desks?: string[];
  };
}): Promise<MarketSnapshot> {
    const vs = data.vs ?? "php";
    const wantPse = data.wantPse !== false;
    const wantCrypto = data.wantCrypto !== false;
    const wantHome = data.wantHome === true;
    const yahooSyms = [...new Set((data.yahoo ?? []).filter(Boolean))];
    const fxPairs = [...new Set((data.fxPairs ?? []).map((p) => p.trim().toUpperCase()).filter(Boolean))];
    const screener = isYahooScreen(data.screener?.trim() || "") ? data.screener!.trim() : "";
    const yahooRegion = data.yahooRegion?.trim() || "US";
    const deskId = data.desk?.trim() || yahooRegion;
    const deskIds = [...new Set((data.desks?.length ? data.desks : [deskId]).map((id) => id.trim()).filter(Boolean))].slice(0, 8);
    const homeRegions = [...new Set(deskIds.map((id) => deskMarket(id).yahooRegion || "US"))];
    const extraGecko = (data.ids ?? []).filter(
      (id) => !id.includes("PHP") && id !== "USDPHP" && !/-USD[T]?$/i.test(id) && !/^[A-Z^=]{1,12}$/.test(id) && !id.includes("="),
    );
    const geckoIds = [...new Set(extraGecko)];
    const key = `${vs}|g:${geckoIds.toSorted().join(",")}|y:${yahooSyms.toSorted().join(",")}|f:${fxPairs.toSorted().join(",")}|p:${wantPse ? 1 : 0}|c:${wantCrypto ? 1 : 0}|h:${wantHome ? 1 : 0}|s:${screener}|r:${yahooRegion}|d:${deskIds.toSorted().join(",")}`;
    const snap = g.__atriumMarkets;
    if (snap && snap.key === key && snap.exp > Date.now()) return snap.data;
    const needHome = wantHome && screener !== "most_actives";
    const [fx, binance, pse, yahooRaw, screenRaw, activeRaw, homeRaw] = await Promise.all([
      loadFx(),
      wantCrypto ? loadBinance() : Promise.resolve([] as MarketQuote[]),
      wantPse ? getPseTape() : Promise.resolve({ rows: [] as MarketQuote[] }),
      yahooSyms.length ? fetchYahooLast(yahooSyms) : Promise.resolve([]),
      screener ? fetchYahooScreener(screener, yahooRegion, SCREEN_FETCH) : Promise.resolve([]),
      yahooSyms.length && homeRegions.includes("US") && screener !== "most_actives"
        ? fetchYahooScreener("most_actives", "US", SCREEN_FETCH)
        : Promise.resolve([]),
      needHome
        ? Promise.all(
            homeRegions.map((region) =>
              fetchYahooScreener("most_actives", region, SCREEN_FETCH, { fallback: region === "US" }).catch(() => []),
            ),
          ).then((lists) => lists.flat())
        : Promise.resolve([]),
    ]);
    let gecko: GeckoRow[] = [];
    if (geckoIds.length) gecko = await loadGecko(geckoIds, "php");
    else if (wantCrypto && !binance.length) gecko = await loadGecko(DEFAULT_GECKO_IDS, "php");
    const fundBySym = new Map<string, YahooLast>();
    for (const row of [...activeRaw, ...screenRaw, ...homeRaw]) fundBySym.set(row.symbol, row);
    const yahoo = yahooRaw.map((row) => {
      const q = asYahooQuote(row, fx);
      const fund = fundBySym.get(row.symbol);
      return fund ? overlayFund(q, asYahooQuote(fund, fx)) : q;
    });
    const screen = screenRaw.map((row) => asYahooQuote(row, fx));
    const home = (wantHome && screener === "most_actives" ? screenRaw : homeRaw)
      .map((row) => asYahooQuote(row, fx))
      .filter((q) => deskIds.some((id) => isHomeSymbol(q.id, id)));
    const gaps = sourceGaps({
      fx: !fx,
      pse: wantPse && pse.rows.length === 0,
      yahoo: yahooSyms.length > 0 && yahooRaw.length === 0,
      crypto: wantCrypto && binance.length === 0 && gecko.length === 0,
      screen: Boolean(screener) && screenRaw.length === 0,
    });
    const snapshot = assemble(vs, fx, gecko, pse, binance, yahoo, screen, home, fxPairs, wantCrypto);
    if (gaps.length) snapshot.gaps = gaps;
    if (!snapshot.failed && !gaps.length) {
      g.__atriumMarkets = {
        key,
        data: snapshot,
        exp: Date.now() + 20_000,
        staleExp: Date.now() + 10 * 60_000,
      };
      return snapshot;
    }
    if (snapshot.failed && snap && snap.key === key && snap.staleExp > Date.now()) return snap.data;
    return snapshot;
}

export function asWatchFromSearch(hit: { symbol: string; name: string; type: string; exch: string }): WatchItem {
  return resolveSearchWatch(hit, WATCH_CATALOG);
}

export async function searchTickers({ data }: { data: { q: string } }): Promise<WatchItem[]> {
  const hits = await searchYahooTickers(data.q.trim());
  return hits.map(asWatchFromSearch);
}
