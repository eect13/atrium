import type { MenuGroups } from "../core/menu-groups.ts";
import { WIDGET_LABEL, type ViewId, type WidgetKind } from "../core/types.ts";

/** Module switch a dashboard card depends on (absent = always on). */
export type DashNeed = "weather" | "clock" | "quotes" | "finance" | "notes" | "news" | "system";

/**
 * Dashboard widget registry — the single place a card is declared.
 * The Dashboard grid, Options order list, spans, float buttons and labels all
 * read from here: add an entry and the card appears in the existing grid
 * (appended to saved orders by `normalizeDash`); drop one and it falls out.
 */
export type DashEntry = {
  id: string;
  /** Default 12-col span on lg+. */
  span: number;
  /** Default Bento row tier on lg+ (1 = standard tile, 2 = tall tile). */
  rows: 1 | 2;
  /** Float window kind opened from the card header, if any. */
  float?: WidgetKind;
  /** Module toggle that hides the card when off. */
  need?: DashNeed;
  /** Card title only when id is not a widget kind (e.g. notes); widget cards use `WIDGET_LABEL[id]`. */
  title?: string;
  /** Card 216: page this card / its float opens ("Open {Feature}", "Open in Atrium"). */
  view: ViewId;
  /** Card 216: the one action allowed to stay inline (empty states, md+ headers). */
  primary?: "new-note" | "new-event";
  /** Card 216: floats one item at a time (Notes); the ⋯ carries "Float all". */
  floatMany?: boolean;
  /** Card 216: feature items for the shared ⋯ (merged into the canonical groups). */
  menu?: (ctx: MenuCtx) => MenuGroups;
};

/** Context-neutral hooks a registry `menu` may call; the shell supplies them. */
export type MenuAction = "new-note" | "new-event" | "board" | "float-all" | "unfloat-all";
export type MenuCtx = { floats: boolean; manyOn: boolean; act: (a: MenuAction) => () => void };

// New note is the primary title-bar action. Card 218 F3: Float all / Back to board live only here.
const notesMenu = (c: MenuCtx): MenuGroups => ({
  view: [{ label: "Board", onSelect: c.act("board") }],
  window: c.floats ? [{ label: c.manyOn ? "Back to board" : "Float all", onSelect: c.act(c.manyOn ? "unfloat-all" : "float-all") }] : [],
});

export const DASH_REGISTRY = [
  { id: "weather", span: 4, rows: 2, float: "weather", need: "weather", view: "weather" },
  { id: "calendar", span: 8, rows: 1, float: "calendar", view: "calendar" },
  { id: "clock", span: 4, rows: 1, float: "clock", need: "clock", view: "clock" },
  { id: "notes", span: 4, rows: 1, need: "notes", title: "Notes", view: "notes", primary: "new-note", floatMany: true, menu: notesMenu },
  { id: "finance", span: 8, rows: 2, float: "finance", need: "finance", view: "finance" },
  { id: "news", span: 4, rows: 1, float: "news", need: "news", view: "news" },
  { id: "quote", span: 4, rows: 1, float: "quote", need: "quotes", view: "quotes" },
  { id: "system", span: 12, rows: 1, float: "system", need: "system", view: "system" },
] as const satisfies readonly DashEntry[];

/** Float kind → the page "Open in Atrium" lands on. */
export const FLOAT_VIEW: Record<WidgetKind, ViewId> = {
  weather: "weather",
  agenda: "calendar",
  calendar: "calendar",
  quote: "quotes",
  finance: "finance",
  news: "news",
  clock: "clock",
  system: "system",
};

export type DashCard = (typeof DASH_REGISTRY)[number]["id"];
export const DASH_CARDS = DASH_REGISTRY.map((e) => e.id) as readonly DashCard[];

const ENTRY = Object.fromEntries(DASH_REGISTRY.map((e) => [e.id, e])) as Record<DashCard, DashEntry>;

export function dashEntry(id: DashCard): DashEntry {
  return ENTRY[id];
}

export const DEFAULT_DASH: DashCard[] = [...DASH_CARDS];

function isWidgetKind(id: string): id is WidgetKind {
  return Object.prototype.hasOwnProperty.call(WIDGET_LABEL, id);
}

/** Card title: registry override, else the shared `WIDGET_LABEL`. */
export function dashLabel(id: DashCard): string {
  const e = ENTRY[id];
  if (e.title) return e.title;
  return isWidgetKind(id) ? WIDGET_LABEL[id] : id;
}

export const DASH_LABEL = Object.fromEntries(DASH_CARDS.map((id) => [id, dashLabel(id)])) as Record<DashCard, string>;

export const DASH_SPAN_N = Object.fromEntries(DASH_REGISTRY.map((e) => [e.id, e.span])) as Record<DashCard, number>;
export const DASH_ROWS_N = Object.fromEntries(DASH_REGISTRY.map((e) => [e.id, e.rows])) as Record<DashCard, 1 | 2>;

