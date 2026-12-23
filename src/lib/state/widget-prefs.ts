/**
 * Per-widget options (`dashPrefs.widgets[id]`). Helper copy is off by default.
 * Only widgets with options appear here; the registry (`dash.ts`) is unchanged.
 */
export type CalendarWidgetMode = "auto" | "day" | "week" | "month";
export const CALENDAR_WIDGET_MODES = ["auto", "day", "week", "month"] as const;
export type FinanceWidgetMode = "overview" | "both" | "news";
export const FINANCE_WIDGET_MODES = ["overview", "both", "news"] as const;
export type NewsWidgetMode = "latest" | "topics" | "saved" | "digest";
export const NEWS_WIDGET_MODES = ["latest", "topics", "saved", "digest"] as const;
export type SystemWidgetMode = "overview" | "gauges" | "compact";
export const SYSTEM_WIDGET_MODES = ["overview", "gauges", "compact"] as const;
export type SystemPollMs = 1000 | 2000 | 5000 | 10000;
export const SYSTEM_POLL_OPTIONS: readonly { ms: SystemPollMs; label: string }[] = [
  { ms: 1000, label: "1s" },
  { ms: 2000, label: "2s" },
  { ms: 5000, label: "5s" },
  { ms: 10000, label: "10s" },
];
export type WidgetAlign = "auto" | "left" | "center";
export const WIDGET_ALIGNS = ["auto", "left", "center"] as const;

export type ClockWidgetOpts = { helper: boolean; changes: boolean; seconds: boolean; shared: boolean; clockOnly: boolean; align: WidgetAlign };
export type CalendarWidgetOpts = { helper: boolean; upNext: boolean; showSchedule: boolean; accentDots: boolean; mode: CalendarWidgetMode; align: WidgetAlign };
export type FinanceWidgetOpts = { mode: FinanceWidgetMode; watchNews: boolean; align: WidgetAlign };
export type WeatherWidgetOpts = { hourly: boolean; forecast: boolean; details: boolean; accentDots: boolean; tempUnit: "c" | "f"; align: WidgetAlign };
export type NotesWidgetOpts = { snippets: boolean; align: WidgetAlign };
export type QuoteWidgetOpts = { attribution: boolean; align: WidgetAlign };
export type NewsWidgetOpts = { mode: NewsWidgetMode; categories: boolean; compact: boolean; showActions: boolean; align: WidgetAlign };
export type SystemWidgetOpts = { mode: SystemWidgetMode; showSparks: boolean; showGpu: boolean; showDisk: boolean; showUptime: boolean; pollMs: SystemPollMs; align: WidgetAlign };

export type WidgetOpts = {
  clock: ClockWidgetOpts;
  calendar: CalendarWidgetOpts;
  finance: FinanceWidgetOpts;
  weather: WeatherWidgetOpts;
  notes: NotesWidgetOpts;
  quote: QuoteWidgetOpts;
  news: NewsWidgetOpts;
  system: SystemWidgetOpts;
};

/** Card 204: look shared by every widget (Options › Clock / Widgets / Desktop widgets). */
export type ClockStyle = "digital" | "analog";
export type DeskSnap = "off" | "edges" | "grid";
export type ShadowStyle = "soft" | "crisp";
/** Card 212 (Form 209): defaults for new desktop widgets; each widget's ⋯ overrides. All off. */
export type DeskNew = { lock: boolean; behind: boolean; frame: boolean };
export type WidgetLook = { clockStyle: ClockStyle; compact: boolean; deskOpacity: number; deskShadow: number; deskShadowOn: boolean; deskShadowStyle: ShadowStyle; deskSnap: DeskSnap; deskDim: boolean; deskNew: DeskNew };
export type DashPrefs = { widgets: Partial<{ [K in keyof WidgetOpts]: Partial<WidgetOpts[K]> }>; look?: Partial<WidgetLook> };

export const DESK_NEW_DEFAULTS: DeskNew = { lock: false, behind: false, frame: false };
export const LOOK_DEFAULTS: WidgetLook = { clockStyle: "digital", compact: false, deskOpacity: 86, deskShadow: 50, deskShadowOn: true, deskShadowStyle: "soft", deskSnap: "off", deskDim: true, deskNew: DESK_NEW_DEFAULTS };

export function widgetLook(prefs: DashPrefs | undefined): WidgetLook {
  return { ...LOOK_DEFAULTS, ...(prefs?.look ?? {}), deskNew: { ...DESK_NEW_DEFAULTS, ...(prefs?.look?.deskNew ?? {}) } };
}

/** Keeps only valid look fields; opacity is clamped to 40–100. */
export function normalizeLook(raw: unknown): Partial<WidgetLook> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const out: Partial<WidgetLook> = {};
  if (r.clockStyle === "digital" || r.clockStyle === "analog") out.clockStyle = r.clockStyle;
  if (typeof r.compact === "boolean") out.compact = r.compact;
  if (typeof r.deskOpacity === "number" && Number.isFinite(r.deskOpacity)) out.deskOpacity = Math.min(100, Math.max(40, Math.round(r.deskOpacity)));
  if (typeof r.deskShadow === "number" && Number.isFinite(r.deskShadow)) out.deskShadow = Math.min(100, Math.max(0, Math.round(r.deskShadow)));
  if (typeof r.deskShadowOn === "boolean") out.deskShadowOn = r.deskShadowOn;
  if (r.deskShadowStyle === "soft" || r.deskShadowStyle === "crisp") out.deskShadowStyle = r.deskShadowStyle;
  if (r.deskSnap === "off" || r.deskSnap === "edges" || r.deskSnap === "grid") out.deskSnap = r.deskSnap;
  if (typeof r.deskDim === "boolean") out.deskDim = r.deskDim;
  if (r.deskNew && typeof r.deskNew === "object") {
    const d = r.deskNew as Record<string, unknown>;
    const dn: Partial<DeskNew> = {};
    for (const k of ["lock", "behind", "frame"] as const) if (typeof d[k] === "boolean") dn[k] = d[k];
    if (Object.keys(dn).length) out.deskNew = dn as DeskNew;
  }
  return Object.keys(out).length ? out : undefined;
}

