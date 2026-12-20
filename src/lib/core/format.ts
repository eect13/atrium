import type { BookCcy } from "./types.ts";
import { BOOK_CCY } from "./types.ts";

export const TZ = "Asia/Manila";
export const LOCALE = "en-PH";

type DeskZone = { tz: string; locale: string };
let zone: DeskZone = { tz: TZ, locale: LOCALE };

export function deskZone() {
  return zone;
}

export function setDeskZone(next: Partial<DeskZone>) {
  zone = {
    tz: next.tz?.trim() || zone.tz,
    locale: next.locale?.trim() || zone.locale,
  };
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export type ManilaParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  weekday: string;
  weekdayIndex: number;
};

export function manilaParts(d: Date = new Date()): ManilaParts {
  const map: Record<string, string> = {};
  for (const part of new Intl.DateTimeFormat("en-GB", {
    timeZone: zone.tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  }).formatToParts(d)) {
    if (part.type !== "literal") map[part.type] = part.value;
  }
  const weekday = map.weekday ?? "Sun";
  const weekdayIndex = WEEKDAYS.indexOf(weekday as (typeof WEEKDAYS)[number]);
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour),
    minute: Number(map.minute),
    weekday,
    weekdayIndex: weekdayIndex < 0 ? 0 : weekdayIndex,
  };
}

/** Wall time in the desk region. Month is 1-based. */
export function fromManila(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
) {
  const tz = zone.tz;
  let utc = Date.UTC(year, month - 1, day, hour, minute);
  for (let i = 0; i < 3; i += 1) {
    const map: Record<string, string> = {};
    for (const part of new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(utc))) {
      if (part.type !== "literal") map[part.type] = part.value;
    }
    const got = Date.UTC(
      Number(map.year),
      Number(map.month) - 1,
      Number(map.day),
      Number(map.hour),
      Number(map.minute),
    );
    utc += Date.UTC(year, month - 1, day, hour, minute) - got;
  }
  return new Date(utc);
}

