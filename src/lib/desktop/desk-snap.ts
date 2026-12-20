/**
 * Card 204 desktop widgets: snap a float box after it stops moving.
 * Edges: within 16px of a work-area edge → sit 24px in from it; Card 206: or within 16px of
 * another widget → sit 24px beside it (or line up with its edge). Grid: round to 24px.
 */
import type { DeskSnap } from "../state/widget-prefs";

export type Box = { x: number; y: number; w: number; h: number };
export type Area = { x: number; y: number; w: number; h: number };

export const SNAP_RANGE = 16;
export const SNAP_MARGIN = 24;
export const SNAP_GRID = 24;

/** Nearest candidate within range, else the position unchanged. */
function nearest(pos: number, cands: number[]) {
  let best = pos;
  let gap = SNAP_RANGE + 1;
  for (const c of cands) {
    const d = Math.abs(pos - c);
    if (d < gap) {
      gap = d;
      best = c;
    }
  }
  return best;
}

/** Other widgets count only when they are beside this one on the other axis (within margin + range). */
function widgetCands(box: Box, others: Box[], axis: "x" | "y") {
  const out: number[] = [];
  for (const o of others) {
    const near = SNAP_MARGIN + SNAP_RANGE;
    const overlap = axis === "x" ? box.y < o.y + o.h + near && o.y < box.y + box.h + near : box.x < o.x + o.w + near && o.x < box.x + box.w + near;
    if (!overlap) continue;
    if (axis === "x") out.push(o.x + o.w + SNAP_MARGIN, o.x - SNAP_MARGIN - box.w, o.x, o.x + o.w - box.w);
    else out.push(o.y + o.h + SNAP_MARGIN, o.y - SNAP_MARGIN - box.h, o.y, o.y + o.h - box.h);
  }
  return out;
}

export function snapBox(box: Box, area: Area, mode: DeskSnap, others: Box[] = []): { x: number; y: number } {
  if (mode === "grid") {
    return { x: area.x + Math.round((box.x - area.x) / SNAP_GRID) * SNAP_GRID, y: area.y + Math.round((box.y - area.y) / SNAP_GRID) * SNAP_GRID };
  }
  if (mode !== "edges") return { x: box.x, y: box.y };
  // Near an edge (from just past it up to range beyond the margin line) → the margin line.
  const one = (pos: number, size: number, start: number, len: number) => {
    const lo = start + SNAP_MARGIN;
    const hi = start + len - SNAP_MARGIN - size;
    if (pos >= start - SNAP_RANGE && pos <= lo + SNAP_RANGE) return lo;
    if (pos >= hi - SNAP_RANGE && pos <= start + len - size + SNAP_RANGE) return hi;
    return pos;
  };
  const ex = one(box.x, box.w, area.x, area.w);
  const ey = one(box.y, box.h, area.y, area.h);
  return {
    x: ex !== box.x ? ex : nearest(box.x, widgetCands(box, others, "x")),
    y: ey !== box.y ? ey : nearest(box.y, widgetCands(box, others, "y")),
  };
}

/** Widget float background with the chosen opacity (40–100%) on --card. */
export function cardAlpha(opacity: number) {
  const pct = Math.min(100, Math.max(40, Math.round(opacity)));
  return pct >= 100 ? "var(--color-card)" : `color-mix(in srgb, var(--color-card) ${pct}%, transparent)`;
}

/** Every other open desk float's box (widgets + pinned notes), from main's merged state. */
export function deskNeighbours(s: { windows: (Box & { id: string })[]; notes: (Box & { id: string; pinned: boolean })[] }, kind: "note" | "widget", id: string): Box[] {
  return [...s.windows.filter((w) => !(kind === "widget" && w.id === id)), ...s.notes.filter((n) => n.pinned && !(kind === "note" && n.id === id))].map(({ x, y, w, h }) => ({ x, y, w, h }));
}

import type { WidgetKind } from "../core/types";

/** 170px-unit detached widget presets (+16px transparent shadow margin around 170×170, 352×170, 352×352). */
export const WIDGET_SIZE_PRESETS = {
  "1x1": { label: "Size: 1×1", w: 186, h: 186 },
  "2x1": { label: "Size: 2×1", w: 368, h: 186 },
  "2x2": { label: "Size: 2×2", w: 368, h: 368 },
} as const;
export type WidgetSizePreset = keyof typeof WIDGET_SIZE_PRESETS;