export const SPAN_CLASS: Record<number, string> = {
  3: "lg:col-span-3",
  4: "lg:col-span-4",
  5: "lg:col-span-5",
  6: "lg:col-span-6",
  8: "lg:col-span-8",
  12: "lg:col-span-12",
};

export const ROW_CLASS: Record<1 | 2, string> = {
  1: "lg:row-span-1",
  2: "lg:row-span-2",
};

export const DASH_SPAN = Object.fromEntries(
  DASH_REGISTRY.map((e) => [e.id, SPAN_CLASS[e.span] ?? "lg:col-span-4"]),
) as Record<DashCard, string>;

export function isDashCardModuleOn(id: DashCard, modules: Partial<Record<DashNeed, boolean>>): boolean {
  const need = ENTRY[id]?.need;
  if (!need) return true;
  // Weather / clock / quotes / system default on; finance / notes / news follow their toggle.
  if (need === "weather" || need === "clock" || need === "quotes" || need === "system") return modules[need] !== false;
  return Boolean(modules[need]);
}

/** Saved order filtered to cards whose module is on and not hidden on the Dashboard. */
export function dashVisible(
  order: readonly DashCard[],
  modules: Partial<Record<DashNeed, boolean>>,
  hidden: readonly DashCard[] = [],
): DashCard[] {
  const hiddenSet = hidden.length ? new Set(hidden) : null;
  return order.filter((id) => isDashCardModuleOn(id, modules) && !(hiddenSet && hiddenSet.has(id)));
}

export function normalizeDashHidden(raw?: unknown): DashCard[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<DashCard>();
  const out: DashCard[] = [];
  for (const id of raw) {
    if (typeof id !== "string") continue;
    if (!(DASH_CARDS as readonly string[]).includes(id)) continue;
    const card = id as DashCard;
    if (seen.has(card)) continue;
    seen.add(card);
    out.push(card);
  }
  return out;
}

/** Clean Bento column fractions: 1/3 (4), 1/2 (6), 2/3 (8), Full (12). */
const SPAN_CYCLE = [4, 6, 8, 12] as const;

export function dashSpanClass(id: DashCard, override?: number) {
  const n = override && SPAN_CLASS[override] ? override : DASH_SPAN_N[id];
  return SPAN_CLASS[n] ?? DASH_SPAN[id];
}

export function dashRowClass(id: DashCard, override?: 1 | 2) {
  const r: 1 | 2 = override === 1 || override === 2 ? override : DASH_ROWS_N[id];
  return ROW_CLASS[r];
}

export function cycleDashSpan(current?: number): number {
  const i = SPAN_CYCLE.indexOf((current as (typeof SPAN_CYCLE)[number]) ?? -1);
  return SPAN_CYCLE[(i + 1) % SPAN_CYCLE.length]!;
}

export type DashSizeOption = { label: string; span: number; rows: 1 | 2; recommended?: boolean };

/** Content-suitable Bento grid size suggestions for each Dashboard card. */
const DASH_SIZE_PRESETS: Record<DashCard, readonly DashSizeOption[]> = {
  weather: [
    { label: "Size: Compact (1/3 × 1 row)", span: 4, rows: 1 },
    { label: "Size: 7-day full (1/3 × 2 rows) ★", span: 4, rows: 2, recommended: true },
    { label: "Size: Wide (1/2 × 2 rows)", span: 6, rows: 2 },
  ],
  calendar: [
    { label: "Size: Today tile (1/3 × 1 row)", span: 4, rows: 1 },
    { label: "Size: Split month (2/3 × 1 row) ★", span: 8, rows: 1, recommended: true },
    { label: "Size: Tall agenda (2/3 × 2 rows)", span: 8, rows: 2 },
    { label: "Size: Full width (12 cols × 1 row)", span: 12, rows: 1 },
  ],
  clock: [
    { label: "Size: Compact (1/3 × 1 row) ★", span: 4, rows: 1, recommended: true },
    { label: "Size: World clocks (1/2 × 1 row)", span: 6, rows: 1 },
    { label: "Size: Wide banner (2/3 × 1 row)", span: 8, rows: 1 },
  ],
  notes: [
    { label: "Size: 4 stickies (1/3 × 1 row) ★", span: 4, rows: 1, recommended: true },
    { label: "Size: Wide board (2/3 × 1 row)", span: 8, rows: 1 },
    { label: "Size: Tall board (1/3 × 2 rows)", span: 4, rows: 2 },
  ],
  finance: [
    { label: "Size: Compact (1/2 × 1 row)", span: 6, rows: 1 },
    { label: "Size: Split board (2/3 × 2 rows) ★", span: 8, rows: 2, recommended: true },
    { label: "Size: Full desk (12 cols × 2 rows)", span: 12, rows: 2 },
  ],
  news: [
    { label: "Size: Headlines (1/3 × 1 row) ★", span: 4, rows: 1, recommended: true },
    { label: "Size: Tall feed (1/3 × 2 rows)", span: 4, rows: 2 },
    { label: "Size: 2-col magazine (2/3 × 1 row)", span: 8, rows: 1 },
  ],
  quote: [
    { label: "Size: Plaque (1/3 × 1 row) ★", span: 4, rows: 1, recommended: true },
    { label: "Size: Wide banner (1/2 × 1 row)", span: 6, rows: 1 },
  ],
  system: [
    { label: "Size: Compact (1/3 × 1 row)", span: 4, rows: 1 },
    { label: "Size: Wide (1/2 × 1 row)", span: 6, rows: 1 },
    { label: "Size: Detailed (2/3 × 1 row)", span: 8, rows: 1 },
    { label: "Size: Full bar (12 cols × 1 row) ★", span: 12, rows: 1, recommended: true },
  ],
};