export function manilaAt(date: string, hour = 0, minute = 0) {
  const [year, month, day] = date.split("-").map(Number);
  return fromManila(year, month, day, hour, minute);
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/** `datetime-local` value in the desk region, not the host zone. */
export function toManilaInput(d: Date | string = new Date()) {
  const p = manilaParts(new Date(d));
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}T${pad2(p.hour)}:${pad2(p.minute)}`;
}

/** Parse a `datetime-local` string as desk-region wall time. */
export function fromManilaInput(value: string) {
  const [date, time = "00:00"] = value.split("T");
  if (!date) return null;
  const [h, mi] = time.split(":").map(Number);
  const dt = manilaAt(date, h || 0, mi || 0);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

/** Desk-relative age for headlines. Older than two weeks falls back to a short date. */
export function relativeDesk(raw?: string, now = new Date()) {
  if (!raw) return "";
  const t = Date.parse(raw);
  if (!Number.isFinite(t)) return "";
  const mins = Math.round((now.getTime() - t) / 60_000);
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  if (days === 1) return "yesterday";
  if (days < 14) return `${days}d ago`;
  try {
    return new Date(t).toLocaleString(deskZone().locale, {
      month: "short",
      day: "numeric",
      timeZone: deskZone().tz,
    });
  } catch {
    return "";
  }
}

export function weekRangeLabel(cursor: Date) {
  const p = manilaParts(cursor);
  const start = fromManila(p.year, p.month, p.day - p.weekdayIndex, 12);
  const end = fromManila(p.year, p.month, p.day - p.weekdayIndex + 6, 12);
  return new Intl.DateTimeFormat(zone.locale, {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: zone.tz,
  }).formatRange(start, end);
}

/** Calendar date in the desk region, not the host timezone. */
export function isoDate(d: Date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: zone.tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

export function isoMonth(d: Date = new Date()) {
  return isoDate(d).slice(0, 7);
}

export function hourInTZ(d: Date = new Date()) {
  return manilaParts(d).hour;
}

export function addDays(d: Date, n: number) {
  const p = manilaParts(d);
  return fromManila(p.year, p.month, p.day + n, p.hour, p.minute);
}

export function sameDay(a: string | Date, b: string | Date) {
  return isoDate(new Date(a)) === isoDate(new Date(b));
}

export function fmtTime(iso: string) {
  return new Date(iso).toLocaleTimeString(zone.locale, {
    hour: "numeric",
    minute: "2-digit",
    timeZone: zone.tz,
  });
}

export function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString(zone.locale, {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: zone.tz,
  });
}

/**
 * True all-day only: the explicit flag wins. Unflagged (legacy) events count as all-day
 * only when they run whole days in the desk zone (00:00 → 23:59 or next 00:00). A timed span of
 * 12h+ (night shift, red-eye) stays timed.
 */
export function isAllDayEvent(e: { start: string; end: string; allDay?: boolean }) {
  if (e.allDay != null) return e.allDay;
  const a = new Date(e.start);
  const b = new Date(e.end);
  const ms = b.getTime() - a.getTime();
  if (!Number.isFinite(ms) || ms < 23 * 3_600_000 + 59 * 60_000) return false;
  const at = (d: Date, h: number, m: number) => {
    const p = manilaParts(d);
    return p.hour === h && p.minute === m;
  };
  // Desk all-day ends are inclusive 23:59; exclusive midnight ends also count.
  return at(a, 0, 0) && (at(b, 23, 59) || at(b, 0, 0));
}

/** Normalize Google `YYYY-MM-DD` or ICS `YYYYMMDD` to desk `YYYY-MM-DD`. */
export function ymdStamp(raw: string) {
  const digits = raw.replace(/[^0-9]/g, "");
  if (digits.length >= 8) {
    return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
  return isoDate(new Date(raw));
}

/**
 * Google/ICS date-only ends are exclusive (day after last inclusive day).
 * Desk all-day ends are inclusive at 23:59 on the last covered day.
 */
export function inclusiveAllDayEnd(startYmd: string, exclusiveEndYmd?: string | null) {
  const startDay = ymdStamp(startYmd);
  if (!exclusiveEndYmd) return manilaAt(startDay, 23, 59);
  const excl = ymdStamp(exclusiveEndYmd);
  const last = addDays(manilaAt(excl, 12), -1);
  let lastDay = isoDate(last);
  if (lastDay < startDay) lastDay = startDay;
  return manilaAt(lastDay, 23, 59);
}

/** Exclusive DATE (`YYYY-MM-DD`) for Google/ICS export of a desk all-day span. */
export function exclusiveAllDayEnd(ev: { start: string; end: string }) {
  const lastInclusive = isoDate(new Date(ev.end));
  return isoDate(addDays(manilaAt(lastInclusive, 12), 1));
}

/** True when the event should paint on this desk calendar day (inclusive start..end). */
export function eventCoversDay(e: { start: string; end: string }, day: Date | string) {
  const d = typeof day === "string" && /^\d{4}-\d{2}-\d{2}/.test(day) ? day.slice(0, 10) : isoDate(new Date(day));
  const s = isoDate(new Date(e.start));
  const en = isoDate(new Date(e.end));
  return d >= s && d <= en;
}

/** Inclusive desk days this event covers, capped so a bad span cannot loop forever. */
export function eventCoverDays(e: { start: string; end: string }, cap = 366) {
  const first = isoDate(new Date(e.start));
  const last = isoDate(new Date(e.end));
  if (last < first) return [first];
  const out: string[] = [];
  let cur = manilaAt(first, 12);
  for (let i = 0; i < cap; i += 1) {
    const key = isoDate(cur);
    out.push(key);
    if (key >= last) break;
    cur = addDays(cur, 1);
  }
  return out;
}

export function fmtWhen(e: { start: string; end: string; allDay?: boolean }) {
  if (isAllDayEvent(e)) return "All day";
  return `${fmtTime(e.start)} – ${fmtTime(e.end)}`;
}

export const CCY_META: Record<BookCcy, { symbol: string; name: string; locale: string }> = {
  PHP: { symbol: "₱", name: "Philippine peso", locale: "en-PH" },
  USD: { symbol: "$", name: "US dollar", locale: "en-US" },
  EUR: { symbol: "€", name: "Euro", locale: "de-DE" },
  GBP: { symbol: "£", name: "Pound sterling", locale: "en-GB" },
  JPY: { symbol: "¥", name: "Yen", locale: "ja-JP" },
  KRW: { symbol: "₩", name: "Won", locale: "ko-KR" },
  SGD: { symbol: "S$", name: "Singapore dollar", locale: "en-SG" },
  HKD: { symbol: "HK$", name: "Hong Kong dollar", locale: "en-HK" },
  CNY: { symbol: "¥", name: "Yuan", locale: "zh-CN" },
  AUD: { symbol: "A$", name: "Australian dollar", locale: "en-AU" },
  CAD: { symbol: "C$", name: "Canadian dollar", locale: "en-CA" },
  CHF: { symbol: "Fr", name: "Swiss franc", locale: "de-CH" },
  NZD: { symbol: "NZ$", name: "New Zealand dollar", locale: "en-NZ" },
  INR: { symbol: "₹", name: "Indian rupee", locale: "en-IN" },
  THB: { symbol: "฿", name: "Thai baht", locale: "th-TH" },
  MYR: { symbol: "RM", name: "Malaysian ringgit", locale: "en-MY" },
  IDR: { symbol: "Rp", name: "Indonesian rupiah", locale: "id-ID" },
  VND: { symbol: "₫", name: "Vietnamese dong", locale: "vi-VN" },
  TWD: { symbol: "NT$", name: "New Taiwan dollar", locale: "zh-TW" },
  AED: { symbol: "د.إ", name: "UAE dirham", locale: "ar-AE" },
  SAR: { symbol: "﷼", name: "Saudi riyal", locale: "ar-SA" },
  QAR: { symbol: "QR", name: "Qatari riyal", locale: "ar-QA" },
  KWD: { symbol: "KD", name: "Kuwaiti dinar", locale: "ar-KW" },
  BHD: { symbol: "BD", name: "Bahraini dinar", locale: "ar-BH" },
  OMR: { symbol: "﷼", name: "Omani rial", locale: "ar-OM" },
  TRY: { symbol: "₺", name: "Turkish lira", locale: "tr-TR" },
  ILS: { symbol: "₪", name: "Israeli shekel", locale: "he-IL" },
  ZAR: { symbol: "R", name: "South African rand", locale: "en-ZA" },
  BRL: { symbol: "R$", name: "Brazilian real", locale: "pt-BR" },
  MXN: { symbol: "MX$", name: "Mexican peso", locale: "es-MX" },
  NOK: { symbol: "kr", name: "Norwegian krone", locale: "nb-NO" },
  SEK: { symbol: "kr", name: "Swedish krona", locale: "sv-SE" },
  DKK: { symbol: "kr", name: "Danish krone", locale: "da-DK" },
  PLN: { symbol: "zł", name: "Polish zloty", locale: "pl-PL" },
  CZK: { symbol: "Kč", name: "Czech koruna", locale: "cs-CZ" },
  HUF: { symbol: "Ft", name: "Hungarian forint", locale: "hu-HU" },
  RON: { symbol: "lei", name: "Romanian leu", locale: "ro-RO" },
  RUB: { symbol: "₽", name: "Russian ruble", locale: "ru-RU" },
  UAH: { symbol: "₴", name: "Ukrainian hryvnia", locale: "uk-UA" },
  NGN: { symbol: "₦", name: "Nigerian naira", locale: "en-NG" },
  EGP: { symbol: "E£", name: "Egyptian pound", locale: "ar-EG" },
  KES: { symbol: "KSh", name: "Kenyan shilling", locale: "en-KE" },
  PKR: { symbol: "Rs", name: "Pakistani rupee", locale: "en-PK" },
  BDT: { symbol: "৳", name: "Bangladeshi taka", locale: "bn-BD" },
  LKR: { symbol: "Rs", name: "Sri Lankan rupee", locale: "si-LK" },
  NPR: { symbol: "Rs", name: "Nepalese rupee", locale: "ne-NP" },
  MMK: { symbol: "K", name: "Myanmar kyat", locale: "my-MM" },
  KHR: { symbol: "៛", name: "Cambodian riel", locale: "km-KH" },
  BND: { symbol: "B$", name: "Brunei dollar", locale: "ms-BN" },
  FJD: { symbol: "FJ$", name: "Fijian dollar", locale: "en-FJ" },
};

const CCY_HINTS: { id: BookCcy; test: RegExp }[] = [
  { id: "PHP", test: /\bphp\b|peso|₱|philippine/i },
  { id: "USD", test: /\busd\b|us\s*dollar|\bdollars?\b/i },
  { id: "EUR", test: /\beur\b|euro|€/i },
  { id: "GBP", test: /\bgbp\b|pound|sterling|£/i },
  { id: "JPY", test: /\bjpy\b|\byen\b|\bjapan\b/i },
  { id: "KRW", test: /\bkrw\b|\bwon\b|korea/i },
  { id: "SGD", test: /\bsgd\b|singapore/i },
  { id: "HKD", test: /\bhkd\b|hong\s*kong/i },
  { id: "CNY", test: /\bcny\b|\byuan\b|\brmb\b/i },
  { id: "AUD", test: /\baud\b|australian/i },
  { id: "CAD", test: /\bcad\b|canadian/i },
  { id: "CHF", test: /\bchf\b|swiss|franc/i },
  { id: "NZD", test: /\bnzd\b|zealand/i },
  { id: "INR", test: /\binr\b|rupee|₹|india/i },
  { id: "THB", test: /\bthb\b|baht|thailand/i },
  { id: "MYR", test: /\bmyr\b|ringgit|malaysia/i },
  { id: "IDR", test: /\bidr\b|rupiah|indonesia/i },
  { id: "VND", test: /\bvnd\b|dong|vietnam/i },
  { id: "TWD", test: /\btwd\b|taiwan/i },
  { id: "AED", test: /\baed\b|dirham|emirates/i },
  { id: "SAR", test: /\bsar\b|riyal|saudi/i },
  { id: "QAR", test: /\bqar\b|qatar/i },
  { id: "KWD", test: /\bkwd\b|kuwait/i },
  { id: "BHD", test: /\bbhd\b|bahrain/i },
  { id: "OMR", test: /\bomr\b|oman/i },
  { id: "TRY", test: /\btry\b|lira|turkey/i },
  { id: "ILS", test: /\bils\b|shekel|israel/i },
  { id: "ZAR", test: /\bzar\b|rand|africa/i },
  { id: "BRL", test: /\bbrl\b|real|brazil/i },
  { id: "MXN", test: /\bmxn\b|mexican/i },
  { id: "NOK", test: /\bnok\b|norway|krone/i },
  { id: "SEK", test: /\bsek\b|sweden|krona/i },
  { id: "DKK", test: /\bdkk\b|denmark/i },
  { id: "PLN", test: /\bpln\b|zloty|poland/i },
  { id: "CZK", test: /\bczk\b|koruna|czech/i },
  { id: "HUF", test: /\bhuf\b|forint|hungary/i },
  { id: "RON", test: /\bron\b|leu|romania/i },
  { id: "RUB", test: /\brub\b|ruble|russia/i },
  { id: "UAH", test: /\buah\b|hryvnia|ukraine/i },
  { id: "NGN", test: /\bngn\b|naira|nigeria/i },
  { id: "EGP", test: /\begp\b|egypt/i },
  { id: "KES", test: /\bkes\b|shilling|kenya/i },
  { id: "PKR", test: /\bpkr\b|pakistan/i },
  { id: "BDT", test: /\bbdt\b|taka|bangladesh/i },
  { id: "LKR", test: /\blkr\b|sri\s*lanka/i },
  { id: "NPR", test: /\bnpr\b|nepal/i },
  { id: "MMK", test: /\bmmk\b|kyat|myanmar/i },
  { id: "KHR", test: /\bkhr\b|riel|cambodia/i },
  { id: "BND", test: /\bbnd\b|brunei/i },
  { id: "FJD", test: /\bfjd\b|fiji/i },
];

export function isBookCcy(raw: unknown): raw is BookCcy {
  return typeof raw === "string" && (BOOK_CCY as readonly string[]).includes(raw);
}

export function normalizeCcy(raw: unknown, fallback: BookCcy = "PHP"): BookCcy {
  if (typeof raw === "string" && isBookCcy(raw.toUpperCase())) return raw.toUpperCase() as BookCcy;
  return fallback;
}

/** Name / city → ISO code. Philippine cash defaults to peso. */
export function inferCcy(hay: string | undefined, fallback: BookCcy = "PHP"): BookCcy {
  const s = hay ?? "";
  for (const row of CCY_HINTS) {
    if (row.test.test(s)) return row.id;
  }
  if (/\b(manila|luzon|visayas|mindanao|piñas|quezon|cebu|davao|philippines|\bph\b)/i.test(s)) {
    return "PHP";
  }
  return fallback;
}

export function ccySymbol(ccy: string | undefined): string {
  const id = normalizeCcy(ccy);
  return CCY_META[id].symbol;
}

export function monthName(d: Date) {
  return d.toLocaleDateString(zone.locale, { month: "long", year: "numeric", timeZone: zone.tz });
}

export function peso(n: number) {
  return money(n, "PHP");
}

export function money(n: number, ccy: string = "PHP") {
  const id = normalizeCcy(ccy);
  const meta = CCY_META[id];
  return `${meta.symbol}${Number(n).toLocaleString(meta.locale, { maximumFractionDigits: 0 })}`;
}

export function maskedPeso(n: number, mask: boolean) {
  return maskedMoney(n, mask, "PHP");
}

export function maskedMoney(n: number, mask: boolean, ccy: string = "PHP") {
  return mask ? `${ccySymbol(ccy)} ••••` : money(n, ccy);
}

const QUOTE_SYM: Record<string, string> = Object.fromEntries(
  Object.entries(CCY_META).map(([id, meta]) => [id, meta.symbol]),
);

const ZERO_DECIMAL = new Set(["JPY", "KRW", "VND", "IDR", "CLP", "HUF", "ISK"]);

/** Market quote that keeps cents for FX and drops them for large notionals. */
export function moneyQuote(n: number, ccy = "PHP") {
  const abs = Math.abs(Number(n));
  const digits =
    ZERO_DECIMAL.has(ccy) && abs >= 1
      ? 0
      : abs >= 100_000
        ? 0
        : abs >= 1
          ? 2
          : abs >= 0.01
            ? 4
            : abs >= 0.0001
              ? 6
              : 8;
  const num = Number(n).toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  const sym = QUOTE_SYM[ccy];
  if (!sym) return `${ccy} ${num}`;
  return `${sym}${num}`;
}

/** PHP quote that keeps cents for FX and drops them for large crypto. */
export function phpQuote(n: number) {
  return moneyQuote(n, "PHP");
}

/** Compact last for tight columns — ₱4.85M instead of ₱4,850,048. */
export function moneyShort(n: number, ccy = "PHP") {
  const abs = Math.abs(Number(n));
  const sym = QUOTE_SYM[ccy] ?? (ccy ? `${ccy} ` : "");
  if (abs >= 1_000_000) {
    const v = n / 1_000_000;
    return `${sym}${v.toFixed(abs >= 10_000_000 ? 1 : 2)}M`;
  }
  if (abs >= 100_000) return `${sym}${(n / 1_000).toFixed(0)}K`;
  return moneyQuote(n, ccy);
}

export function pct(n: number) {
  return `${n >= 0 ? "+" : ""}${n.toFixed(1)}%`;
}

export function chgPct(n: number) {
  return `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`;
}

export function vol(n: number) {
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString(zone.locale);
}

export function uid() {
  return crypto.randomUUID();
}

/** Starter category fills — dedicated `--cat-*` theme tokens (Card 109 B), not chrome. */
export const CAT_COLORS: Record<string, string> = {
  work: "var(--cat-work)",
  personal: "var(--cat-personal)",
  family: "var(--cat-family)",
  health: "var(--cat-health)",
  other: "var(--cat-other)",
};

/** Visible labels for event categories (FORM-WCAG #15 / O7 — not colour-only). */
export const CAT_LABELS: Record<string, string> = {
  work: "Work",
  personal: "Personal",
  family: "Family",
  health: "Health",
  other: "Other",
};

/** Single-letter non-colour marks paired with CAT_COLORS. */
export const CAT_MARK: Record<string, string> = {
  work: "W",
  personal: "P",
  family: "F",
  health: "H",
  other: "O",
};

/** Visible category name; unknown ids are humanised ("my-club" → "My club"), never shown raw. */
export function catLabel(cat: string) {
  const known = CAT_LABELS[cat];
  if (known) return known;
  const words = cat.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "Uncategorised";
}

export function catMark(cat: string) {
  return CAT_MARK[cat] ?? "?";
}

export const NOTE_COLORS = [
  // Refined monochrome (all >= 14:1 WCAG AAA)
  "#ffffff",
  "#f6f1e6",
  "#e9edf2",
  "#222428",
  // Classic tinted sticky paper (all >= 14:1 WCAG AAA)
  "#fef3c7",
  "#dcfce7",
  "#e0f2fe",
  "#ede9fe",
];
/** Spoken names for NOTE_COLORS (same order), so each swatch has its own accessible label. */
export const NOTE_COLOR_NAMES = [
  "crisp white",
  "warm paper",
  "cool mist",
  "charcoal",
  "soft butter",
  "sage mist",
  "sky tint",
  "lavender",
] as const;

/** Normalize a CSS color to `#rrggbb`. */
export function hexColor(raw: string): string {
  const s = (raw ?? "").trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(s)) {
    const r = s[1]!;
    const g = s[2]!;
    const b = s[3]!;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return NOTE_COLORS[0]!;
}

export function hexToHsv(raw: string): { h: number; s: number; v: number } {
  const hex = hexColor(raw).slice(1);
  const r = Number.parseInt(hex.slice(0, 2), 16) / 255;
  const g = Number.parseInt(hex.slice(2, 4), 16) / 255;
  const b = Number.parseInt(hex.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let hue = 0;
  if (d !== 0) {
    if (max === r) hue = ((g - b) / d) % 6;
    else if (max === g) hue = (b - r) / d + 2;
    else hue = (r - g) / d + 4;
    hue *= 60;
    if (hue < 0) hue += 360;
  }
  return { h: hue, s: max === 0 ? 0 : d / max, v: max };
}

export function hsvToHex(h: number, s: number, v: number): string {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) {
    r = c;
    g = x;
  } else if (h < 120) {
    r = x;
    g = c;
  } else if (h < 180) {
    g = c;
    b = x;
  } else if (h < 240) {
    g = x;
    b = c;
  } else if (h < 300) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }
  const to = (n: number) => Math.round((n + m) * 255).toString(16).padStart(2, "0");
  return `#${to(r)}${to(g)}${to(b)}`;
}

