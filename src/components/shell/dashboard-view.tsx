"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useIsPhone } from "@/lib/core/use-platform";
import { TitleBar, type TitleAction } from "@/components/floats/widget-shell";
import { WidgetBarControls } from "@/components/floats/widget-bar-controls";
import { shouldOpenContextMenu, type ContextPoint } from "@/lib/core/context-menu";
import { useCardMenu } from "@/lib/state/widget-menu";
import { refreshWidgetData, widgetHasRefresh } from "@/lib/state/widget-refresh";
import { widgetLook } from "@/lib/state/widget-prefs";
import { useRef, useState, type ReactNode } from "react";
import { Check, LayoutGrid, Plus, RotateCcw } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { Card } from "@/components/ui/card";
import { OverflowMenu } from "@/components/ui/overflow-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { groupItems } from "@/lib/core/menu-groups";
import { FloatBtn } from "@/components/floats/desk-chrome";
import { CalendarTiles } from "@/components/widgets/calendar-tiles";
import { WeatherCardWash } from "@/components/weather/weather-panel";
import { ClockBody, FinancePeek, NewsPeek, NotesPeek, QuoteBody, SystemBody, WeatherBody } from "@/components/widgets/widgets";
import {
  DASH_CARDS,
  DASH_LABEL,
  DASH_ROWS_N,
  DASH_SPAN_N,
  DEFAULT_DASH,
  dashEntry,
  dashRowClass,
  dashSizePresets,
  dashSpanClass,
  dashVisible,
  moveDash,
  shiftDash,
  type DashCard,
} from "@/lib/state/dash";
import { useAtrium } from "@/lib/state/store";
import type { NewsItem } from "@/lib/core/types";
import { cn } from "@/lib/core/utils";

