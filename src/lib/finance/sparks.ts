import { BINANCE_PAIRS, downsample } from "./market-board.ts";
import { isoDate } from "../core/format.ts";
import { fetchYahooSpark } from "./yahoo.ts";
import { httpJson, isTauri } from "../core/http.ts";
import { writeLocal } from "../state/quota.ts";

export const SPARK_RANGES = [
  { id: "1d", label: "1D", days: 1 },
  { id: "1w", label: "1W", days: 7 },
  { id: "1m", label: "1M", days: 30 },
  { id: "3m", label: "3M", days: 90 },
  { id: "6m", label: "6M", days: 180 },
  { id: "1y", label: "1Y", days: 365 },
] as const;

export type SparkRange = (typeof SPARK_RANGES)[number]["id"];

export function normalizeSparkRange(raw: string | undefined): SparkRange {
  if (SPARK_RANGES.some((r) => r.id === raw)) return raw as SparkRange;
  return "3m";
}

const TAPE_KEY = "atrium.tape.v1";

type TapePt = { d: string; p: number };
type TapeMap = Record<string, TapePt[]>;

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth session path from previous close → last. Stable for a ticker+day so it does not flicker. */
export function sessionSpark(last: number, change?: number, seed = "tape", n = 36): number[] {
  if (!Number.isFinite(last) || last <= 0) return [];
  const ch = Number.isFinite(change) ? (change as number) : 0;
  const prev = last / (1 + ch / 100);
  if (!Number.isFinite(prev) || prev <= 0) return [last];
  const rand = rng(hash(`${seed}:${last.toFixed(4)}:${ch.toFixed(3)}`));
  const band = Math.max(Math.abs(last - prev) * 0.55, last * 0.004);
  const out: number[] = [];
  const steps = Math.max(8, n);
  for (let i = 0; i < steps; i += 1) {
    const t = i / (steps - 1);
    const bridge = prev + (last - prev) * t;
    const wobble = (rand() - 0.5) * 2 * band * Math.sin(Math.PI * t);
    const bump = Math.sin(t * Math.PI * 2.2) * band * 0.35 * (rand() * 0.6 + 0.4);
    out.push(Math.max(last * 0.5, bridge + wobble + bump));
  }
  out[0] = prev;
  out[steps - 1] = last;
  return out;
}

export function sparkDomain(values: number[]) {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const last = values[values.length - 1] ?? 0;
  const raw = max - min;
  const floor = Math.max(Math.abs(last) * 0.025, raw * 1.18, 1e-9);
  const mid = raw > 0 ? (max + min) / 2 : last;
  return { lo: mid - floor / 2, span: floor };
}

export function pointsToPath(values: number[], w: number, h: number, pad = 1): { line: string; area: string; lo: number; span: number } {
  if (values.length < 2) return { line: "", area: "", lo: 0, span: 1 };
  const { lo, span } = sparkDomain(values);
  const pts = values.map((v, i) => ({
    x: (i / (values.length - 1)) * w,
    y: h - ((v - lo) / span) * (h - pad * 2) - pad,
  }));
  const fmt = (n: number) => n.toFixed(2);
  let line = `M${fmt(pts[0]!.x)} ${fmt(pts[0]!.y)}`;
  if (pts.length === 2) {
    line += ` L${fmt(pts[1]!.x)} ${fmt(pts[1]!.y)}`;
  } else {
    for (let i = 0; i < pts.length - 1; i += 1) {
      const p0 = pts[i - 1] ?? pts[i]!;
      const p1 = pts[i]!;
      const p2 = pts[i + 1]!;
      const p3 = pts[i + 2] ?? p2;
      const c1x = p1.x + (p2.x - p0.x) / 6;
      const c1y = p1.y + (p2.y - p0.y) / 6;
      const c2x = p2.x - (p3.x - p1.x) / 6;
      const c2y = p2.y - (p3.y - p1.y) / 6;
      line += ` C${fmt(c1x)} ${fmt(c1y)} ${fmt(c2x)} ${fmt(c2y)} ${fmt(p2.x)} ${fmt(p2.y)}`;
    }
  }
  const area = `${line} L${fmt(w)} ${fmt(h)} L0 ${fmt(h)} Z`;
  return { line, area, lo, span };
}

