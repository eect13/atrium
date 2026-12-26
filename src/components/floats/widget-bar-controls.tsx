"use client";

import { ChevronLeft, ChevronRight, List } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { useAtrium } from "@/lib/state/store";
import { widgetOpts, type CalendarWidgetMode, type NewsWidgetMode, type SystemWidgetMode } from "@/lib/state/widget-prefs";
import { cn } from "@/lib/core/utils";

export const CAL_STEP_EVENT = "atrium:cal-widget-step";
export const CAL_TODAY_EVENT = "atrium:cal-widget-today";

/**
 * Per-widget inline mode controls that live inside TitleBar's dedicated autohide top bar
 * so they never float over or collide with widget body content.
 */
export function WidgetBarControls({ kind }: { kind: string }) {
  const { dashPrefs, showMarkets, setWidgetOpt } = useAtrium(
    useShallow((s) => ({
      dashPrefs: s.dashPrefs,
      showMarkets: s.marketPrefs.showMarkets !== false,
      setWidgetOpt: s.setWidgetOpt,
    })),
  );

  if (kind === "calendar" || kind === "agenda") {
    const calOpts = widgetOpts(dashPrefs, "calendar");
    const mode: CalendarWidgetMode = calOpts.mode ?? "auto";
    const showSchedule = calOpts.showSchedule !== false;
    const pickMode = (nextMode: "day" | "week" | "month") => {
      setWidgetOpt("calendar", "mode", mode === nextMode ? "auto" : nextMode);
    };
    const emitStep = (dir: -1 | 1) => {
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent<number>(CAL_STEP_EVENT, { detail: dir }));
      }
    };
    return (
      <div
        data-no-drag
        className="hidden shrink-0 items-center gap-0.5 rounded-full bg-muted/75 px-1 py-0.5 @[240px]:flex"
      >
        <div role="group" aria-label="Calendar view" className="flex items-center gap-0.5 border-r border-border/50 pr-1">
          {(
            [
              ["day", "D", "Day view"],
              ["week", "W", "Week view"],
              ["month", "M", "Month view"],
            ] as const
          ).map(([m, short, aria]) => {
            const active = mode === m;
            return (
              <button
                key={m}
                type="button"
                aria-label={aria}
                aria-pressed={active}
                className={cn(
                  "inline-flex size-4 items-center justify-center rounded-full font-mono text-[9px] font-medium leading-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground",
                )}
                onClick={() => pickMode(m)}
              >
                {short}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          aria-label={showSchedule ? "Hide events (Today only)" : "Show events"}
          aria-pressed={showSchedule}
          title={showSchedule ? "Hide events (Today only)" : "Show events"}
          className={cn(
            "inline-flex size-4 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            showSchedule ? "bg-foreground/15 text-foreground" : "text-muted-foreground hover:text-foreground",
          )}
          onClick={() => setWidgetOpt("calendar", "showSchedule", !showSchedule)}
        >
          <List className="size-2.5" aria-hidden />
        </button>
        <button
          type="button"
          aria-label={`Previous ${mode === "auto" ? "month" : mode}`}
          className="inline-flex size-4 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => emitStep(-1)}
        >
          <ChevronLeft className="size-2.5" aria-hidden />
        </button>
        <button
          type="button"
          aria-label={`Next ${mode === "auto" ? "month" : mode}`}
          className="inline-flex size-4 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => emitStep(1)}
        >
          <ChevronRight className="size-2.5" aria-hidden />
        </button>
      </div>
    );
  }

  if (kind === "news") {
    const newsOpts = widgetOpts(dashPrefs, "news");
    const mode: NewsWidgetMode = newsOpts.mode ?? "latest";
    return (
      <div
        role="group"
        aria-label="Feed widget view"
        data-no-drag
        className="hidden shrink-0 items-center gap-0.5 rounded-full bg-muted/75 p-0.5 @[380px]:inline-flex"
      >
        {(
          [
            ["latest", "Latest"],
            ["topics", "Topics"],
            ["saved", "Saved"],
            ["digest", "Digest"],
          ] as const
        ).map(([m, label]) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            className={cn(
              "rounded-full px-2 py-0.5 font-mono text-[10px] font-medium leading-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              mode === m ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground",
            )}
            onClick={() => setWidgetOpt("news", "mode", m)}
          >
            {label}
          </button>
        ))}
      </div>
    );
  }

  if (kind === "system") {
    const sysOpts = widgetOpts(dashPrefs, "system");
    const mode: SystemWidgetMode = sysOpts.mode ?? "overview";
    return (
      <div
        role="group"
        aria-label="System widget view"
        data-no-drag
        className="hidden shrink-0 items-center gap-0.5 rounded-full bg-muted/75 p-0.5 @[280px]:inline-flex"
      >
        {(
          [
            ["overview", "Overview"],
            ["gauges", "Rings"],
            ["compact", "Compact"],
          ] as const
        ).map(([m, label]) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            className={cn(
              "rounded-full px-2 py-0.5 font-mono text-[10px] font-medium leading-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              mode === m ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground",
            )}
            onClick={() => setWidgetOpt("system", "mode", m)}
          >
            {label}
          </button>
        ))}
      </div>
    );
  }

  if (kind !== "finance" || !showMarkets) return null;

  const finOpts = widgetOpts(dashPrefs, "finance");
  const mode = finOpts.mode ?? (finOpts.watchNews ? "both" : "overview");
  const pickFinMode = (nextMode: "overview" | "both" | "news") => {
    setWidgetOpt("finance", "mode", nextMode);
    setWidgetOpt("finance", "watchNews", nextMode !== "overview");
  };

  return (
    <div
      role="group"
      aria-label="Finance widget view"
      data-no-drag
      className="hidden shrink-0 items-center gap-0.5 rounded-full bg-muted/75 p-0.5 @[320px]:inline-flex"
    >
      {(
        [
          ["overview", "Overview"],
          ["both", "Prices + News"],
          ["news", "News"],
        ] as const
      ).map(([m, label]) => (
        <button
          key={m}
          type="button"
          aria-pressed={mode === m}
          className={cn(
            "rounded-full px-2 py-0.5 font-mono text-[10px] font-medium leading-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            mode === m ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground",
          )}
          onClick={() => pickFinMode(m)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
