"use client";

/**
 * Calendar widget: unified across Dashboard and Desktop Float.
 * Supports persisted Auto / Day / Week / Month view toggle + prev/next/today stepping.
 */
import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { openInAtrium } from "@/lib/desktop/open-in-atrium";
import { connectGoogle, hiddenIcsSources, useCalAccounts } from "@/lib/calendar/accounts";
import { eventCatTagStyle } from "@/lib/calendar/event-cats";
import {
  addDays,
  deskZone,
  eventCoversDay,
  fmtTime,
  fromManila,
  isAllDayEvent,
  isoDate,
  manilaAt,
  manilaParts,
  monthCells,
  monthName,
} from "@/lib/core/format";
import { mineCalId, visibleCalEvents } from "@/lib/calendar/google-cal";
import { features } from "@/lib/core/features";
import { expandEvents } from "@/lib/calendar/repeat";
import { useAtrium } from "@/lib/state/store";
import { widgetLook, widgetOpts, type CalendarWidgetMode } from "@/lib/state/widget-prefs";
import { countdownLabel, minutesUntil, upNext } from "@/lib/calendar/day-summary";
import { cn } from "@/lib/core/utils";
import { toast } from "sonner";

const AGENDA_MAX = 5;
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const DAYS_SHORT = ["S", "M", "T", "W", "T", "F", "S"];

/** Reconnect line state: only expired/disconnected speak; offline and the last-sync time stay quiet. */
function reconnectLine(banner: string | null | undefined, at: string) {
  if (banner === "expired") return `Google sign-in expired · as of ${at}`;
  if (banner === "disconnected") return `Google disconnected · as of ${at}`;
  return null;
}

export function GoogleReconnectLine() {
  const { banner, lastSync, email } = useCalAccounts(useShallow((s) => ({ banner: s.banner, lastSync: s.lastSync, email: s.email })));
  const text = reconnectLine(banner, lastSync ? fmtTime(lastSync) : "—");
  // Card 235: Google Calendar off in this build → no reconnect line.
  if (!text || !features.googleCalendar) return null;
  return (
    <p className="mt-2 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground" role="status">
      <span aria-hidden className="size-1.5 rounded-full bg-destructive" />
      <span>{text} ·</span>
      <button
        type="button"
        data-no-drag
        className="inline-flex min-h-11 items-center text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => void connectGoogle({ loginHint: email ?? undefined }).catch(() => toast("Couldn't start Google sign-in"))}
      >
        Reconnect
      </button>
    </p>
  );
}