export function readTape(): TapeMap {
  if (typeof localStorage === "undefined") return {};
  try {
    const raw = JSON.parse(localStorage.getItem(TAPE_KEY) ?? "{}") as TapeMap;
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}

export function rememberTape(quotes: Record<string, { id?: string; price: number; php?: number; kind: string }>) {
  if (typeof localStorage === "undefined") return;
  const day = isoDate();
  const prev = readTape();
  for (const q of Object.values(quotes)) {
    if (q.kind !== "stock" && q.kind !== "fx" && q.kind !== "global" && q.kind !== "cmdty") continue;
    const id = q.id;
    // Always record native currency (PHP for PSE stocks) so switching quoteCcy never corrupts spark history.
    const val = q.kind === "stock" && typeof q.php === "number" && Number.isFinite(q.php) && q.php > 0 ? q.php : q.price;
    if (!id || !Number.isFinite(val) || val <= 0) continue;
    const row = [...(prev[id] ?? [])];
    const last = row[row.length - 1];
    if (last?.d === day) last.p = val;
    else row.push({ d: day, p: val });
    prev[id] = row.slice(-180);
  }
  // Cap total tracked symbols to prevent localStorage bloat.
  const keys = Object.keys(prev);
  if (keys.length > 120) {
    keys
      .sort((a, b) => (prev[a]?.at(-1)?.d ?? "").localeCompare(prev[b]?.at(-1)?.d ?? ""))
      .slice(0, keys.length - 120)
      .forEach((k) => delete prev[k]);
  }
  writeLocal(TAPE_KEY, JSON.stringify(prev));
}

export function tapeSpark(id: string, days: number): number[] | undefined {
  const row = readTape()[id];
  if (!row?.length) return undefined;
  const cut = isoDate(new Date(Date.now() - days * 86400000));
  const vals = row.filter((p) => p.d >= cut).map((p) => p.p);
  return vals.length >= 3 ? vals : undefined;
}

export function pointsToTape(values: number[], days: number, end = Date.now()): TapePt[] {
  if (values.length < 9 || days <= 0) return [];
  const start = end - days * 86400000;
  const step = values.length > 1 ? (end - start) / (values.length - 1) : 0;
  const byD = new Map<string, number>();
  for (let i = 0; i < values.length; i += 1) {
    const p = values[i]!;
    if (!(p > 0)) continue;
    byD.set(isoDate(new Date(start + i * step)), p);
  }
  return [...byD.entries()].map(([d, p]) => ({ d, p })).toSorted((a, b) => a.d.localeCompare(b.d));
}

/** Backfill a real spark onto the local tape so β can survive a refresh. Does not overwrite today's last. */
export function writeTapeSpark(id: string, values: number[], days: number) {
  if (!id || typeof localStorage === "undefined") return;
  const incoming = pointsToTape(values, days);
  if (incoming.length < 9) return;
  const prev = readTape();
  const existing = prev[id] ?? [];
  const today = isoDate();
  const byD = new Map(incoming.map((x) => [x.d, x]));
  for (const pt of existing) {
    if (pt.d === today || !byD.has(pt.d)) byD.set(pt.d, pt);
  }
  prev[id] = [...byD.values()].toSorted((a, b) => a.d.localeCompare(b.d)).slice(-270);
  writeLocal(TAPE_KEY, JSON.stringify(prev));
}

const FETCH_MS = 8_000;

const RANGE_BINANCE: Record<SparkRange, { interval: string; limit: number }> = {
  "1d": { interval: "15m", limit: 96 },
  "1w": { interval: "1h", limit: 168 },
  "1m": { interval: "4h", limit: 180 },
  "3m": { interval: "1d", limit: 90 },
  "6m": { interval: "1d", limit: 180 },
  "1y": { interval: "1w", limit: 52 },
};

function daysOf(range: SparkRange) {
  return SPARK_RANGES.find((r) => r.id === range)?.days ?? 90;
}

async function binanceKline(symbol: string, range: SparkRange): Promise<number[]> {
  const spec = RANGE_BINANCE[range];
  const urls = [
    `https://data-api.binance.vision/api/v3/klines?symbol=${symbol}&interval=${spec.interval}&limit=${spec.limit}`,
    `https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=${spec.interval}&limit=${spec.limit}`,
  ];
  for (const url of urls) {
    try {
      const rows = isTauri()
        ? await httpJson<Array<[number, string, string, string, string]>>(url)
        : await (async () => {
            const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_MS) });
            if (!res.ok) throw new Error(String(res.status));
            return res.json() as Promise<Array<[number, string, string, string, string]>>;
          })();
      if (!Array.isArray(rows) || rows.length < 4) continue;
      const closes = rows.map((r) => Number(r[4])).filter((n) => Number.isFinite(n) && n > 0);
      if (closes.length >= 4) return downsample(closes, 48);
    } catch {
      continue;
    }
  }
  return [];
}