function relLum(raw: string): number {
  const h = hexColor(raw).slice(1);
  const lin = (i: number) => {
    const c = Number.parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(0) + 0.7152 * lin(2) + 0.0722 * lin(4);
}

const DARK_INK = "#161513";
const LIGHT_INK = "#f8f7f3";

/** WCAG contrast ratio between two hex colors (1..21). */
export function contrastRatio(a: string, b: string): number {
  const la = relLum(a);
  const lb = relLum(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

/** Body ink that holds maximum contrast on a sticky-note paper color. */
export function inkOnPaper(raw: string): string {
  const dark = contrastRatio(raw, DARK_INK);
  const light = contrastRatio(raw, LIGHT_INK);
  return dark >= light ? DARK_INK : LIGHT_INK;
}

/** True when a paper color uses light ink (dark card background). */
export function isDarkPaper(raw: string): boolean {
  return inkOnPaper(raw) === LIGHT_INK;
}

/** Contrast ratio of the chosen ink on a sticky-note paper color. */
export function noteContrastRatio(raw: string): number {
  return contrastRatio(raw, inkOnPaper(raw));
}

/** Month grid for the calendar and the floating month peek. */
export const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** Accessible name for a month-grid day: "Mon 5 Oct, 4 events". */
export function dayLabel(d: Date, count: number) {
  const p = manilaParts(d);
  const base = `${WEEKDAYS[p.weekdayIndex]} ${p.day} ${MONTHS_SHORT[p.month - 1]}`;
  return count ? `${base}, ${count} ${count === 1 ? "event" : "events"}` : base;
}

export function monthCells(cursor: Date) {
  const { year: y, month: m } = manilaParts(cursor);
  const first = fromManila(y, m, 1, 12);
  const startDow = manilaParts(first).weekdayIndex;
  const daysIn = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const out: { day: number; out: boolean; date: Date }[] = [];
  for (let i = 0; i < startDow; i++) {
    const date = fromManila(y, m, i - startDow + 1, 12);
    out.push({ day: manilaParts(date).day, out: true, date });
  }
  for (let d = 1; d <= daysIn; d++) out.push({ day: d, out: false, date: fromManila(y, m, d, 12) });
  while (out.length % 7) {
    const n = out.length - (startDow + daysIn) + 1;
    out.push({ day: n, out: true, date: fromManila(y, m + 1, n, 12) });
  }
  return out;
}

export function notePlain(html?: string, text = "") {
  const raw = html?.trim() ? html : text;
  return raw
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/\s+\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .trim();
}

export function staleTagline(raw?: string) {
  const line = (raw ?? "").trim();
  if (!line || line === "Local-first desk" || line === "Local-first · Asia/Manila") return "";
  return line.slice(0, 48);
}


/** Display title for a sticky note — explicit title, else first body line. */
export function noteTitle(note: { title?: string; html?: string; text: string; checks?: { text?: string }[] }) {
  const t = (note.title ?? "").trim();
  if (t) return t;
  const body = notePlain(note.html, note.text).trim();
  const line = body.split("\n").find((l) => l.trim()) ?? "";
  if (line.trim()) return line.trim();
  const check = (note.checks ?? []).find((c) => (c.text ?? "").trim());
  return (check?.text ?? "").trim() || "Untitled";
}

/** Fold leftover to-do rows into the body as an inline checklist, then drop the sidecar. */
export function foldNoteChecks(note: {
  html?: string;
  text: string;
  checks?: { text?: string; done?: boolean }[];
}): { html: string; text: string } | null {
  const checks = note.checks ?? [];
  if (!checks.length) return null;
  const items = checks
    .map((c) => {
      const t = (c.text ?? "")
        .replace(/&/g, "&" + "amp;")
        .replace(/</g, "&" + "lt;")
        .replace(/>/g, "&" + "gt;");
      return `<li data-done="${c.done ? "true" : "false"}">${t}</li>`;
    })
    .join("");
  const block = `<ul class="note-checks">${items}</ul>`;
  const base = note.html?.trim()
    ? note.html
    : (note.text || "").replace(/&/g, "&" + "amp;").replace(/</g, "&" + "lt;").replace(/\n/g, "<br>");
  const html = base ? `${base}${block}` : block;
  return { html, text: notePlain(html, note.text) };
}

export const WORLD_ZONES = [
  { id: "desk", label: "Desk (profile)" },
  { id: "local", label: "This computer" },
  { id: "UTC", label: "UTC" },
  { id: "America/New_York", label: "New York" },
  { id: "America/Los_Angeles", label: "Los Angeles" },
  { id: "America/Chicago", label: "Chicago" },
  { id: "Europe/London", label: "London" },
  { id: "Europe/Paris", label: "Paris" },
  { id: "Asia/Tokyo", label: "Tokyo" },
  { id: "Asia/Singapore", label: "Singapore" },
  { id: "Asia/Hong_Kong", label: "Hong Kong" },
  { id: "Asia/Manila", label: "Manila" },
  { id: "Australia/Sydney", label: "Sydney" },
] as const;

export function resolveEventTz(id: string) {
  if (id === "desk") return deskZone().tz;
  if (id === "local") return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  return id;
}

export function partsInTz(d: Date, tz: string): ManilaParts {
  const prev = deskZone();
  try {
    setDeskZone({ tz });
    return manilaParts(d);
  } finally {
    setDeskZone(prev);
  }
}

export function toZoneInput(d: Date | string = new Date(), tz?: string) {
  const use = tz || deskZone().tz;
  const p = partsInTz(new Date(d), use);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}T${pad2(p.hour)}:${pad2(p.minute)}`;
}

export function fromZoneInput(value: string, tz?: string) {
  const use = tz || deskZone().tz;
  const [date, time = "00:00"] = value.split("T");
  if (!date) return null;
  const [y, mo, da] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  const prev = deskZone();
  try {
    setDeskZone({ tz: use });
    const dt = fromManila(y || 0, mo || 1, da || 1, h || 0, mi || 0);
    return Number.isNaN(dt.getTime()) ? null : dt;
  } finally {
    setDeskZone(prev);
  }
}