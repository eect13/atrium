/** Geometry for floating windows — sidebar on desktop, header + dock on a phone. */

export const MD = 768;
export const DESK_SIDEBAR = 224;
export const DESK_HEADER = 56;
/** Tab chips + home-indicator. Matches `.pb-dock` (chips ~52px + safe-area). */
export const DESK_DOCK = 72;
/** Title bar height — close control lives here, so it must stay on-screen. */
export const DESK_BAR = 48;
/** Snap-to-edge distance. */
export const DESK_SNAP = 24;

export type ResizeCorner = "nw" | "ne" | "sw" | "se";
export type ResizeEdge = "n" | "s" | "e" | "w";
export type ResizeHandle = ResizeCorner | ResizeEdge;
export type DeskBox = { x: number; y: number; w: number; h: number };
export const WIDGET_KINDS = ["weather", "agenda", "calendar", "quote", "finance", "news", "clock", "system"] as const;

export function isNarrow(width = typeof window === "undefined" ? 1280 : window.innerWidth) {
  return width < MD;
}

export function deskMin(width?: number) {
  const w = width ?? (typeof window === "undefined" ? 1280 : window.innerWidth);
  const narrow = isNarrow(w);
  return {
    minX: narrow ? 8 : DESK_SIDEBAR,
    minY: DESK_HEADER,
    padB: narrow ? DESK_DOCK : 16,
  };
}

function maxOrigin(min: number, span: number, limit: number) {
  return Math.max(min, limit - Math.max(span, DESK_BAR));
}

export function clampDesk(x: number, y: number, w = 0, _h = 0) {
  if (typeof window === "undefined") return { x, y };
  const { minX, minY, padB } = deskMin();
  const ww = w > 0 ? w : DESK_BAR;
  const maxX = maxOrigin(minX, ww, window.innerWidth);
  const maxY = maxOrigin(minY, DESK_BAR, window.innerHeight - padB);
  return {
    x: Math.min(maxX, Math.max(minX, x)),
    y: Math.min(maxY, Math.max(minY, y)),
  };
}

/** Pull a box onto the nearest desk edge when it is close enough. */
export function snapDesk(x: number, y: number, w: number, h: number) {
  if (typeof window === "undefined") return { x, y };
  const next = clampDesk(x, y, w, h);
  const { minX, minY, padB } = deskMin();
  const maxX = maxOrigin(minX, w > 0 ? w : DESK_BAR, window.innerWidth);
  const maxY = maxOrigin(minY, DESK_BAR, window.innerHeight - padB);
  let nx = next.x;
  let ny = next.y;
  if (Math.abs(nx - minX) <= DESK_SNAP) nx = minX;
  else if (Math.abs(nx - maxX) <= DESK_SNAP) nx = maxX;
  if (Math.abs(ny - minY) <= DESK_SNAP) ny = minY;
  else if (Math.abs(ny - maxY) <= DESK_SNAP) ny = maxY;
  return { x: nx, y: ny };
}

export function clampSize(x: number, y: number, w: number, h: number) {
  if (typeof window === "undefined") return { w, h };
  const { padB } = deskMin();
  const maxW = Math.max(180, window.innerWidth - Math.min(x, window.innerWidth - 180) - 8);
  const maxH = Math.max(140, window.innerHeight - Math.min(y, window.innerHeight - 140) - padB);
  return {
    w: Math.min(Math.max(w, 180), maxW),
    h: Math.min(Math.max(h, 120), maxH),
  };
}

export function fitBox(x: number, y: number, w: number, h: number) {
  if (typeof window === "undefined") return { x, y, w, h };
  const { minX, minY, padB } = deskMin();
  const maxW = Math.max(180, window.innerWidth - minX - 8);
  const maxH = Math.max(140, window.innerHeight - minY - padB);
  const nw = Math.min(Math.max(w, 180), maxW);
  const nh = Math.min(Math.max(h, 120), maxH);
  return { ...clampDesk(x, y, nw, nh), w: nw, h: nh };
}

