"use client";

import { useRef } from "react";
import { cn } from "@/lib/core/utils";
import type { NoteStroke } from "@/lib/core/types";

const MAX_STROKES = 80;
const MAX_PTS = 240;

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
  const cur = useRef<{ pts: number[]; w: number } | null>(null);

  function local(e: React.PointerEvent): [number, number] | null {
    const el = svg.current;
    if (!el) return null;
    const ctm = typeof el.getScreenCTM === "function" ? el.getScreenCTM() : null;
    if (ctm) {
      try {
        const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
        if (Number.isFinite(pt.x) && Number.isFinite(pt.y)) {
          return [Math.max(0, Math.min(100, pt.x)), Math.max(0, Math.min(100, pt.y))];
        }
      } catch {
        /* non-invertible CTM fallback */
      }
    }
    const r = el.getBoundingClientRect();
    if (!r || !r.width || !r.height) return null;
    const side = Math.min(r.width, r.height);
    const ox = r.left + (r.width - side) / 2;
    const oy = r.top + (r.height - side) / 2;
    return [
      Math.max(0, Math.min(100, ((e.clientX - ox) / side) * 100)),
      Math.max(0, Math.min(100, ((e.clientY - oy) / side) * 100)),
    ];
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
    const w = Math.max(0.8, Math.min(3.4, 0.7 + (e.pressure > 0 ? e.pressure : 0.45) * 2.6));
    cur.current = { pts: [...p], w };
  }

  function move(e: React.PointerEvent) {
    if (!cur.current) return;
    const p = local(e);
    if (!p) return;
    if (e.pressure > 0) cur.current.w = Math.max(cur.current.w, 0.7 + e.pressure * 2.6);
    if (cur.current.pts.length < MAX_PTS * 2) cur.current.pts.push(p[0]!, p[1]!);
    const node = e.currentTarget.querySelector("[data-live]");
    if (node) {
      node.setAttribute("points", toPoints(cur.current.pts));
      node.setAttribute("stroke-width", String(cur.current.w));
    }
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
    if (node) node.setAttribute("points", "");
    if (!stroke || stroke.pts.length < 4) return;
    onChange([...strokes, { color: "currentColor", w: stroke.w, pts: stroke.pts }].slice(-MAX_STROKES));
  }

  return (
    <>
      {active ? (
        <div
          data-no-drag
          onPointerDown={(e) => e.stopPropagation()}
          className="pointer-events-auto absolute left-1/2 top-2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full bg-foreground px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.1em] text-background shadow-sm"
        >
          <span className="size-1.5 rounded-full bg-[var(--today-accent)]" aria-hidden />
          <span>Drawing</span>
          {onDone ? (
            <button
              type="button"
              className="rounded-full bg-background/15 px-2 py-0.5 font-mono text-[10px] hover:bg-background/25"
              onClick={onDone}
            >
              Done
            </button>
          ) : null}
        </div>
      ) : null}
      <svg
        ref={svg}
        viewBox="0 0 100 100"
        preserveAspectRatio="xMidYMid meet"
        className={cn(
          "absolute inset-0 h-full w-full",
          active ? "z-10 cursor-crosshair touch-none" : "pointer-events-none",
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
          <polyline
            key={i}
            fill="none"
            stroke={resolvedStrokeColor(s.color)}
            strokeWidth={s.w}
            strokeLinecap="round"
            strokeLinejoin="round"
            points={toPoints(s.pts)}
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {active ? (
          <polyline
            data-live
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            points=""
            vectorEffect="non-scaling-stroke"
          />
        ) : null}
      </svg>
    </>
  );
}

function toPoints(pts: number[]) {
  const out: string[] = [];
  for (let i = 0; i + 1 < pts.length; i += 2) out.push(`${pts[i]!.toFixed(2)},${pts[i + 1]!.toFixed(2)}`);
  return out.join(" ");
}
