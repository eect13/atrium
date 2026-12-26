"use client";

import type { ComponentPropsWithoutRef } from "react";
import { ChevronLeft } from "lucide-react";
import { eventCatTagStyle } from "@/lib/calendar/event-cats";
import { type SpanSegment } from "@/lib/calendar/span-layout";
import { useAtrium } from "@/lib/state/store";
import { CalendarTiles } from "@/components/widgets/calendar-tiles";
import type { CalendarEvent, NewsItem, WidgetKind } from "@/lib/core/types";
import { cn } from "@/lib/core/utils";
import { WeatherBody } from "@/components/widgets/weather-widget";
import { QuoteBody } from "@/components/widgets/quote-widget";
import { FinancePeek, QuoteRow } from "@/components/widgets/finance-widget";
import { NotesPeek } from "@/components/widgets/notes-widget";
import { NewsPeek } from "@/components/widgets/news-widget";
import { ClockBody } from "@/components/widgets/clock-widget";
import { SystemBody } from "@/components/widgets/system-widget";

export { WeatherBody, QuoteBody, FinancePeek, QuoteRow, NotesPeek, NewsPeek, ClockBody, SystemBody };

type CatList = ReturnType<typeof useAtrium.getState>["eventCats"];


/**
 * One continuous bar per week-row segment (widget + full Calendar). True ends are
 * rounded and inset; squared ends run to the row edge, and a squared start shows ‹.
 * The keyline (primary-foreground) is invisible on card and keeps the bar ≥3:1 on a selected (primary) day.
 */
export function SpanBar({
  seg,
  cats,
  className,
  style,
  ...rest
}: { seg: SpanSegment<CalendarEvent>; cats: CatList } & ComponentPropsWithoutRef<"span">) {
  return (
    <span
      {...rest}
      className={cn("span-bar", seg.trueStart ? "span-bar-start" : "span-bar-cont", seg.trueEnd && "span-bar-end", className)}
      style={{ ...eventCatTagStyle(cats, seg.e.cat, seg.e.color), ...style }}
    >
      {seg.trueStart ? null : <ChevronLeft className="size-2.5 shrink-0" strokeWidth={3} aria-hidden="true" />}
      <span className="min-w-0 truncate">{seg.e.title}</span>
    </span>
  );
}

/** Mini-grid singles: solid pill bars + "+N" (counts come from the shared span layout cap). */




export function WidgetBody({
  kind,
  headlines,
  allHeadlines,
  newsLoading,
  newsError,
  newsMissed = [],
}: {
  kind: WidgetKind;
  headlines: NewsItem[];
  allHeadlines?: NewsItem[];
  newsLoading?: boolean;
  newsError?: boolean;
  newsMissed?: string[];
}) {
  if (kind === "weather") return <WeatherBody />;
  if (kind === "agenda" || kind === "calendar") return <CalendarTiles />;
  if (kind === "quote") return <QuoteBody variant="float" />;
  if (kind === "finance") return <FinancePeek />;
  if (kind === "clock") return <ClockBody />;
  if (kind === "system") return <SystemBody />;
  return <NewsPeek headlines={headlines} allHeadlines={allHeadlines} loading={newsLoading} error={newsError} missed={newsMissed} />;
}