export function placeWindow(size: { w: number; h: number }, index = 0) {
  if (typeof window === "undefined") {
    return { x: 248 + index * 28, y: 80 + index * 24, w: size.w, h: size.h };
  }
  const { minX, minY } = deskMin();
  const step = isNarrow() ? 12 : 28;
  return fitBox(minX + 8 + index * step, minY + 8 + index * (isNarrow() ? 16 : 24), size.w, size.h);
}

/** Tile note pads across the open desk. Columns grow with the desk so many pads stay usable. */
export const NOTE_PAD = { w: 240, h: 220 };
export const NOTE_GAP = 12;

export function arrangeNoteBox(size: { w: number; h: number }, index = 0, count = 0): DeskBox {
  if (typeof window === "undefined" || isNarrow()) return placeWindow(size, index);
  const n = Math.max(1, count || index + 1);
  const { minX, minY, padB } = deskMin();
  const gap = NOTE_GAP;
  const deskW = Math.max(180, window.innerWidth - minX - 16);
  const deskH = Math.max(140, window.innerHeight - minY - padB - 8);
  const minW = 180;
  const minH = 140;
  const maxCols = Math.max(1, Math.floor((deskW + gap) / (minW + gap)));
  const cols = Math.min(maxCols, n);
  const rows = Math.max(1, Math.ceil(n / cols));
  const cellW = Math.max(minW, Math.floor((deskW - gap * (cols - 1)) / cols));
  const cellH = Math.max(minH, Math.floor((deskH - gap * (rows - 1)) / rows));
  const col = index % cols;
  const row = Math.floor(index / cols);
  const w = Math.min(Math.max(size.w, minW), cellW);
  const h = Math.min(Math.max(size.h, 120), cellH);
  return fitBox(minX + 8 + col * (cellW + gap), minY + 8 + row * (cellH + gap), w, h);
}

function boxesOverlap(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/** Next empty seat on the notes board. Grows downward so a closed large pad leaves room. */
export function packNoteSeat(
  occupied: { x: number; y: number; w: number; h: number }[],
  size: { w: number; h: number } = NOTE_PAD,
  boardW = 960,
): DeskBox {
  const w = Math.max(180, size.w || NOTE_PAD.w);
  const h = Math.max(160, size.h || NOTE_PAD.h);
  const width = Math.max(w, boardW);
  const cols = Math.max(1, Math.floor((width + NOTE_GAP) / (w + NOTE_GAP)));
  const limit = Math.max(occupied.length + cols * 4, cols * 8);
  for (let i = 0; i < limit; i++) {
    const box = {
      x: 16 + (i % cols) * (w + NOTE_GAP),
      y: 16 + Math.floor(i / cols) * (h + NOTE_GAP),
      w,
      h,
    };
    if (!occupied.some((o) => boxesOverlap(box, o))) return box;
  }
  const bottom = occupied.reduce((m, o) => Math.max(m, o.y + o.h), 0);
  return { x: 16, y: bottom + NOTE_GAP, w, h };
}

export function noteBoardExtent(notes: { x: number; y: number; w: number; h: number }[], pad = 24) {
  if (!notes.length) return { w: 0, h: 0 };
  return notes.reduce(
    (acc, n) => ({ w: Math.max(acc.w, n.x + n.w + pad), h: Math.max(acc.h, n.y + n.h + pad) }),
    { w: 0, h: 0 },
  );
}

/** Keep a fixed popover on-screen: right-aligned to the anchor, flip above if needed. */
export function placePopover(anchor: DOMRect, w: number, h: number) {
  const pad = 8;
  const vw = typeof window === "undefined" ? 1280 : window.innerWidth;
  const vh = typeof window === "undefined" ? 800 : window.innerHeight;
  let left = anchor.right - w;
  let top = anchor.bottom + 6;
  if (top + h > vh - pad && anchor.top - 6 - h >= pad) {
    top = anchor.top - 6 - h;
  }
  if (left + w > vw - pad) left = vw - pad - w;
  if (left < pad) left = pad;
  if (top + h > vh - pad) top = Math.max(pad, vh - pad - h);
  if (top < pad) top = pad;
  return { left: Math.round(left), top: Math.round(top) };
}

export function normalizeWinBox(raw?: unknown): Partial<Record<(typeof WIDGET_KINDS)[number], DeskBox>> {
  const out: Partial<Record<(typeof WIDGET_KINDS)[number], DeskBox>> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const id of WIDGET_KINDS) {
    const b = (raw as Record<string, unknown>)[id];
    if (!b || typeof b !== "object") continue;
    const box = b as Record<string, unknown>;
    const x = Number(box.x);
    const y = Number(box.y);
    const w = Number(box.w);
    const h = Number(box.h);
    if ([x, y, w, h].every(Number.isFinite)) out[id] = { x, y, w, h };
  }
  return out;
}