async function frankfurterSpark(from: string, range: SparkRange): Promise<number[]> {
  // ECB posts daily business-day rates; 1d window has <=2 points, so widen to at least 7 days.
  const days = Math.max(7, daysOf(range));
  const end = new Date();
  const start = new Date(end.getTime() - days * 86400000);
  const a = start.toISOString().slice(0, 10);
  const b = end.toISOString().slice(0, 10);
  const url = `https://api.frankfurter.dev/v1/${a}..${b}?base=${from}&symbols=PHP`;
  try {
    const json = isTauri()
      ? await httpJson<{ rates?: Record<string, { PHP?: number }> }>(url)
      : await (async () => {
          const res = await fetch(url, {
            signal: AbortSignal.timeout(FETCH_MS),
            redirect: "follow",
          });
          if (!res.ok) throw new Error(String(res.status));
          return res.json() as Promise<{ rates?: Record<string, { PHP?: number }> }>;
        })();
    const vals = Object.keys(json.rates ?? {})
      .toSorted()
      .map((d) => json.rates?.[d]?.PHP)
      .filter((n): n is number => Number.isFinite(n) && (n as number) > 0);
    return vals.length >= 3 ? downsample(vals, 48) : [];
  } catch {
    return [];
  }
}

const g = globalThis as typeof globalThis & {
  __atriumSparkParts?: Record<string, { exp: number; vals: number[] }>;
};

/** True when fetchSparks will actually pull a path. PSE last has no Yahoo spark. */
export function sparkFetchable(item: { id: string; kind: string }) {
  if (item.kind === "crypto" || item.kind === "fx" || item.kind === "global" || item.kind === "cmdty") return true;
  if (item.kind === "stock") return /[.^]/.test(item.id) && !/\.PS$/i.test(item.id);
  return false;
}

function sparkPart(range: string, id: string) {
  const hit = g.__atriumSparkParts?.[`${range}|${id}`];
  if (hit && hit.exp > Date.now() && hit.vals.length >= 4) return hit.vals;
  return undefined;
}

function writeSparkPart(range: string, id: string, vals: number[]) {
  if (vals.length < 4) return;
  g.__atriumSparkParts ??= {};
  const map = g.__atriumSparkParts;
  const keys = Object.keys(map);
  if (keys.length >= 160) {
    const now = Date.now();
    for (const k of keys) {
      if ((map[k]?.exp ?? 0) <= now) delete map[k];
    }
    const rem = Object.keys(map);
    if (rem.length >= 160) {
      for (const k of rem.slice(0, rem.length - 120)) delete map[k];
    }
  }
  map[`${range}|${id}`] = { exp: Date.now() + 5 * 60_000, vals };
}

export async function fetchSparks({
  data,
}: {
  data: {
    range: SparkRange;
    items: { id: string; kind: "crypto" | "fx" | "stock" | "global" | "cmdty" }[];
  };
}): Promise<Record<string, number[]>> {
    const out: Record<string, number[]> = {};
    const geckoToBinance = Object.fromEntries(
      Object.entries(BINANCE_PAIRS).map(([pair, meta]) => [meta.gecko, pair]),
    );
    const jobs: Promise<void>[] = [];
    for (const item of data.items.filter(sparkFetchable).slice(0, 40)) {
      const cached = sparkPart(data.range, item.id);
      if (cached) {
        out[item.id] = cached;
        continue;
      }
      if (item.kind === "crypto") {
        const pair = geckoToBinance[item.id] ?? (item.id.endsWith("USDT") ? item.id : "");
        if (!pair) continue;
        jobs.push(
          binanceKline(pair, data.range).then((vals) => {
            if (vals.length) {
              writeSparkPart(data.range, item.id, vals);
              out[item.id] = vals;
            }
          }),
        );
      } else if (item.kind === "fx") {
        const from = item.id.replace(/PHP$/, "");
        if (from === "USD" || from === "EUR" || from === "JPY" || from === "GBP") {
          jobs.push(
            frankfurterSpark(from, data.range).then((vals) => {
              if (vals.length) {
                writeSparkPart(data.range, item.id, vals);
                out[item.id] = vals;
              }
            }),
          );
        }
      } else {
        jobs.push(
          fetchYahooSpark(item.id, data.range).then((vals) => {
            if (vals.length) {
              writeSparkPart(data.range, item.id, vals);
              out[item.id] = vals;
            }
          }),
        );
      }
    }
    await Promise.allSettled(jobs);
    return out;
}