export type WidgetSizeOption = { id: string; label: string; w: number; h: number; recommended?: boolean };

/** Content-suitable float size presets per widget (aligned with each widget's container-query breakpoints). */
const KIND_SIZE_PRESETS: Record<WidgetKind, readonly WidgetSizeOption[]> = {
  clock: [
    { id: "compact", label: "Size: Compact (220×196) ★", w: 220, h: 196, recommended: true },
    { id: "dial", label: "Size: Large dial (300×300)", w: 300, h: 300 },
    { id: "world", label: "Size: Wide + cities (440×220)", w: 440, h: 220 },
  ],
  weather: [
    { id: "glance", label: "Size: Glance (220×196)", w: 220, h: 196 },
    { id: "forecast", label: "Size: Forecast (340×310) ★", w: 340, h: 310, recommended: true },
    { id: "full", label: "Size: 7-day full (360×520)", w: 360, h: 520 },
  ],
  calendar: [
    { id: "plaque", label: "Size: Today plaque (220×220)", w: 220, h: 220 },
    { id: "agenda", label: "Size: Agenda (380×330) ★", w: 380, h: 330, recommended: true },
    { id: "split", label: "Size: Month + agenda (540×340)", w: 540, h: 340 },
  ],
  agenda: [
    { id: "plaque", label: "Size: Today plaque (220×220)", w: 220, h: 220 },
    { id: "agenda", label: "Size: Agenda (380×330) ★", w: 380, h: 330, recommended: true },
    { id: "split", label: "Size: Month + agenda (540×340)", w: 540, h: 340 },
  ],
  finance: [
    { id: "ticker", label: "Size: Compact ticker (340×240)", w: 340, h: 240 },
    { id: "watchlist", label: "Size: Watchlist (380×320) ★", w: 380, h: 320, recommended: true },
    { id: "split", label: "Size: Wide split (560×340)", w: 560, h: 340 },
  ],
  news: [
    { id: "compact", label: "Size: Compact (320×260)", w: 320, h: 260 },
    { id: "reader", label: "Size: Reader (360×360) ★", w: 360, h: 360, recommended: true },
    { id: "wide", label: "Size: Wide 2-col (540×340)", w: 540, h: 340 },
  ],
  quote: [
    { id: "compact", label: "Size: Compact (260×180)", w: 260, h: 180 },
    { id: "plaque", label: "Size: Plaque (360×200) ★", w: 360, h: 200, recommended: true },
    { id: "wide", label: "Size: Wide (460×210)", w: 460, h: 210 },
  ],
};

export function widgetSizePresets(kind: WidgetKind): readonly WidgetSizeOption[] {
  return KIND_SIZE_PRESETS[kind] ?? KIND_SIZE_PRESETS.quote;
}

export function defaultWidgetSize(kind: WidgetKind): { w: number; h: number } {
  const list = widgetSizePresets(kind);
  const rec = list.find((p) => p.recommended) ?? list[0]!;
  return { w: rec.w, h: rec.h };
}

/**
 * Clamp a detached float window box into connected monitor work areas so widgets
 * never spawn off-screen when a secondary monitor is disconnected.
 */
export function clampToMonitors(box: Box, monitors: Area[]): { x: number; y: number } {
  if (!monitors.length) return { x: Math.round(box.x), y: Math.round(box.y) };
  const visible = monitors.some(
    (m) =>
      box.x + box.w > m.x + 48 &&
      box.x < m.x + m.w - 48 &&
      box.y + 40 > m.y &&
      box.y < m.y + m.h - 48,
  );
  if (visible) return { x: Math.round(box.x), y: Math.round(box.y) };
  const primary = monitors[0]!;
  const maxX = Math.max(primary.x, primary.x + primary.w - box.w - 16);
  const maxY = Math.max(primary.y, primary.y + primary.h - box.h - 16);
  return {
    x: Math.round(Math.min(maxX, Math.max(primary.x + 16, box.x))),
    y: Math.round(Math.min(maxY, Math.max(primary.y + 16, box.y))),
  };
}