export const WIDGET_DEFAULTS: WidgetOpts = {
  clock: { helper: false, changes: true, seconds: false, shared: false, clockOnly: false, align: "auto" },
  calendar: { helper: false, upNext: true, showSchedule: true, accentDots: true, mode: "auto", align: "auto" },
  finance: { mode: "overview", watchNews: false, align: "auto" },
  weather: { hourly: true, forecast: true, details: true, accentDots: true, tempUnit: "c", align: "auto" },
  notes: { snippets: true, align: "auto" },
  quote: { attribution: true, align: "auto" },
  news: { mode: "latest", categories: true, compact: false, showActions: true, align: "auto" },
  system: { mode: "overview", showSparks: true, showGpu: true, showDisk: true, showUptime: true, pollMs: 2000, align: "auto" },
};

export const WIDGET_OPTION_ROWS: { [K in keyof WidgetOpts]: { key: keyof WidgetOpts[K]; label: string }[] } = {
  clock: [
    { key: "clockOnly", label: "Clock only" },
    { key: "seconds", label: "Seconds" },
  ],
  calendar: [
    { key: "showSchedule", label: "Show events" },
    { key: "accentDots", label: "Event dots" },
    { key: "upNext", label: "Up next" },
    { key: "helper", label: "Helper text" },
  ],
  finance: [],
  weather: [
    { key: "hourly", label: "Hourly strip" },
    { key: "forecast", label: "7-day forecast" },
    { key: "details", label: "Metric tiles" },
    { key: "accentDots", label: "Sky color tint" },
  ],
  notes: [
    { key: "snippets", label: "Show snippets" },
  ],
  quote: [
    { key: "attribution", label: "Show attribution" },
  ],
  news: [
    { key: "categories", label: "Show categories" },
    { key: "compact", label: "Compact headlines" },
    { key: "showActions", label: "Quick save & hide" },
  ],
  system: [
    { key: "showSparks", label: "Live sparklines" },
    { key: "showGpu", label: "Show GPU" },
    { key: "showDisk", label: "Show disk" },
    { key: "showUptime", label: "Network & battery" },
  ],
};

export function widgetOpts<K extends keyof WidgetOpts>(prefs: DashPrefs | undefined, id: K): WidgetOpts[K] {
  const merged = { ...WIDGET_DEFAULTS[id], ...(prefs?.widgets?.[id] ?? {}) } as WidgetOpts[K];
  if (id === "finance") {
    const f = merged as FinanceWidgetOpts;
    const raw = prefs?.widgets?.finance;
    if (!raw?.mode && raw?.watchNews === true) return { ...f, mode: "both" } as WidgetOpts[K];
  }
  return merged;
}

export function normalizeDashPrefs(raw: unknown): DashPrefs {
  const widgets: DashPrefs["widgets"] = {};
  const src = (raw && typeof raw === "object" ? (raw as { widgets?: unknown }).widgets : undefined) as Record<string, unknown> | undefined;
  for (const id of Object.keys(WIDGET_DEFAULTS) as (keyof WidgetOpts)[]) {
    const row = src?.[id];
    if (!row || typeof row !== "object") continue;
    const out: Record<string, unknown> = {};
    for (const [k, defVal] of Object.entries(WIDGET_DEFAULTS[id])) {
      const v = (row as Record<string, unknown>)[k];
      if (typeof defVal === "boolean" && typeof v === "boolean") out[k] = v;
      else if (k === "align" && (v === "auto" || v === "left" || v === "center")) out[k] = v;
      else if (id === "weather" && k === "tempUnit" && (v === "c" || v === "f")) out[k] = v;
      else if (id === "calendar" && k === "mode" && (v === "auto" || v === "day" || v === "week" || v === "month")) out[k] = v;
      else if (id === "finance" && k === "mode" && (v === "overview" || v === "both" || v === "news")) out[k] = v;
      else if (id === "news" && k === "mode" && (v === "latest" || v === "topics" || v === "saved" || v === "digest")) out[k] = v;
      else if (id === "system" && k === "mode" && (v === "overview" || v === "gauges" || v === "compact")) out[k] = v;
      else if (id === "system" && k === "pollMs" && (v === 1000 || v === 2000 || v === 5000 || v === 10000)) out[k] = v;
    }
    if (Object.keys(out).length) (widgets as Record<string, unknown>)[id] = out;
  }
  // Card 204 migration: removed keys (clock.bands, calendar.freeBusy) drop out here.
  const look = normalizeLook(raw && typeof raw === "object" ? (raw as { look?: unknown }).look : undefined);
  return look ? { widgets, look } : { widgets };
}

export const hasWidgetOptions = (id: string): id is keyof WidgetOpts => id in WIDGET_DEFAULTS;
