"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/core/utils";
import type { NoteStroke } from "@/lib/core/types";

const MAX_STROKES = 120;
const MAX_PTS = 400;
const MIN_PT_DIST = 0.4;

const PEN_SIZES = [
  { id: "fine", label: "Fine pen", w: 1.4, dot: "size-1.5" },
  { id: "med", label: "Medium pen", w: 2.4, dot: "size-2.5" },
  { id: "bold", label: "Bold pen", w: 4.0, dot: "size-3.5" },
] as const;

const INK_SWATCHES = [
  { id: "auto", label: "Auto ink", color: "currentColor" },
  { id: "red", label: "Crimson ink", color: "#dc2626" },
  { id: "blue", label: "Cobalt ink", color: "#2563eb" },
  { id: "green", label: "Emerald ink", color: "#16a34a" },
  { id: "amber", label: "Amber ink", color: "#d97706" },
] as const;

/**
 * Standard note inks (`#161513` dark, `#f2f2f0` light, or `currentColor`) adapt
 * automatically when the user changes note paper color, so ink never vanishes on dark charcoal.
 */
export function resolvedStrokeColor(saved?: string): string {
  const normalized = (saved ?? "").trim().toLowerCase();
  if (!normalized || normalized === "currentcolor" || normalized === "#161513" || normalized === "#f2f2f0") {
    return "currentColor";
  }
  return saved!;
}

/** Converts flat `[x0, y0, x1, y1, ...]` points into a smooth quadratic Bézier SVG path. */
export function toSmoothPath(pts: number[]): string {
  const n = Math.floor(pts.length / 2);
  if (n === 0) return "";
  const x0 = pts[0]!;
  const y0 = pts[1]!;
  if (n === 1) {
    return `M ${x0.toFixed(2)} ${y0.toFixed(2)} L ${(x0 + 0.05).toFixed(2)} ${(y0 + 0.05).toFixed(2)}`;
  }
  if (n === 2) {
    return `M ${x0.toFixed(2)} ${y0.toFixed(2)} L ${pts[2]!.toFixed(2)} ${pts[3]!.toFixed(2)}`;
  }
  let d = `M ${x0.toFixed(2)} ${y0.toFixed(2)}`;
  for (let i = 1; i < n - 1; i++) {
    const cx = pts[i * 2]!;
    const cy = pts[i * 2 + 1]!;
    const nx = pts[(i + 1) * 2]!;
    const ny = pts[(i + 1) * 2 + 1]!;
    const mx = (cx + nx) / 2;
    const my = (cy + ny) / 2;
    d += ` Q ${cx.toFixed(2)} ${cy.toFixed(2)} ${mx.toFixed(2)} ${my.toFixed(2)}`;
  }
  const lx = pts[(n - 1) * 2]!;
  const ly = pts[(n - 1) * 2 + 1]!;
  d += ` L ${lx.toFixed(2)} ${ly.toFixed(2)}`;
  return d;
}