export function DashboardView({
  headlines,
  allHeadlines,
  newsLoading = false,
  newsError = false,
  newsMissed = [],
}: {
  headlines: NewsItem[];
  allHeadlines?: NewsItem[];
  newsLoading?: boolean;
  newsError?: boolean;
  newsMissed?: string[];
}) {
  const { modules, dashOrder, dashHidden, dashLocked, dashSpan, dashRow, setDashOrder, toggleDashCard, showAllDashCards, setDashLocked, setDashSpan, setDashRow, resetDash } =
    useAtrium(
      useShallow((s) => ({
        modules: s.modules,
        dashOrder: s.dashOrder,
        dashHidden: s.dashHidden,
        dashLocked: s.dashLocked,
        dashSpan: s.dashSpan,
        dashRow: s.dashRow,
        setDashOrder: s.setDashOrder,
        toggleDashCard: s.toggleDashCard,
        showAllDashCards: s.showAllDashCards,
        setDashLocked: s.setDashLocked,
        setDashSpan: s.setDashSpan,
        setDashRow: s.setDashRow,
        resetDash: s.resetDash,
      })),
    );
  const compact = useAtrium((s) => widgetLook(s.dashPrefs).compact);
  const [draggingId, setDraggingId] = useState<DashCard | null>(null);
  const [overId, setOverId] = useState<DashCard | null>(null);
  const from = useRef<DashCard | null>(null);
  const hover = useRef<DashCard | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  // Registry (lib/dash.ts) decides which cards exist and which module hides them.
  const visible = dashVisible(dashOrder, modules, dashHidden);
  const hiddenCards = DASH_CARDS.filter((id) => !visible.includes(id));
  const hiddenCount = hiddenCards.length;

  function body(id: DashCard): ReactNode {
    return BODY[id]();
  }

  // One body per registered card — `Record<DashCard, …>` fails typecheck if a
  // registry entry has no body, so a new widget cannot silently render blank.
  const BODY: Record<DashCard, () => ReactNode> = {
    weather: () => <WeatherBody />,
    quote: () => <QuoteBody />,
    finance: () => <FinancePeek />,
    notes: () => <NotesPeek />,
    news: () => <NewsPeek headlines={headlines} allHeadlines={allHeadlines} loading={newsLoading} error={newsError} missed={newsMissed} />,
    calendar: () => <CalendarTiles />,
    clock: () => <ClockBody />,
    system: () => <SystemBody />,
  };

  function grab(e: React.PointerEvent, id: DashCard) {
    if (dashLocked || e.button !== 0) return;
    e.preventDefault();
    from.current = id;
    hover.current = id;
    setDraggingId(id);
    setOverId(id);
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  }

  function nearestCard(cx: number, cy: number): DashCard | null {
    const grid = gridRef.current;
    if (!grid) return null;
    const cards = grid.querySelectorAll<HTMLElement>("[data-dash]");
    let best: DashCard | null = null;
    let bestDist = Infinity;
    for (const el of cards) {
      const r = el.getBoundingClientRect();
      const dx = cx < r.left ? r.left - cx : cx > r.right ? cx - r.right : 0;
      const dy = cy < r.top ? r.top - cy : cy > r.bottom ? cy - r.bottom : 0;
      const dist = dx * dx + dy * dy;
      if (dist < bestDist) {
        bestDist = dist;
        best = el.getAttribute("data-dash") as DashCard | null;
      }
    }
    return best;
  }

  function over(e: React.PointerEvent) {
    if (!from.current) return;
    const node = document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-dash]");
    const to = (node?.getAttribute("data-dash") as DashCard | null) ?? nearestCard(e.clientX, e.clientY);
    if (to) hover.current = to;
    if (to && to !== overId) setOverId(to);
  }

  function drop() {
    const target = hover.current ?? overId;
    if (from.current && target && from.current !== target) setDashOrder(moveDash(dashOrder, from.current, target));
    from.current = null;
    hover.current = null;
    setDraggingId(null);
    setOverId(null);
  }

  const dirty =
    dashOrder.some((id, i) => id !== DEFAULT_DASH[i]) ||
    dashHidden.length > 0 ||
    Object.keys(dashSpan).length > 0 ||
    Object.keys(dashRow).length > 0;

  const pickerItems = groupItems({
    view: DASH_CARDS.map((id) => ({
      label: DASH_LABEL[id],
      checked: visible.includes(id),
      onSelect: () => toggleDashCard(id),
    })),
    go: hiddenCount > 0 ? [{ label: "Show all widgets", onSelect: () => showAllDashCards() }] : [],
  });

  return (
    <div className="mx-auto w-full max-w-[1360px]">
      <h2 className="sr-only">Dashboard</h2>
      <div className="mb-1.5 flex items-center justify-end gap-2">
        {!dashLocked ? (
          <span className="mr-auto hidden font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground sm:inline">
            Drag cards to rearrange · Drag corner to resize
          </span>
        ) : null}
        <OverflowMenu
          label="Add or hide dashboard widgets"
          icon={
            <span className="inline-flex items-center gap-1 font-mono text-[11px] uppercase tracking-[0.08em]">
              <Plus className="size-3" />
              {hiddenCount > 0 ? `Add widget (${hiddenCount})` : "Widgets"}
            </span>
          }
          triggerClassName="inline-flex min-h-7! min-w-0! h-7 w-auto items-center justify-center rounded-full border border-border/75 bg-card/70 px-2.5 text-foreground/85 transition-colors hover:bg-muted hover:text-foreground"
          menuClassName="w-52 z-50"
          items={pickerItems}
        />
        {/* Card 216 step 3: grip + resize live in an explicit Arrange mode (the saved dashLocked toggle). */}
        <button
          type="button"
          className={cn(
            "inline-flex h-7 items-center gap-1.5 rounded-full border border-border/75 bg-card/70 px-2.5 font-mono text-[11px] uppercase tracking-[0.08em] text-foreground/85 transition-colors hover:bg-muted hover:text-foreground",
            !dashLocked && "border-foreground/30 bg-muted text-foreground",
          )}
          aria-pressed={!dashLocked}
          onClick={() => setDashLocked(!dashLocked)}
        >
          {dashLocked ? <LayoutGrid className="size-3" /> : <Check className="size-3" />}
          {dashLocked ? "Arrange" : "Done"}
        </button>
        {dirty ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                className="inline-flex size-7 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
                aria-label="Reset layout"
                onClick={() => resetDash()}
              >
                <RotateCcw className="size-3" />
              </button>
            </TooltipTrigger>
            <TooltipContent>Reset layout</TooltipContent>
          </Tooltip>
        ) : null}
      </div>
      {hiddenCount > 0 && visible.length > 0 ? (
        <div
          role="region"
          aria-label="Hidden dashboard widgets"
          className="mb-3 flex flex-wrap items-center gap-1.5 rounded-xl border border-dashed border-border/80 bg-card/45 px-3 py-2"
        >
          <span className="mr-1 font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
            Hidden widgets
          </span>
          {hiddenCards.map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => toggleDashCard(id)}
              className="inline-flex h-7 items-center gap-1 rounded-full border border-border bg-background px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Plus className="size-3 text-muted-foreground" aria-hidden />
              {DASH_LABEL[id]}
            </button>
          ))}
          {hiddenCount > 1 ? (
            <button
              type="button"
              onClick={() => showAllDashCards()}
              className="ml-auto font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground hover:text-foreground"
            >
              Show all
            </button>
          ) : null}
        </div>
      ) : null}
      {visible.length === 0 ? (
        <div className="widget-glass flex flex-col items-center justify-center gap-3 rounded-[18px] p-10 text-center">
          <p className="text-sm text-muted-foreground">All dashboard widgets are hidden.</p>
          <button
            type="button"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border bg-card px-4 text-xs font-medium text-foreground hover:bg-muted"
            onClick={() => showAllDashCards()}
          >
            <Plus className="size-3.5" aria-hidden />
            Show all widgets
          </button>
        </div>
      ) : (
      <div ref={gridRef} data-compact={compact ? "" : undefined} className={cn("dash-grid grid grid-cols-1 lg:grid-cols-12", compact ? "gap-2 md:gap-2.5" : "gap-3 md:gap-4")}>
        {visible.map((id) => {
          const effectiveRows: 1 | 2 = dashRow[id] ?? (compact ? 1 : DASH_ROWS_N[id]);
          return (
          <DashShell
            key={id}
            id={id}
            arrange={!dashLocked}
            compact={compact}
            className={cn(
              dashSpanClass(id, dashSpan[id]),
              dashRowClass(id, effectiveRows),
              draggingId === id && "scale-[0.985] opacity-55",
              draggingId && draggingId !== id && overId === id && "ring-2 ring-primary/80",
            )}
            onGrab={(e) => grab(e, id)}
            curSpan={dashSpan[id] ?? DASH_SPAN_N[id]}
            curRows={effectiveRows}
            onPickSize={(span, rows) => {
              setDashSpan(id, span);
              setDashRow(id, rows);
            }}
            onHide={() => toggleDashCard(id)}
            onShift={(dir) => setDashOrder(shiftDash(dashOrder, id, dir))}
            onPointerMove={over}
            onPointerUp={drop}
            onPointerCancel={drop}
            onLostPointerCapture={drop}
            onKeyDown={!dashLocked ? (e) => {
              if (!e.shiftKey || e.target !== e.currentTarget) return;
              if (e.key === "ArrowLeft") {
                e.preventDefault();
                setDashOrder(shiftDash(dashOrder, id, -1));
              } else if (e.key === "ArrowRight") {
                e.preventDefault();
                setDashOrder(shiftDash(dashOrder, id, 1));
              }
            } : undefined}
          >
            {body(id)}
          </DashShell>
          );
        })}
      </div>
      )}
    </div>
  );
}