export function CalendarTiles() {
  const events = useAtrium((s) => s.events);
  const gcalOff = useAtrium((s) => s.gcalOff);
  const gcalCals = useAtrium((s) => s.gcalCals);
  const setWidgetOpt = useAtrium((s) => s.setWidgetOpt);
  const icsSources = useCalAccounts((s) => s.icsSources);
  const stored = useMemo(() => {
    const hiddenIcs = hiddenIcsSources(icsSources);
    return visibleCalEvents(events, gcalOff, mineCalId(gcalCals)).filter(
      (e) => e.source !== "ics" || !e.srcId || !hiddenIcs.has(e.srcId),
    );
  }, [events, gcalOff, gcalCals, icsSources]);
  const cats = useAtrium((s) => s.eventCats);
  const compact = useAtrium((s) => widgetLook(s.dashPrefs).compact);
  const opts = useAtrium(useShallow((s) => widgetOpts(s.dashPrefs, "calendar")));
  const mode: CalendarWidgetMode = opts.mode ?? "auto";

  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  const today = isoDate(now);
  const [selectedDay, setSelectedDay] = useState<string>(today);
  // Keep selectedDay aligned when date rolls over and user was still on the previous today
  const [prevToday, setPrevToday] = useState(today);
  if (today !== prevToday) {
    if (selectedDay === prevToday) setSelectedDay(today);
    setPrevToday(today);
  }

  const cursor = useMemo(() => manilaAt(selectedDay, 12), [selectedDay]);
  const cp = manilaParts(cursor);
  const isSelectedToday = selectedDay === today;

  const cells = useMemo(() => monthCells(cursor), [cursor]);
  const weekDays = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => {
      const d = fromManila(cp.year, cp.month, cp.day - cp.weekdayIndex + i, 12);
      return { date: d, key: isoDate(d), day: manilaParts(d).day };
    });
  }, [cp.year, cp.month, cp.day, cp.weekdayIndex]);

  const spanFrom = useMemo(() => {
    const firstCell = manilaAt(isoDate(cells[0]!.date), 0);
    const firstWeek = manilaAt(weekDays[0]!.key, 0);
    return firstCell.getTime() < firstWeek.getTime() ? firstCell : firstWeek;
  }, [cells, weekDays]);

  const spanTo = useMemo(() => {
    const lastCell = addDays(manilaAt(isoDate(cells[cells.length - 1]!.date), 0), 1);
    const lastWeek = addDays(manilaAt(weekDays[6]!.key, 0), 1);
    return lastCell.getTime() > lastWeek.getTime() ? lastCell : lastWeek;
  }, [cells, weekDays]);

  const painted = useMemo(() => expandEvents(stored, spanFrom, spanTo), [stored, spanFrom, spanTo]);
  const dayAgenda = useMemo(
    () => painted.filter((e) => eventCoversDay(e, selectedDay)).toSorted((a, b) => a.start.localeCompare(b.start)),
    [painted, selectedDay],
  );
  const next = opts.upNext && isSelectedToday ? upNext(dayAgenda, today, now) : null;
  const busy = useMemo(() => {
    const set = new Set<string>();
    for (const c of cells) {
      if (painted.some((e) => eventCoversDay(e, c.date))) set.add(isoDate(c.date));
    }
    for (const w of weekDays) {
      if (painted.some((e) => eventCoversDay(e, w.date))) set.add(w.key);
    }
    return set;
  }, [cells, weekDays, painted]);

  const open = (key: string, calMode: "day" | "week" | "month" = "day") => {
    const st = useAtrium.getState();
    st.setCalMode(calMode);
    st.setCalCursor(key);
    void openInAtrium("calendar", st.setView);
  };

  function step(dir: -1 | 1) {
    if (mode === "month") {
      const nextMonth = fromManila(cp.year, cp.month + dir, 1, 12);
      setSelectedDay(isoDate(nextMonth));
      return;
    }
    if (mode === "week") {
      setSelectedDay(isoDate(addDays(cursor, dir * 7)));
      return;
    }
    setSelectedDay(isoDate(addDays(cursor, dir)));
  }

  const dayList = (max = AGENDA_MAX) => (
    <ul aria-label={isSelectedToday ? "Today" : selectedDay} className="min-w-0 divide-y divide-border/50">
      {next ? (
        <li className="pb-1.5 text-xs text-muted-foreground">
          <span className="truncate block">
            Next · <span className="font-medium text-foreground">{next.title}</span> · in {countdownLabel(minutesUntil(next.start, now))}
          </span>
        </li>
      ) : null}
      {dayAgenda.slice(0, max).map((e) => (
        <li key={`${e.id}-${e.start}`}>
          <button
            type="button"
            data-no-drag
            className="flex min-h-10 w-full min-w-0 items-center gap-2 py-1 text-left text-sm hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => open(selectedDay, "day")}
          >
            <span aria-hidden className="h-4 w-1 shrink-0 rounded-full" style={{ ...eventCatTagStyle(cats, e.cat, e.color), background: "var(--tag-bg)" }} />
            <span className="w-16 shrink-0 whitespace-nowrap font-mono text-xs tabular-nums text-muted-foreground">
              {isAllDayEvent(e) ? "All day" : fmtTime(e.start)}
            </span>
            <span className="min-w-0 truncate">{e.title}</span>
          </button>
        </li>
      ))}
      {dayAgenda.length > max ? (
        <li className="pt-1.5">
          <button
            type="button"
            data-no-drag
            className="text-xs text-muted-foreground hover:text-foreground"
            onClick={() => open(selectedDay, "day")}
          >
            +{dayAgenda.length - max} more
          </button>
        </li>
      ) : null}
      {!dayAgenda.length ? (
        <li className="py-2 text-sm text-muted-foreground">
          {isSelectedToday ? "Nothing today" : "Nothing scheduled"}
        </li>
      ) : null}
    </ul>
  );

  const monthGrid = (className?: string) => (
    <div role="grid" aria-label={monthName(cursor)} className={className}>
      <div role="row" className="grid grid-cols-7 text-center text-[0.65rem] text-muted-foreground">
        {DAYS_SHORT.map((d, i) => (
          <span key={i} role="columnheader" aria-label={DAYS[i]}>
            {d}
          </span>
        ))}
      </div>
      <div className="mt-0.5 grid grid-cols-7 text-center text-xs tabular-nums">
        {/* Card 228 B10: gridcells live in rows (a week each); rows are display:contents so the 7-col grid is unchanged. */}
        {Array.from({ length: Math.ceil(cells.length / 7) }, (_, w) => (
          <div key={w} role="row" className="contents">
            {cells.slice(w * 7, w * 7 + 7).map((c) => {
              const key = isoDate(c.date);
              const isToday = key === today;
              const isSel = key === selectedDay;
              return (
                <button
                  key={key}
                  type="button"
                  role="gridcell"
                  data-no-drag
                  aria-current={isToday ? "date" : undefined}
                  aria-pressed={isSel}
                  aria-label={`${c.day}${busy.has(key) ? ", has events" : ""}`}
                  className={cn(
                    "relative mx-auto flex size-8 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    c.out && "text-muted-foreground",
                    isToday
                      ? "bg-foreground font-semibold text-background"
                      : isSel
                        ? "bg-muted font-semibold text-foreground ring-1 ring-ring"
                        : "hover:bg-muted",
                  )}
                  onClick={() => {
                    if (mode === "auto") open(key, "day");
                    else setSelectedDay(key);
                  }}
                >
                  {c.day}
                  {busy.has(key) && !isToday ? <span aria-hidden className="absolute bottom-0.5 size-1 rounded-full bg-muted-foreground" /> : null}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );

  const z = deskZone();
  const rangeLabel =
    mode === "month"
      ? monthName(cursor)
      : mode === "week"
        ? `${weekDays[0]!.date.toLocaleDateString(z.locale, { month: "short", day: "numeric", timeZone: z.tz })} – ${weekDays[6]!.date.toLocaleDateString(z.locale, { month: "short", day: "numeric", timeZone: z.tz })}`
        : cursor.toLocaleDateString(z.locale, { weekday: "short", month: "short", day: "numeric", timeZone: z.tz });

  return (
    <div className="@container">
      {/* Compact mode switcher (Day / Week / Month) + date stepping */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2" data-no-drag>
        <div role="radiogroup" aria-label="Calendar widget view" className="inline-flex rounded-lg bg-muted p-0.5">
          {(
            [
              ["day", "Day"],
              ["week", "Week"],
              ["month", "Month"],
            ] as const
          ).map(([m, label]) => {
            const active = mode === m;
            return (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={active}
                className={cn(
                  "min-h-8 rounded-md px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                )}
                onClick={() => setWidgetOpt("calendar", "mode", active ? "auto" : m)}
              >
                {label}
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-0.5">
          {!isSelectedToday ? (
            <button
              type="button"
              className="min-h-8 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => setSelectedDay(today)}
            >
              Today
            </button>
          ) : null}
          <button
            type="button"
            aria-label={`Previous ${mode === "auto" ? "day" : mode}`}
            className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => step(-1)}
          >
            <ChevronLeft className="size-4" aria-hidden />
          </button>
          <button
            type="button"
            aria-label={`Next ${mode === "auto" ? "day" : mode}`}
            className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => step(1)}
          >
            <ChevronRight className="size-4" aria-hidden />
          </button>
        </div>
      </div>

      {mode === "day" ? (
        <div className="space-y-2">
          <button
            type="button"
            data-no-drag
            className="flex items-baseline gap-2 text-left hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => open(selectedDay, "day")}
          >
            <span className="font-display text-lg font-medium tracking-tight">{rangeLabel}</span>
            {isSelectedToday ? <span className="text-xs text-muted-foreground">Today</span> : null}
          </button>
          {dayList(6)}
        </div>
      ) : mode === "week" ? (
        <div className="space-y-3">
          <div className="flex items-baseline justify-between gap-2">
            <button
              type="button"
              data-no-drag
              className="text-xs font-medium text-muted-foreground hover:text-foreground"
              onClick={() => open(selectedDay, "week")}
            >
              {rangeLabel}
            </button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center" role="group" aria-label="Week days">
            {weekDays.map((w, i) => {
              const isToday = w.key === today;
              const isSel = w.key === selectedDay;
              return (
                <button
                  key={w.key}
                  type="button"
                  data-no-drag
                  aria-current={isToday ? "date" : undefined}
                  aria-pressed={isSel}
                  aria-label={`${DAYS[i]} ${w.day}${busy.has(w.key) ? ", has events" : ""}`}
                  className={cn(
                    "relative flex min-h-12 flex-col items-center justify-center rounded-lg py-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    isToday
                      ? "bg-foreground text-background"
                      : isSel
                        ? "bg-muted text-foreground ring-1 ring-ring"
                        : "hover:bg-muted",
                  )}
                  onClick={() => setSelectedDay(w.key)}
                >
                  <span className={cn("text-[10px]", isToday ? "text-background/75" : "text-muted-foreground")}>{DAYS_SHORT[i]}</span>
                  <span className="text-xs font-semibold tabular-nums">{w.day}</span>
                  {busy.has(w.key) && !isToday ? <span aria-hidden className="mt-0.5 size-1 rounded-full bg-muted-foreground" /> : null}
                </button>
              );
            })}
          </div>
          {dayList(4)}
        </div>
      ) : mode === "month" ? (
        <div className="space-y-3">
          <div className="flex items-baseline justify-between gap-2">
            <button
              type="button"
              data-no-drag
              className="text-xs font-medium text-muted-foreground hover:text-foreground"
              onClick={() => open(selectedDay, "month")}
            >
              {monthName(cursor)}
            </button>
            <button
              type="button"
              data-no-drag
              className="text-xs text-muted-foreground hover:text-foreground"
              onClick={() => open(selectedDay, "day")}
            >
              {cursor.toLocaleDateString(z.locale, { month: "short", day: "numeric", timeZone: z.tz })}
            </button>
          </div>
          {monthGrid("w-full")}
          <div className="border-t border-border/60 pt-2">{dayList(3)}</div>
        </div>
      ) : (
        /* Auto responsive ladder: S date tile · M tile + agenda · L adds mini month */
        <div className="flex items-start gap-4">
          <button
            type="button"
            data-no-drag
            className="flex w-24 shrink-0 flex-col items-center rounded-lg py-1 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={`${isSelectedToday ? "Today, " : ""}${DAYS[cp.weekdayIndex]} ${cp.day} ${monthName(cursor)}. Open calendar`}
            onClick={() => open(selectedDay, "day")}
          >
            <span className="text-xs font-medium tracking-wide text-muted-foreground">{MONTHS[cp.month - 1]}</span>
            <span className="text-[64px] font-semibold leading-none tabular-nums @[240px]:text-[88px]">{cp.day}</span>
            <span className="text-sm text-muted-foreground">{DAYS[cp.weekdayIndex]}</span>
          </button>
          <div className={cn("min-w-0 flex-1", compact ? "hidden @[520px]:block" : "hidden @[240px]:block")}>
            {dayList(AGENDA_MAX)}
          </div>
          {monthGrid(cn("w-56 shrink-0", compact ? "hidden" : "hidden @[520px]:block"))}
        </div>
      )}

      <GoogleReconnectLine />
      {opts.helper ? (
        <button
          type="button"
          data-no-drag
          className="mt-1 inline-flex min-h-11 items-center rounded-sm px-1 text-xs text-muted-foreground hover:text-foreground"
          onClick={() => open(selectedDay, mode === "auto" ? "month" : mode)}
        >
          Full calendar
        </button>
      ) : null}
    </div>
  );
}