export function NoteInk({
  strokes,
  color,
  active,
  onChange,
  onDone,
  className,
}: {
  strokes: NoteStroke[];
  color: string;
  active: boolean;
  onChange: (next: NoteStroke[]) => void;
  onDone?: () => void;
  className?: string;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const cur = useRef<{ pts: number[]; w: number; color: string } | null>(null);
  const [penWidth, setPenWidth] = useState<number>(PEN_SIZES[1].w);
  const [inkColor, setInkColor] = useState<string>("currentColor");

  useEffect(() => {
    if (!active || !onDone) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      onDone();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [active, onDone]);

  function local(e: React.PointerEvent): [number, number] | null {
    const el = svg.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (!r || !r.width || !r.height) return null;
    const ctm = typeof el.getScreenCTM === "function" ? el.getScreenCTM() : null;
    if (ctm) {
      try {
        const inv = ctm.inverse();
        const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(inv);
        const tl = new DOMPoint(r.left, r.top).matrixTransform(inv);
        const br = new DOMPoint(r.right, r.bottom).matrixTransform(inv);
        if (Number.isFinite(pt.x) && Number.isFinite(pt.y)) {
          const minX = Math.min(tl.x, br.x);
          const maxX = Math.max(tl.x, br.x);
          const minY = Math.min(tl.y, br.y);
          const maxY = Math.max(tl.y, br.y);
          return [Math.max(minX, Math.min(maxX, pt.x)), Math.max(minY, Math.min(maxY, pt.y))];
        }
      } catch {
        /* non-invertible CTM fallback */
      }
    }
    const side = Math.min(r.width, r.height);
    const ox = r.left + (r.width - side) / 2;
    const oy = r.top + (r.height - side) / 2;
    return [((e.clientX - ox) / side) * 100, ((e.clientY - oy) / side) * 100];
  }

  function paintLive(pts: number[], w: number, strokeColor: string) {
    const node = svg.current?.querySelector("[data-live]");
    if (!node) return;
    node.setAttribute("d", toSmoothPath(pts));
    node.setAttribute("stroke-width", String(w));
    node.setAttribute("stroke", resolvedStrokeColor(strokeColor));
  }

  function start(e: React.PointerEvent) {
    if (!active || e.button !== 0) return;
    const p = local(e);
    if (!p) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      (e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId);
    } catch {
      /* ignore synthetic or unsupported capture */
    }
    const w =
      e.pointerType === "pen" && e.pressure > 0
        ? Math.max(0.8, Math.min(6.0, penWidth * (0.55 + e.pressure * 0.9)))
        : penWidth;
    cur.current = { pts: [...p], w, color: inkColor };
    paintLive(cur.current.pts, w, inkColor);
  }

  function move(e: React.PointerEvent) {
    if (!cur.current) return;
    const p = local(e);
    if (!p) return;
    const pts = cur.current.pts;
    const lastX = pts[pts.length - 2]!;
    const lastY = pts[pts.length - 1]!;
    if (Math.hypot(p[0] - lastX, p[1] - lastY) < MIN_PT_DIST) return;
    if (e.pointerType === "pen" && e.pressure > 0) {
      cur.current.w = Math.max(cur.current.w, Math.min(6.0, penWidth * (0.55 + e.pressure * 0.9)));
    }
    if (pts.length < MAX_PTS * 2) pts.push(p[0], p[1]);
    paintLive(pts, cur.current.w, cur.current.color);
  }

  function end(e?: React.PointerEvent) {
    const stroke = cur.current;
    cur.current = null;
    if (e && svg.current) {
      try {
        if (svg.current.hasPointerCapture(e.pointerId)) svg.current.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    }
    const node = svg.current?.querySelector("[data-live]");
    if (node) node.setAttribute("d", "");
    if (!stroke || stroke.pts.length < 2) return;
    const pts =
      stroke.pts.length === 2
        ? [stroke.pts[0]!, stroke.pts[1]!, stroke.pts[0]! + 0.05, stroke.pts[1]! + 0.05]
        : stroke.pts;
    onChange([...strokes, { color: stroke.color, w: stroke.w, pts }].slice(-MAX_STROKES));
  }

  return (
    <>
      {active ? (
        <div
          data-no-drag
          onPointerDown={(e) => e.stopPropagation()}
          className="pointer-events-auto absolute left-1/2 top-2 z-20 flex max-w-[calc(100%-1rem)] -translate-x-1/2 items-center gap-1.5 rounded-full bg-foreground/95 px-2 py-1 text-background shadow-md backdrop-blur-xs"
        >
          <div className="flex items-center gap-0.5" role="radiogroup" aria-label="Pen size">
            {PEN_SIZES.map((p) => {
              const selected = penWidth === p.w;
              return (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  aria-label={p.label}
                  className={cn(
                    "inline-flex size-6 items-center justify-center rounded-full transition-colors",
                    selected ? "bg-background/25" : "hover:bg-background/15",
                  )}
                  onClick={() => setPenWidth(p.w)}
                >
                  <span className={cn("rounded-full bg-background", p.dot)} aria-hidden />
                </button>
              );
            })}
          </div>
          <span aria-hidden className="h-3.5 w-px bg-background/20" />
          <div className="flex items-center gap-1" role="radiogroup" aria-label="Ink color">
            {INK_SWATCHES.map((s) => {
              const selected = inkColor === s.color;
              const isAuto = s.color === "currentColor";
              return (
                <button
                  key={s.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  aria-label={s.label}
                  className={cn(
                    "inline-flex size-4 items-center justify-center rounded-full transition-transform hover:scale-110",
                    selected && "ring-2 ring-background ring-offset-1 ring-offset-foreground",
                  )}
                  style={{ background: isAuto ? color : s.color }}
                  onClick={() => setInkColor(s.color)}
                />
              );
            })}
          </div>
          {onDone ? (
            <>
              <span aria-hidden className="h-3.5 w-px bg-background/20" />
              <button
                type="button"
                className="rounded-full bg-background/15 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] hover:bg-background/25"
                onClick={onDone}
              >
                Done
              </button>
            </>
          ) : null}
        </div>
      ) : null}
      <svg
        ref={svg}
        viewBox="0 0 100 100"
        preserveAspectRatio="xMidYMid meet"
        className={cn(
          "absolute inset-0 h-full w-full",
          active ? "z-10 cursor-crosshair touch-none" : "pointer-events-none z-[2]",
          className,
        )}
        style={{ color }}
        aria-hidden
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        onLostPointerCapture={end}
      >
        {strokes.map((s, i) => (
          <path
            key={i}
            fill="none"
            stroke={resolvedStrokeColor(s.color)}
            strokeWidth={s.w}
            strokeLinecap="round"
            strokeLinejoin="round"
            d={toSmoothPath(s.pts)}
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {active ? (
          <path
            data-live
            fill="none"
            stroke={resolvedStrokeColor(inkColor)}
            strokeWidth={penWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
            d=""
            vectorEffect="non-scaling-stroke"
          />
        ) : null}
      </svg>
    </>
  );
}