export function dashSizePresets(id: DashCard): readonly DashSizeOption[] {
  return DASH_SIZE_PRESETS[id];
}

export function toggleDashRow(current?: number): 1 | 2 {
  return current === 2 ? 1 : 2;
}

export function normalizeDashSpan(raw?: unknown): Partial<Record<DashCard, number>> {
  const out: Partial<Record<DashCard, number>> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const id of DASH_CARDS) {
    const n = Number((raw as Record<string, unknown>)[id]);
    if (SPAN_CLASS[n]) out[id] = n;
  }
  return out;
}

export function normalizeDashRow(raw?: unknown): Partial<Record<DashCard, 1 | 2>> {
  const out: Partial<Record<DashCard, 1 | 2>> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const id of DASH_CARDS) {
    const n = Number((raw as Record<string, unknown>)[id]);
    if (n === 1 || n === 2) out[id] = n;
  }
  return out;
}

export function normalizeDash(raw?: unknown): DashCard[] {
  const seen = new Set<DashCard>();
  const out: DashCard[] = [];
  if (Array.isArray(raw)) {
    for (const id of raw) {
      if (typeof id !== "string") continue;
      if (!(DASH_CARDS as readonly string[]).includes(id)) continue;
      const card = id as DashCard;
      if (seen.has(card)) continue;
      seen.add(card);
      out.push(card);
    }
  }
  for (const id of DASH_CARDS) {
    if (!seen.has(id)) out.push(id);
  }
  return out;
}

export const DASH_LAYOUT_VER = 2;

const LEGACY_DEFAULT_ORDERS = [
  "weather,quote,calendar,clock,finance,notes,news",
  "weather,calendar,notes,clock,finance,news,quote",
  "weather,calendar,clock,finance,notes,news,quote",
  "weather,calendar,clock,notes,finance,quote,news",
];

/**
 * One-time migration from pre-Bento saved layouts to the balanced 4|4|4 grid.
 * Preserves deliberate custom user arrangements when already on DASH_LAYOUT_VER.
 */
export function migrateDashLayout(
  rawOrder: unknown,
  rawSpan: unknown,
  rawRow: unknown,
  savedVer: unknown,
): { order: DashCard[]; span: Partial<Record<DashCard, number>>; row: Partial<Record<DashCard, 1 | 2>>; ver: number } {
  const order = normalizeDash(rawOrder);
  const span = normalizeDashSpan(rawSpan);
  const row = normalizeDashRow(rawRow);
  if (savedVer === DASH_LAYOUT_VER) {
    return { order, span, row, ver: DASH_LAYOUT_VER };
  }
  const hadAgenda = Array.isArray(rawOrder) && rawOrder.includes("agenda");
  const isLegacyDefault = LEGACY_DEFAULT_ORDERS.includes(order.join(","));
  const hasLegacySpan = Object.values(span).some((n) => n === 3 || n === 5);
  if (hadAgenda || isLegacyDefault || hasLegacySpan) {
    return { order: [...DEFAULT_DASH], span: {}, row: {}, ver: DASH_LAYOUT_VER };
  }
  return { order, span, row, ver: DASH_LAYOUT_VER };
}

export function moveDash(order: DashCard[], from: string, to: string): DashCard[] {
  if (from === to) return order;
  const next = [...order];
  const i = next.indexOf(from as DashCard);
  const j = next.indexOf(to as DashCard);
  if (i < 0 || j < 0) return order;
  const [item] = next.splice(i, 1);
  next.splice(j, 0, item!);
  return next;
}

export function shiftDash(order: DashCard[], id: DashCard, dir: -1 | 1): DashCard[] {
  const i = order.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= order.length) return order;
  return moveDash(order, id, order[j]!);
}
