"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Lock } from "lucide-react";
import { clampDesk, clampSize, deskMin, keyBox, resizeFrom, type ResizeCorner, type ResizeEdge } from "@/lib/desktop/desk";
import { shouldOpenContextMenu, type ContextPoint } from "@/lib/core/context-menu";
import { inkOnPaper } from "@/lib/core/format";
import { cn } from "@/lib/core/utils";
import { mergeGroups, type MenuGroups } from "@/lib/core/menu-groups";
import { TitleBar, type TitleAction } from "@/components/floats/widget-shell";
import { WidgetBarControls } from "@/components/floats/widget-bar-controls";
import { WeatherCardWash } from "@/components/weather/weather-panel";
import { useViewRows } from "@/lib/state/widget-menu";
import { refreshWidgetData, widgetHasRefresh } from "@/lib/state/widget-refresh";
import { cardAlpha, cardShadow, effectiveShadowStrength, snapResizeBox, snapWithGuides, type Area, type Box, type SnapGuide } from "@/lib/desktop/desk-snap";
import { widgetLook } from "@/lib/state/widget-prefs";
import { useAtrium } from "@/lib/state/store";
import type { WidgetKind } from "@/lib/core/types";

export { clampDesk, fitBox, placeWindow } from "@/lib/desktop/desk";

type Handle = ResizeCorner | ResizeEdge;

const HANDLES: { id: Handle; box: string; cursor: string }[] = [
  // Sit inside the overflow-hidden card perimeter so handles are never clipped and remain effortless to grab.
  { id: "n", box: "left-6 right-6 top-0 h-2.5", cursor: "cursor-n-resize" },
  { id: "s", box: "left-6 right-6 bottom-0 h-3", cursor: "cursor-s-resize" },
  { id: "e", box: "top-8 bottom-6 right-0 w-3", cursor: "cursor-e-resize" },
  { id: "w", box: "top-8 bottom-6 left-0 w-3", cursor: "cursor-w-resize" },
  { id: "nw", box: "left-0 top-0 size-5", cursor: "cursor-nw-resize" },
  { id: "ne", box: "right-0 top-0 size-5", cursor: "cursor-ne-resize" },
  { id: "sw", box: "bottom-0 left-0 size-6", cursor: "cursor-sw-resize" },
  { id: "se", box: "bottom-0 right-0 size-7", cursor: "cursor-se-resize" },
];

export function ResizeHandles({
  onCorner,
}: {
  onCorner: (e: React.PointerEvent, corner: Handle) => void;
}) {
  return (
    <>
      {HANDLES.map((c) => (
        <div
          key={c.id}
          aria-hidden="true"
          data-resize={c.id}
          data-no-drag
          className={cn(
            "absolute z-[4] touch-none",
            c.id === "se"
              ? "flex items-end justify-end p-1.5 text-muted-foreground opacity-0 transition-opacity group-hover/w:opacity-45 hover:opacity-100! [@media(hover:none)]:opacity-60"
              : "bg-transparent transition-colors hover:bg-primary/15",
            c.box,
            c.cursor,
          )}
          onPointerDown={(e) => {
            e.stopPropagation();
            onCorner(e, c.id);
          }}
        >
          {c.id === "se" ? (
            <svg width="11" height="11" viewBox="0 0 11 11" fill="none" aria-hidden="true">
              <path d="M9.5 1.5L1.5 9.5M9.5 5.5L5.5 9.5M9.5 9.5H9.51" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
          ) : null}
        </div>
      ))}
    </>
  );
}

