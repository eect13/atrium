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
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { FloatBtn } from "@/components/floats/desk-chrome";
import { CalendarTiles } from "@/components/widgets/calendar-tiles";
import { WeatherCardWash } from "@/components/weather/weather-panel";
import { ClockBody, FinancePeek, NewsPeek, NotesPeek, QuoteBody, WeatherBody } from "@/components/widgets/widgets";
import {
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
  newsLoading = false,
  newsError = false,
  newsMissed = [],
}: {
  headlines: NewsItem[];
  newsLoading?: boolean;
  newsError?: boolean;
  newsMissed?: string[];
}) {
  const { modules, dashOrder, dashLocked, dashSpan, dashRow, setDashOrder, setDashLocked, setDashSpan, setDashRow, resetDash } =
    useAtrium(
      useShallow((s) => ({
        modules: s.modules,
        dashOrder: s.dashOrder,
        dashLocked: s.dashLocked,
        dashSpan: s.dashSpan,
        dashRow: s.dashRow,
        setDashOrder: s.setDashOrder,
        setDashLocked: s.setDashLocked,
        setDashSpan: s.setDashSpan,
        setDashRow: s.setDashRow,
        resetDash: s.resetDash,
      })),
    );
  const compact = useAtrium((s) => widgetLook(s.dashPrefs).compact);
  const [drag, setDrag] = useState<DashCard | null>(null);
  const from = useRef<DashCard | null>(null);
  const hover = useRef<DashCard | null>(null);

  // Registry (lib/dash.ts) decides which cards exist and which module hides them.
  const visible = dashVisible(dashOrder, modules);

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
    news: () => <NewsPeek headlines={headlines} loading={newsLoading} error={newsError} missed={newsMissed} />,
    calendar: () => <CalendarTiles />,
    clock: () => <ClockBody />,
  };

  function grab(e: React.PointerEvent, id: DashCard) {
    if (dashLocked || e.button !== 0) return;
    e.preventDefault();
    from.current = id;
    hover.current = id;
    setDrag(id);
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  }

  function over(e: React.PointerEvent) {
    if (!from.current) return;
    const node = document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-dash]");
    const to = node?.getAttribute("data-dash") as DashCard | null;
    if (to) hover.current = to;
    if (to && to !== drag) setDrag(to);
  }

  function drop() {
    const target = hover.current ?? drag;
    if (from.current && target && from.current !== target) setDashOrder(moveDash(dashOrder, from.current, target));
    from.current = null;
    hover.current = null;
    setDrag(null);
  }

  const dirty =
    dashOrder.some((id, i) => id !== DEFAULT_DASH[i]) || Object.keys(dashSpan).length > 0 || Object.keys(dashRow).length > 0;

  return (
    <div className="mx-auto w-full max-w-[1360px]">
      <h2 className="sr-only">Dashboard</h2>
      <div className="mb-1.5 flex items-center justify-end gap-1">
        {/* Card 216 step 3: grip + resize live in an explicit Arrange mode (the saved dashLocked toggle). */}
        <button
          type="button"
          className={cn(
            "inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground",
            !dashLocked && "bg-muted text-foreground",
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
      <div className="dash-grid grid grid-cols-1 gap-3 md:gap-4 lg:grid-cols-12">
        {visible.map((id) => (
          <DashShell
            key={id}
            id={id}
            arrange={!dashLocked}
            compact={compact}
            className={cn(dashSpanClass(id, dashSpan[id]), dashRowClass(id, dashRow[id]), drag === id && "ring-1 ring-ring")}
            onGrab={(e) => grab(e, id)}
            curSpan={dashSpan[id] ?? DASH_SPAN_N[id]}
            curRows={dashRow[id] ?? DASH_ROWS_N[id]}
            onPickSize={(span, rows) => {
              setDashSpan(id, span);
              setDashRow(id, rows);
            }}
            onShift={(dir) => setDashOrder(shiftDash(dashOrder, id, dir))}
            onPointerMove={over}
            onPointerUp={drop}
            onPointerCancel={drop}
            onLostPointerCapture={drop}
          >
            {body(id)}
          </DashShell>
        ))}
      </div>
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
  onShift: (dir: -1 | 1) => void;
  children: ReactNode;
} & Omit<React.HTMLAttributes<HTMLDivElement>, "children">) {
  const e = dashEntry(id);
  const phone = useIsPhone();
  const queryClient = useQueryClient();
  const [ctxPt, setCtxPt] = useState<ContextPoint | null>(null);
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
      className={cn(
        "widget-glass group/w @container relative flex h-full flex-col overflow-hidden transition-shadow",
        arrange && "cursor-grab touch-none ring-1 ring-ring active:cursor-grabbing",
        className,
      )}
      onPointerDown={arrange ? (ev) => !(ev.target as HTMLElement).closest("button,input,textarea,a,[data-no-drag]") && onGrab(ev) : undefined}
      onContextMenu={(ev) => {
        if (!shouldOpenContextMenu(ev)) return;
        ev.preventDefault();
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
      <div className="scroll-auto relative z-[1] flex min-h-0 flex-1 flex-col px-3.5 pb-3.5 pt-0.5">{children}</div>
    </Card>
  );
}