/** Reopen a float at its last box; fall back to a cascade if we never saved one. */
export function restoreBox(saved: DeskBox | undefined, size: { w: number; h: number }, index = 0): DeskBox {
  if (!saved) return placeWindow(size, index);
  return fitBox(saved.x, saved.y, saved.w || size.w, saved.h || size.h);
}

/** Step a newly spawned float clear of existing float origins so sequential opens never stack identically. */
export function cascadeBox(box: DeskBox, existing: readonly { x: number; y: number }[]): DeskBox {
  let cur = box;
  for (let i = 0; i < 12; i += 1) {
    const collides = existing.some((o) => Math.abs(o.x - cur.x) < 20 && Math.abs(o.y - cur.y) < 20);
    if (!collides) break;
    const next = fitBox(cur.x + 28, cur.y + 24, cur.w, cur.h);
    if (next.x === cur.x && next.y === cur.y) break;
    cur = next;
  }
  return cur;
}

/** True when clamp would move the box — title bar / close would not stay on-screen. */
export function boxOffscreen(x: number, y: number, w: number, h: number) {
  if (typeof window === "undefined") return false;
  const next = clampDesk(x, y, w, h);
  return next.x !== x || next.y !== y;
}

/** Resize from a corner or edge. North/west moves origin; south/east grows. */
export function resizeFrom(
  handle: ResizeHandle,
  start: { x: number; y: number; w: number; h: number },
  dx: number,
  dy: number,
  minW = 180,
  minH = 120,
) {
  let x = start.x;
  let y = start.y;
  let w = start.w;
  let h = start.h;
  if (handle === "se") {
    w = start.w + dx;
    h = start.h + dy;
  } else if (handle === "sw") {
    w = start.w - dx;
    h = start.h + dy;
    x = start.x + dx;
  } else if (handle === "ne") {
    w = start.w + dx;
    h = start.h - dy;
    y = start.y + dy;
  } else if (handle === "nw") {
    w = start.w - dx;
    h = start.h - dy;
    x = start.x + dx;
    y = start.y + dy;
  } else if (handle === "n") {
    h = start.h - dy;
    y = start.y + dy;
  } else if (handle === "s") {
    h = start.h + dy;
  } else if (handle === "e") {
    w = start.w + dx;
  } else if (handle === "w") {
    w = start.w - dx;
    x = start.x + dx;
  }
  if (w < minW) {
    if (handle === "nw" || handle === "sw" || handle === "w") x -= minW - w;
    w = minW;
  }
  if (h < minH) {
    if (handle === "nw" || handle === "ne" || handle === "n") y -= minH - h;
    h = minH;
  }
  return { x, y, w, h };
}

/** Keyboard step for the float grip (WCAG 2.1.1 / 2.5.7). */
export const DESK_KEY_STEP = 16;

const KEY_DELTA: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** Arrow keys move a float; Shift+arrows resize it from the se corner. `null` for other keys. */
export function keyBox(box: DeskBox, key: string, resize: boolean, minW = 180, minH = 120, step = DESK_KEY_STEP): DeskBox | null {
  const d = KEY_DELTA[key];
  if (!d) return null;
  const dx = d[0] * step;
  const dy = d[1] * step;
  if (!resize) return { ...box, ...clampDesk(box.x + dx, box.y + dy, box.w, box.h) };
  const raw = resizeFrom("se", box, dx, dy, minW, minH);
  const sized = clampSize(raw.x, raw.y, raw.w, raw.h);
  return { x: raw.x, y: raw.y, ...sized };
}