const ICON_BTN = "inline-flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Card 216/216b: the dashboard surface of WidgetShell — registry-driven TitleBar, no per-widget branches. */
function DashShell({
  id,
  arrange,
  compact,
  className,
  onGrab,
  curSpan,
  curRows,
  onPickSize,
  onHide,
  onShift,
  children,
  ...rest
}: {
  id: DashCard;
  arrange: boolean;
  compact: boolean;
  className?: string;
  onGrab: (e: React.PointerEvent) => void;
  curSpan: number;
  curRows: 1 | 2;
  onPickSize: (span: number, rows: 1 | 2) => void;
  onHide: () => void;
  onShift: (dir: -1 | 1) => void;
  children: ReactNode;
} & Omit<React.HTMLAttributes<HTMLDivElement>, "children">) {
  const e = dashEntry(id);
  const phone = useIsPhone();
  const queryClient = useQueryClient();
  const [ctxPt, setCtxPt] = useState<ContextPoint | null>(null);
  const [resizeTag, setResizeTag] = useState<string | null>(null);
  const resizeSteps = [4, 6, 8, 12] as const;

  function startDashResize(ev: React.PointerEvent<HTMLButtonElement>) {
    if (ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    const ox = ev.clientX;
    const oy = ev.clientY;
    const startSpan = curSpan;
    const startRows = curRows;
    let moved = false;
    let liveSpan = startSpan;
    let liveRows: 1 | 2 = startRows;
    const ac = new AbortController();
    const { signal } = ac;
    const stepW = 140;
    const startIdx = Math.max(0, resizeSteps.indexOf(startSpan as (typeof resizeSteps)[number]));
    const onMove = (e: PointerEvent) => {
      const dx = e.clientX - ox;
      const dy = e.clientY - oy;
      if (Math.abs(dx) > 6 || Math.abs(dy) > 6) moved = true;
      if (!moved) return;
      const spanDelta = Math.round(dx / stepW);
      const nextIdx = Math.min(resizeSteps.length - 1, Math.max(0, startIdx + spanDelta));
      const nextSpan = resizeSteps[nextIdx]!;
      const nextRows: 1 | 2 = dy > 64 ? 2 : dy < -64 ? 1 : startRows;
      liveSpan = nextSpan;
      liveRows = nextRows;
      setResizeTag(`${nextSpan}×${nextRows}`);
      if (nextSpan !== curSpan || nextRows !== curRows) onPickSize(nextSpan, nextRows);
    };
    const onEnd = () => {
      ac.abort();
      setResizeTag(null);
      if (!moved) {
        const presets = dashSizePresets(id);
        const idx = presets.findIndex((p) => p.span === curSpan && p.rows === curRows);
        const next = presets[(idx + 1) % presets.length]!;
        onPickSize(next.span, next.rows);
      } else {
        onPickSize(liveSpan, liveRows);
      }
    };
    window.addEventListener("pointermove", onMove, { signal });
    window.addEventListener("pointerup", onEnd, { signal });
    window.addEventListener("pointercancel", onEnd, { signal });
  }
  const { label, groups, floatRow, primaryRow, menuLabel } = useCardMenu(
    id,
    {
      window: [
        ...dashSizePresets(id).map((p) => ({
          label: p.label,
          checked: curSpan === p.span && curRows === p.rows,
          radio: true,
          onSelect: () => onPickSize(p.span, p.rows),
        })),
        ...(arrange
          ? [
              { label: "Move earlier", onSelect: () => onShift(-1) },
              { label: "Move later", onSelect: () => onShift(1) },
            ]
          : []),
      ],
      close: [{ label: "Hide from dashboard", onSelect: () => onHide() }],
    },
  );
  const actions: TitleAction[] = [
    ...(primaryRow
      ? [{ id: "primary", group: "primary" as const, row: primaryRow, node: (
          <button type="button" className={ICON_BTN} aria-label={String(primaryRow.label)} onClick={primaryRow.onSelect}>
            <Plus className="size-3" />
          </button>
        ) }]
      : []),
    ...(floatRow && e.float ? [{ id: "float", group: "float" as const, row: floatRow, node: <FloatBtn kind={e.float} compact /> }] : []),
  ];
  return (
    <Card
      data-dash={id}
      data-arrange={arrange ? "" : undefined}
      tabIndex={arrange ? 0 : undefined}
      className={cn(
        "widget-glass rounded-[18px] group/w @container relative flex h-full flex-col overflow-hidden transition-[transform,opacity,box-shadow]",
        arrange && "cursor-grab touch-none ring-1 ring-ring active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
        className,
      )}
      onPointerDown={arrange ? (ev) => !(ev.target as HTMLElement).closest("button,input,textarea,a,[data-no-drag]") && onGrab(ev) : undefined}
      onContextMenu={(ev) => {
        if (!shouldOpenContextMenu(ev)) return;
        ev.preventDefault();
        ev.stopPropagation();
        setCtxPt({ x: ev.clientX, y: ev.clientY });
      }}
      {...rest}
    >
      {id === "weather" ? <WeatherCardWash /> : null}
      <TitleBar
        quiet
        alwaysShow={arrange}
        title={label}
        titleProps={arrange ? { title: "Drag to rearrange" } : undefined}
        modeSlot={<WidgetBarControls kind={id} />}
        onPointerDown={arrange ? (ev) => !(ev.target as HTMLElement).closest("button,[data-no-drag]") && onGrab(ev) : undefined}
        actions={actions}
        groups={groups}
        menuLabel={menuLabel}
        phone={phone}
        compact={compact}
        onRefresh={widgetHasRefresh(id) ? () => refreshWidgetData(id, queryClient) : undefined}
        contextPoint={ctxPt}
        onContextClose={() => setCtxPt(null)}
      />
      <div className={cn("scroll-auto relative z-[1] flex min-h-0 flex-1 flex-col", compact ? "px-2.5 pb-2 pt-0" : "px-3.5 pb-3.5 pt-0.5")}>{children}</div>
      {arrange ? (
        <button
          type="button"
          data-no-drag
          aria-label={`Resize ${label} (drag to snap size, click to cycle preset)`}
          title="Drag to resize · Click to cycle preset"
          onPointerDown={startDashResize}
          className="absolute bottom-0 right-0 z-[5] flex size-7 cursor-se-resize touch-none items-end justify-end p-1.5 text-muted-foreground opacity-65 transition-opacity hover:text-foreground hover:opacity-100"
        >
          <svg width="11" height="11" viewBox="0 0 11 11" fill="none" aria-hidden="true">
            <path d="M9.5 1.5L1.5 9.5M9.5 5.5L5.5 9.5M9.5 9.5H9.51" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
        </button>
      ) : null}
      {resizeTag ? (
        <span className="pointer-events-none absolute bottom-2 right-8 z-[6] rounded-full bg-foreground px-2 py-0.5 font-mono text-[10px] font-medium tabular-nums text-background">
          {resizeTag}
        </span>
      ) : null}
    </Card>
  );
}