export function FloatWindow({
  x,
  y,
  z,
  w,
  h,
  title,
  minW = 180,
  minH = 160,
  paper,
  ghost = false,
  locked = false,
  frame = false,
  actions,
  overlay,
  viewKind,
  menu,
  onMove,
  onResize,
  onRaise,
  onClose,
  neighbours = [],
  onGuides,
  children,
}: {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  title: string;
  minW?: number;
  minH?: number;
  paper?: string;
  ghost?: boolean;
  locked?: boolean;
  frame?: boolean;
  /** Card 219: title-bar actions (priority/steps apply; no inline bypass). */
  actions?: TitleAction[];
  /** Popover anchors that ride with the window (note Colour… / Delete confirm). */
  overlay?: ReactNode;
  /** Card 218 F2: widget kind whose shared create/view/go menu joins this ⋯ (strict parity with Dashboard & native float). */
  viewKind?: WidgetKind;
  /** Card 216: feature ⋯ groups (view options, Open in Atrium…); Close is appended last. */
  menu?: MenuGroups;
  onMove: (x: number, y: number) => void;
  onResize: (w: number, h: number) => void;
  onRaise: () => void;
  onClose: () => void;
  neighbours?: Box[];
  onGuides?: (guides: SnapGuide[]) => void;
  children: ReactNode;
}) {
  const articleRef = useRef<HTMLElement>(null);
  const dragAcRef = useRef<AbortController | null>(null);
  const queryClient = useQueryClient();
  const viewRows = useViewRows(viewKind ?? "");
  const compact = useAtrium((s) => widgetLook(s.dashPrefs).compact);
  const deskOpacity = useAtrium((s) => widgetLook(s.dashPrefs).deskOpacity);
  const deskShadow = useAtrium((s) => widgetLook(s.dashPrefs).deskShadow);
  const deskShadowOn = useAtrium((s) => widgetLook(s.dashPrefs).deskShadowOn);
  const deskShadowStyle = useAtrium((s) => widgetLook(s.dashPrefs).deskShadowStyle);
  const theme = useAtrium((s) => s.theme);
  const [ctxPt, setCtxPt] = useState<ContextPoint | null>(null);
  const dragging = useRef(false);
  const live = useRef({ x, y, w, h });
  if (!dragging.current) live.current = { x, y, w, h };

  useEffect(() => () => dragAcRef.current?.abort(), []);

  function drag(e: React.PointerEvent, kind: "move" | Handle) {
    if (locked || e.button !== 0) return;
    if (e.cancelable) e.preventDefault();
    onRaise();
    dragging.current = true;
    const ox = e.clientX;
    const oy = e.clientY;
    const start = { ...live.current };
    const article = articleRef.current;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic / unsupported pointer */
    }
    if (article) article.style.willChange = "transform";
    dragAcRef.current?.abort();
    const ac = new AbortController();
    dragAcRef.current = ac;
    const { signal } = ac;
    const deskArea = (): Area => {
      if (typeof window === "undefined") return { x: 0, y: 0, w: 1280, h: 800 };
      const { minX, minY, padB } = deskMin();
      return { x: minX, y: minY, w: Math.max(200, window.innerWidth - minX - 8), h: Math.max(200, window.innerHeight - minY - padB) };
    };
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - ox;
      const dy = ev.clientY - oy;
      const snapMode = widgetLook(useAtrium.getState().dashPrefs).deskSnap;
      const area = deskArea();
      const useSnap = snapMode !== "off" && !ev.altKey;
      if (kind === "move") {
        const raw = clampDesk(start.x + dx, start.y + dy, live.current.w, live.current.h);
        if (useSnap) {
          const hit = snapWithGuides({ x: raw.x, y: raw.y, w: live.current.w, h: live.current.h }, area, snapMode, neighbours, 10);
          const clamped = clampDesk(hit.x, hit.y, live.current.w, live.current.h);
          live.current.x = clamped.x;
          live.current.y = clamped.y;
          onGuides?.(hit.guides);
        } else {
          live.current.x = raw.x;
          live.current.y = raw.y;
          onGuides?.([]);
        }
        if (article) {
          article.style.transform = `translate(${live.current.x - start.x}px, ${live.current.y - start.y}px)`;
        }
      } else {
        const raw = resizeFrom(kind, start, dx, dy, minW, minH);
        const sized = clampSize(raw.x, raw.y, raw.w, raw.h);
        const pos = clampDesk(raw.x, raw.y, sized.w, sized.h);
        const candidate: Box = { x: pos.x, y: pos.y, w: sized.w, h: sized.h };
        if (useSnap) {
          const hit = snapResizeBox(candidate, kind, area, snapMode, neighbours, 10);
          const finalSized = clampSize(hit.box.x, hit.box.y, hit.box.w, hit.box.h);
          const finalPos = clampDesk(hit.box.x, hit.box.y, finalSized.w, finalSized.h);
          live.current = { x: finalPos.x, y: finalPos.y, w: finalSized.w, h: finalSized.h };
          onGuides?.(hit.guides);
        } else {
          live.current = candidate;
          onGuides?.([]);
        }
        if (article) {
          article.style.transform = "";
          article.style.left = `${live.current.x}px`;
          article.style.top = `${live.current.y}px`;
          article.style.width = `${live.current.w}px`;
          article.style.height = `${live.current.h}px`;
        }
      }
    };
    const stop = (ev?: Event) => {
      ac.abort();
      dragging.current = false;
      onGuides?.([]);
      const altHeld = ev instanceof PointerEvent ? ev.altKey : false;
      const snapMode = widgetLook(useAtrium.getState().dashPrefs).deskSnap;
      if (article) {
        article.style.transform = "";
        article.style.willChange = "";
        article.style.left = `${live.current.x}px`;
        article.style.top = `${live.current.y}px`;
      }
      if (kind === "move") {
        if (snapMode !== "off" && !altHeld) {
          const hit = snapWithGuides(live.current, deskArea(), snapMode, neighbours, 16);
          const clamped = clampDesk(hit.x, hit.y, live.current.w, live.current.h);
          live.current.x = clamped.x;
          live.current.y = clamped.y;
          if (article) {
            article.style.left = `${clamped.x}px`;
            article.style.top = `${clamped.y}px`;
          }
        }
        onMove(live.current.x, live.current.y);
      } else {
        onMove(live.current.x, live.current.y);
        onResize(live.current.w, live.current.h);
      }
    };
    window.addEventListener("pointermove", move, { signal });
    window.addEventListener("pointerup", stop, { signal });
    window.addEventListener("pointercancel", stop, { signal });
    window.addEventListener("lostpointercapture", stop, { signal });
  }

  const geom = live.current;
  const ink = paper ? inkOnPaper(paper) : undefined;
  const widgetOverlay = !paper;

  return (
    <article
      ref={articleRef}
      aria-label={title}
      data-ghost={ghost ? "" : undefined}
      className={cn(
        "widget-reveal group group/w @container absolute flex flex-col overflow-hidden rounded-[18px]",
        paper
          ? "ring-1 ring-black/15"
          : ghost
            ? "widget-ghost text-card-foreground hover:ring-1 hover:ring-border/40"
            : "widget-glass text-card-foreground",
        !paper && !ghost && frame && "ring-1 ring-foreground/20",
      )}
      style={{
        left: geom.x,
        top: geom.y,
        width: geom.w,
        height: geom.h,
        zIndex: z,
        background: paper || (ghost ? undefined : cardAlpha(deskOpacity)),
        boxShadow: paper ? cardShadow(effectiveShadowStrength({ deskShadow, deskShadowOn }), { light: theme === "light", noInset: true, style: deskShadowStyle }) : undefined,
        color: ink,
        ...(paper ? { "--note-bg": paper } : {}),
      } as CSSProperties}
      data-locked={locked ? "" : undefined}
      data-compact={!paper && compact ? "" : undefined}
      onPointerDown={onRaise}
      onContextMenu={(e) => {
        if (!shouldOpenContextMenu(e)) return;
        e.preventDefault();
        e.stopPropagation();
        setCtxPt({ x: e.clientX, y: e.clientY });
      }}
    >
      {viewKind === "weather" && !ghost && !paper ? <WeatherCardWash /> : null}
      {/* Card 216 §6: the shared title bar; the header itself takes Arrow (move) / Shift+Arrow (resize). */}
      <TitleBar
        tabIndex={0}
        aria-label={`${title}: arrows move, Shift+arrows resize`}
        desk={widgetOverlay}
        overlay={widgetOverlay}
        compact={widgetOverlay && compact}
        className={cn(
          "group/bar touch-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          !locked && "cursor-grab active:cursor-grabbing",
          paper ? "border-b border-current/15 px-2 pl-4" : "",
        )}
        title={title}
        titleClassName={paper ? "text-current opacity-80" : undefined}
        trail={locked ? <Lock aria-hidden className="pointer-events-none size-3 shrink-0 text-muted-foreground opacity-55" /> : null}
        modeSlot={viewKind ? <WidgetBarControls kind={viewKind} /> : undefined}
        actions={actions}
        menuLabel={`${title} menu`}
        onRefresh={viewKind && widgetHasRefresh(viewKind) ? () => refreshWidgetData(viewKind, queryClient) : undefined}
        contextPoint={ctxPt}
        onContextClose={() => setCtxPt(null)}
        groups={mergeGroups({ view: viewRows }, menu, { close: [{ label: "Close", onSelect: onClose }] })}
        onPointerDown={(e) => {
          if (locked || (e.target as HTMLElement).closest("button,input,label,a,[data-no-drag]")) return;
          drag(e, "move");
        }}
        onKeyDown={(e) => {
          if (locked || e.target !== e.currentTarget) return;
          const next = keyBox(live.current, e.key, e.shiftKey, minW, minH);
          if (!next) return;
          e.preventDefault();
          onRaise();
          live.current = next;
          if (next.x !== x || next.y !== y) onMove(next.x, next.y);
          if (next.w !== w || next.h !== h) onResize(next.w, next.h);
        }}
      />
      <div className={cn("scroll-auto relative z-[1] flex min-h-0 flex-1 flex-col", paper ? "px-3.5 pb-3.5 pt-3" : compact ? "px-2.5 pb-2 pt-0" : "px-3.5 pb-3.5 pt-0.5")}>{children}</div>
      {overlay}
      {!locked ? <ResizeHandles onCorner={(e, corner) => drag(e, corner)} /> : null}
    </article>
  );
}
