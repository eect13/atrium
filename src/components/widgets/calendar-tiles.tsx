"use client";

/**
 * Calendar widget: unified Gestalt design across Dashboard and Detached Desktop Float.
 * - Identical top navigation spine across Auto / 1-Day / Week / Month (period anchor left,
 *   hover-revealed D/W/M + ‹ Today › micro-pill right; zero idle clutter).
 * - Live "Now" hairline, category left accent bars, and dimmed past events in the agenda.
 * - Multi-dot category indicators (up to 3 colored dots) on Week strip & Month grid cells.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { openInAtrium } from "@/lib/desktop/open-in-atrium";
import { connectGoogle, defaultEventTarget, hiddenIcsSources, queueGoogleWrite, useCalAccounts, writableGoogleCalendars } from "@/lib/calendar/accounts";
import { CAL_STEP_EVENT, CAL_TODAY_EVENT } from "@/components/floats/widget-bar-controls";
import { eventCatTagStyle } from "@/lib/calendar/event-cats";
import { parseWhen } from "@/lib/calendar/parse-when";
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
  uid,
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
    <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground" role="status">
      <span aria-hidden className="size-1.5 rounded-full bg-destructive" />
      <span>{text} ·</span>
      <button
        type="button"
        data-no-drag
        className="inline-flex min-h-9 items-center text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => void connectGoogle({ loginHint: email ?? undefined }).catch(() => toast("Couldn't start Google sign-in"))}
      >
        Reconnect
      </button>
    </p>
  );
}

type CatDot = { cat: string; color?: string };

export function CalendarTiles() {
  const events = useAtrium((s) => s.events);
  const gcalOff = useAtrium((s) => s.gcalOff);
  const gcalCals = useAtrium((s) => s.gcalCals);
  const icsSources = useCalAccounts((s) => s.icsSources);
  const stored = useMemo(() => {
    const hiddenIcs = hiddenIcsSources(icsSources);
    return visibleCalEvents(events, gcalOff, mineCalId(gcalCals)).filter(
      (e) => e.source !== "ics" || !e.srcId || !hiddenIcs.has(e.srcId),
    );
  }, [events, gcalOff, gcalCals, icsSources]);
  const cats = useAtrium((s) => s.eventCats);
  const addEvent = useAtrium((s) => s.addEvent);
  const compact = useAtrium((s) => widgetLook(s.dashPrefs).compact);
  const opts = useAtrium(useShallow((s) => widgetOpts(s.dashPrefs, "calendar")));
  const mode: CalendarWidgetMode = opts.mode ?? "auto";
  const showSchedule = opts.showSchedule !== false;
  const showAccent = opts.accentDots !== false;
  const isPureDayPlaque = (mode === "day" || mode === "auto") && !showSchedule;
  const [draft, setDraft] = useState("");

  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout> | null = null;
    let interval: ReturnType<typeof setInterval> | null = null;
    const stop = () => {
      if (timeout !== null) {
        clearTimeout(timeout);
        timeout = null;
      }
      if (interval !== null) {
        clearInterval(interval);
        interval = null;
      }
    };
    const start = () => {
      stop();
      setNow(new Date());
      const msToNextMin = 60_000 - (Date.now() % 60_000) + 25;
      timeout = setTimeout(() => {
        setNow(new Date());
        interval = setInterval(() => setNow(new Date()), 60_000);
      }, msToNextMin);
    };
    const onVis = () => {
      if (document.visibilityState === "hidden") stop();
      else start();
    };
    if (document.visibilityState !== "hidden") start();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);
  const today = isoDate(now);
  const [selectedDay, setSelectedDay] = useState<string>(today);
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
  const tomorrow = useMemo(() => isoDate(addDays(manilaAt(today, 12), 1)), [today]);
  const upcomingEvents = useMemo(() => {
    if (!isSelectedToday || dayAgenda.length > 0) return [];
    const from = addDays(manilaAt(today, 0), 1);
    const to = addDays(manilaAt(today, 0), 15);
    const seen = new Set<string>();
    return expandEvents(stored, from, to)
      .filter((e) => {
        const key = isoDate(new Date(e.start));
        return key > today;
      })
      .toSorted((a, b) => a.start.localeCompare(b.start))
      .filter((e) => {
        const dedupeKey = `${e.id}-${e.start}`;
        if (seen.has(dedupeKey)) return false;
        seen.add(dedupeKey);
        return true;
      })
      .slice(0, 3);
  }, [isSelectedToday, dayAgenda.length, stored, today]);

  /** Map day ISO → up to 3 distinct category dots (Fantastical / TickTick multi-dot rhythm). */
  const dotsByDay = useMemo(() => {
    const map = new Map<string, CatDot[]>();
    const collect = (d: Date, key: string) => {
      if (map.has(key)) return;
      const seen = new Set<string>();
      const dots: CatDot[] = [];
      for (const e of painted) {
        if (!eventCoversDay(e, d)) continue;
        const k = `${e.cat}:${e.color ?? ""}`;
        if (seen.has(k)) continue;
        seen.add(k);
        dots.push({ cat: e.cat, color: e.color });
        if (dots.length >= 3) break;
      }
      if (dots.length) map.set(key, dots);
    };
    for (const c of cells) collect(c.date, isoDate(c.date));
    for (const w of weekDays) collect(w.date, w.key);
    return map;
  }, [cells, weekDays, painted]);

  const open = (key: string, calMode: "day" | "week" | "month" = "day") => {
    const st = useAtrium.getState();
    st.setCalMode(calMode);
    st.setCalCursor(key);
    void openInAtrium("calendar", st.setView);
  };

  function step(dir: -1 | 1) {
    if (mode === "month" || mode === "auto") {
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

  const stepRef = useRef(step);
  stepRef.current = step;
  const todayRef = useRef(today);
  todayRef.current = today;

  useEffect(() => {
    const onStep = (e: Event) => {
      const dir = (e as CustomEvent<number>).detail === -1 ? -1 : 1;
      stepRef.current(dir);
    };
    const onToday = () => setSelectedDay(todayRef.current);
    window.addEventListener(CAL_STEP_EVENT, onStep);
    window.addEventListener(CAL_TODAY_EVENT, onToday);
    return () => {
      window.removeEventListener(CAL_STEP_EVENT, onStep);
      window.removeEventListener(CAL_TODAY_EVENT, onToday);
    };
  }, []);

  const nowMs = now.getTime();

  const dayList = (max = AGENDA_MAX) => {
    const sliced = dayAgenda.slice(0, max);
    const nowIdx = isSelectedToday
      ? sliced.findIndex((e) => !isAllDayEvent(e) && Date.parse(e.start) > nowMs)
      : -1;
    const hasPastBeforeNow =
      isSelectedToday &&
      nowIdx > 0 &&
      sliced.slice(0, nowIdx).some((e) => !isAllDayEvent(e) && Date.parse(e.end || e.start) <= nowMs);

    return (
      <ul aria-label={isSelectedToday ? "Today" : selectedDay} className="min-w-0 space-y-0.5">
        {next ? (
          <li className="mb-1 flex items-center gap-1.5 rounded-md bg-muted/45 px-2 py-1 text-[11px] text-muted-foreground">
            <span className="font-mono text-[10px] uppercase tracking-[0.1em]">Next</span>
            <span className="truncate font-medium text-foreground">{next.title}</span>
            <span className="ml-auto shrink-0 font-mono tabular-nums text-[10px]">
              {countdownLabel(minutesUntil(next.start, now))}
            </span>
          </li>
        ) : null}
        {sliced.map((e, i) => {
          const allDay = isAllDayEvent(e);
          const isPast = isSelectedToday && !allDay && Date.parse(e.end || e.start) < nowMs;
          const showNowLine = hasPastBeforeNow && i === nowIdx;
          return (
            <li key={`${e.id}-${e.start}`}>
              {showNowLine ? (
                <div className="my-1 flex items-center gap-1.5" aria-hidden>
                  <span
                    className={cn(
                      "font-mono text-[9px] font-medium uppercase tracking-[0.12em]",
                      showAccent ? "text-[var(--today-accent)]" : "text-muted-foreground",
                    )}
                  >
                    Now
                  </span>
                  <span className={cn("h-px flex-1", showAccent ? "bg-[var(--today-accent)]/50" : "bg-border")} />
                </div>
              ) : null}
              <button
                type="button"
                data-no-drag
                className={cn(
                  "group flex min-h-9 w-full min-w-0 items-center gap-2 rounded-md px-1.5 py-1 text-left text-[13px] leading-[1.4] transition-colors hover:bg-muted/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isPast && "opacity-50",
                )}
                onClick={() => open(selectedDay, "day")}
              >
                <span
                  aria-hidden
                  className={cn("h-4 w-[3px] shrink-0 rounded-full", !showAccent && "bg-foreground/35")}
                  style={showAccent ? { ...eventCatTagStyle(cats, e.cat, e.color), background: "var(--tag-bg)" } : undefined}
                />
                <span className="w-14 shrink-0 whitespace-nowrap font-mono text-[11px] tabular-nums text-muted-foreground">
                  {allDay ? "ALL DAY" : fmtTime(e.start)}
                </span>
                <span className="min-w-0 flex-1 truncate font-normal text-foreground group-hover:underline">
                  {e.title}
                </span>
              </button>
            </li>
          );
        })}
        {dayAgenda.length > max ? (
          <li className="px-1.5 pt-1">
            <button
              type="button"
              data-no-drag
              className="font-mono text-[11px] tabular-nums text-muted-foreground hover:text-foreground"
              onClick={() => open(selectedDay, "day")}
            >
              +{dayAgenda.length - max} more
            </button>
          </li>
        ) : null}
        {!dayAgenda.length ? (
          isSelectedToday && upcomingEvents.length > 0 ? (
            <li className="space-y-1 pt-1">
              <div className={cn("flex items-center gap-2 px-1.5 font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground", opts.align !== "left" && "justify-center")}>
                <span>{"Nothing today"}</span>
                <span aria-hidden>·</span>
                <span className="text-foreground/75">Coming up next</span>
              </div>
              <ul aria-label="Coming up next" className="space-y-0.5">
                {upcomingEvents.map((e) => {
                  const allDay = isAllDayEvent(e);
                  const dayKey = isoDate(new Date(e.start));
                  const dayLabel =
                    dayKey === tomorrow
                      ? "Tomorrow"
                      : manilaAt(dayKey, 12).toLocaleDateString(z.locale, {
                          weekday: "short",
                          day: "numeric",
                          timeZone: z.tz,
                        });
                  return (
                    <li key={`${e.id}-${e.start}`}>
                      <button
                        type="button"
                        data-no-drag
                        className="group flex min-h-9 w-full min-w-0 items-center gap-2 rounded-md px-1.5 py-1 text-left text-[13px] leading-[1.4] transition-colors hover:bg-muted/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={() => open(dayKey, "day")}
                      >
                        <span
                          aria-hidden
                          className={cn("h-4 w-[3px] shrink-0 rounded-full", !showAccent && "bg-foreground/35")}
                          style={showAccent ? { ...eventCatTagStyle(cats, e.cat, e.color), background: "var(--tag-bg)" } : undefined}
                        />
                        <span className="w-16 shrink-0 truncate font-mono text-[10px] tabular-nums text-muted-foreground">
                          {dayLabel}
                        </span>
                        <span className="w-14 shrink-0 whitespace-nowrap font-mono text-[11px] tabular-nums text-muted-foreground">
                          {allDay ? "ALL DAY" : fmtTime(e.start)}
                        </span>
                        <span className="min-w-0 flex-1 truncate font-normal text-foreground group-hover:underline">
                          {e.title}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </li>
          ) : (
            <li className={cn("py-3 text-[13px] text-muted-foreground", opts.align !== "left" && "text-center")}>
              {isSelectedToday ? "Nothing today" : "Nothing scheduled"}
            </li>
          )
        ) : null}
      </ul>
    );
  };

  const renderDots = (key: string, inverted: boolean) => {
    if (!showAccent) return null;
    const dots = dotsByDay.get(key);
    if (!dots?.length) return null;
    return (
      <span aria-hidden className="pointer-events-none flex items-center justify-center gap-0.5">
        {dots.map((d, idx) => (
          <span
            key={idx}
            className="size-1 rounded-full"
            style={
              inverted
                ? { background: "currentColor", opacity: 0.7 }
                : { ...eventCatTagStyle(cats, d.cat, d.color), background: "var(--tag-bg)" }
            }
          />
        ))}
      </span>
    );
  };

  const monthGrid = (className?: string, tight = false) => (
    <div role="grid" aria-label={monthName(cursor)} className={className}>
      <div role="row" className="grid grid-cols-7 text-center font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
        {DAYS_SHORT.map((d, i) => (
          <span key={i} role="columnheader" aria-label={DAYS[i]} className="pb-1">
            {d}
          </span>
        ))}
      </div>
      <div className={cn("grid grid-cols-7 text-center text-xs tabular-nums", tight ? "gap-y-0.5" : "gap-y-1")}>
        {/* Card 228 B10: gridcells live in rows (a week each); rows are display:contents so the 7-col grid is unchanged. */}
        {Array.from({ length: Math.ceil(cells.length / 7) }, (_, w) => (
          <div key={w} role="row" className="contents">
            {cells.slice(w * 7, w * 7 + 7).map((c) => {
              const key = isoDate(c.date);
              const isToday = key === today;
              const isSel = key === selectedDay;
              const hasDots = showAccent && dotsByDay.has(key);
              return (
                <button
                  key={key}
                  type="button"
                  role="gridcell"
                  data-no-drag
                  aria-current={isToday ? "date" : undefined}
                  aria-pressed={isSel}
                  aria-label={`${c.day}${hasDots ? ", has events" : ""}`}
                  className={cn(
                    "relative mx-auto flex flex-col items-center justify-center rounded-full font-mono text-[11px] tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    tight || compact ? "size-6" : "size-7",
                    c.out && "text-muted-foreground opacity-45",
                    isToday
                      ? "bg-foreground font-semibold text-background"
                      : isSel
                        ? "bg-muted font-semibold text-foreground ring-1 ring-ring"
                        : "hover:bg-muted/70",
                  )}
                  onClick={() => setSelectedDay(key)}
                  onDoubleClick={() => open(key, "day")}
                >
                  <span className="leading-none">{c.day}</span>
                  {hasDots ? <span className="mt-0.5 flex">{renderDots(key, isToday)}</span> : null}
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
    mode === "month" || mode === "auto"
      ? monthName(cursor)
      : mode === "week"
        ? `${weekDays[0]!.date.toLocaleDateString(z.locale, { month: "short", day: "numeric", timeZone: z.tz })} – ${weekDays[6]!.date.toLocaleDateString(z.locale, { month: "short", day: "numeric", timeZone: z.tz })}`
        : cursor.toLocaleDateString(z.locale, { weekday: "short", month: "short", day: "numeric", timeZone: z.tz });

  /** Clean single-line period anchor (D/W/M/List/‹› controls now live inside TitleBar's dedicated autohide bar).
   *  In pure Today plaque mode (no events), omit the redundant anchor completely for a pure centered plaque. */
  const topSpine = isPureDayPlaque ? null : (
    <div
      className={cn(
        "flex shrink-0 items-center gap-2",
        compact ? "mb-1" : "mb-1 @[240px]:mb-2",
        opts.align === "center" ? "justify-center" : "justify-between",
      )}
    >
      <button
        type="button"
        data-no-drag
        className="flex min-w-0 items-center gap-1.5 text-left hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => open(selectedDay, mode === "auto" ? "month" : mode)}
      >
        <span className="truncate font-mono text-[11px] font-medium uppercase tracking-[0.1em] text-foreground/85 tabular-nums">
          {rangeLabel}
        </span>
        {isSelectedToday ? null : (
          <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground">
            · {cursor.toLocaleDateString(z.locale, { month: "short", day: "numeric", timeZone: z.tz })}
          </span>
        )}
      </button>
      {!isSelectedToday ? (
        <button
          type="button"
          data-no-drag
          className="shrink-0 rounded-full bg-muted/65 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.06em] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => setSelectedDay(today)}
        >
          Today
        </button>
      ) : null}
    </div>
  );

  function submitQuickEvent(e: React.FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    const anchor = isSelectedToday ? now : manilaAt(selectedDay, 8);
    const parsed = parseWhen(text, anchor);
    const target = features.googleCalendar ? defaultEventTarget(writableGoogleCalendars()) : "local";
    const created =
      target !== "local"
        ? {
            id: uid(),
            title: parsed.title,
            start: parsed.start,
            end: parsed.end,
            cat: cats[0]?.id ?? "work",
            loc: "",
            source: "google" as const,
            calId: target,
          }
        : {
            id: uid(),
            title: parsed.title,
            start: parsed.start,
            end: parsed.end,
            cat: cats[0]?.id ?? "work",
            loc: "",
            source: "local" as const,
          };
    addEvent(created);
    if (created.source === "google") void queueGoogleWrite("create", created);
    setDraft("");
    toast(`Added "${parsed.title}"`);
  }

  const quickCapture = (
    <form
      onSubmit={submitQuickEvent}
      data-no-drag
      className={cn(
        "flex shrink-0 items-center gap-1.5 border-t border-border/45",
        compact ? "mt-1 pt-1" : "mt-1 pt-1 @[240px]:mt-2 @[240px]:pt-1.5",
      )}
    >
      <Plus className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      <input
        type="text"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder={isSelectedToday ? "Add event… (e.g. Lunch 1pm)" : `Add event on ${selectedDay}…`}
        aria-label="Quick add event"
        className="h-7 min-w-0 flex-1 bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
      />
      {draft.trim() ? (
        <button
          type="submit"
          className="rounded px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-foreground hover:bg-muted"
        >
          Add
        </button>
      ) : null}
    </form>
  );

  return (
    <div className="@container relative flex h-full min-h-0 flex-col justify-between">
      {topSpine}
      <div className="scroll-auto flex min-h-0 flex-1 flex-col">
        {isPureDayPlaque ? (
          /* Pure sculptural Today desk plaque (optically dead-centered via transform without breaking my-auto) */
          <div className="my-auto -translate-y-1.5 flex flex-col items-center py-1 text-center">
            <button
              type="button"
              data-no-drag
              className="flex flex-col items-center rounded-xl px-5 py-1.5 text-center transition-opacity hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={`${isSelectedToday ? "Today, " : ""}${DAYS[cp.weekdayIndex]} ${cp.day} ${monthName(cursor)}. Open calendar`}
              onClick={() => open(selectedDay, "day")}
            >
              <span className="font-mono text-[11px] font-medium uppercase tracking-[0.2em] text-muted-foreground">
                {MONTHS[cp.month - 1]} {cp.year}
              </span>
              <span className="mt-1 text-[72px] font-normal leading-[0.95] tracking-tighter tabular-nums @[280px]:text-[92px]">
                {cp.day}
              </span>
              <span className="mt-2 font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
                {DAYS[cp.weekdayIndex]}
              </span>
            </button>
          </div>
        ) : mode === "day" ? (
          /* Big Day hero + today's live timeline agenda */
          <div
            className={cn(
              "flex min-h-0 flex-1 flex-col items-center justify-center gap-2",
              opts.align === "center"
                ? "@[240px]:justify-center"
                : "@[240px]:flex-row @[240px]:items-stretch @[240px]:justify-start @[240px]:gap-4",
            )}
          >
            <button
              type="button"
              data-no-drag
              className="my-auto flex w-20 shrink-0 flex-col items-center justify-center rounded-md py-1 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring @[260px]:w-28"
              aria-label={`${isSelectedToday ? "Today, " : ""}${DAYS[cp.weekdayIndex]} ${cp.day} ${monthName(cursor)}. Open calendar`}
              onClick={() => open(selectedDay, "day")}
            >
              <span className="font-mono text-[10px] font-medium tracking-[0.16em] text-muted-foreground">
                {MONTHS[cp.month - 1]}
              </span>
              <span
                className={cn(
                  "font-normal leading-none tracking-tighter tabular-nums",
                  compact ? "text-[34px] @[260px]:text-[40px]" : "text-[54px] @[260px]:text-[74px]",
                )}
              >
                {cp.day}
              </span>
              <span className={cn("font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground", compact ? "mt-0.5" : "mt-1.5")}>
                {DAYS[cp.weekdayIndex]}
              </span>
            </button>
            <div
              className={cn(
                "scroll-auto min-h-0 w-full min-w-0 flex-1 border-t border-border/45 pt-2",
                opts.align !== "center" && "@[240px]:w-auto @[240px]:border-l @[240px]:border-t-0 @[240px]:pl-4 @[240px]:pt-0",
              )}
            >
              {dayList(8)}
            </div>
          </div>
        ) : mode === "week" ? (
          <div className="flex min-h-0 flex-1 flex-col gap-2">
            <div className={cn("grid shrink-0 grid-cols-7 gap-1 border-y border-border/45 text-center", compact ? "py-1" : "py-1.5", !showSchedule && "my-auto")} role="group" aria-label="Week days">
              {weekDays.map((w, i) => {
                const isToday = w.key === today;
                const isSel = w.key === selectedDay;
                const hasDots = showAccent && dotsByDay.has(w.key);
                return (
                  <button
                    key={w.key}
                    type="button"
                    data-no-drag
                    aria-current={isToday ? "date" : undefined}
                    aria-pressed={isSel}
                    aria-label={`${DAYS[i]} ${w.day}${hasDots ? ", has events" : ""}`}
                    className={cn(
                      "relative flex min-h-11 flex-col items-center justify-center rounded-lg py-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      isToday
                        ? "bg-foreground text-background"
                        : isSel
                          ? "bg-muted text-foreground ring-1 ring-ring"
                          : "hover:bg-muted/70",
                    )}
                    onClick={() => setSelectedDay(w.key)}
                  >
                    <span className={cn("font-mono text-[10px]", isToday ? "text-background/75" : "text-muted-foreground")}>
                      {DAYS_SHORT[i]}
                    </span>
                    <span className="font-mono text-xs font-semibold tabular-nums">{w.day}</span>
                    {showAccent ? <span className="mt-0.5 flex h-1 items-center">{renderDots(w.key, isToday)}</span> : null}
                  </button>
                );
              })}
            </div>
            {showSchedule ? <div className="min-h-0 flex-1 overflow-y-auto">{dayList(5)}</div> : null}
          </div>
        ) : mode === "month" ? (
          showSchedule ? (
            <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto @[460px]:grid @[460px]:grid-cols-[minmax(0,13.5rem)_minmax(0,1fr)] @[460px]:items-start @[460px]:gap-4 @[460px]:space-y-0">
              {monthGrid("w-full", true)}
              <div className="min-w-0 border-t border-border/45 pt-2 @[460px]:border-l @[460px]:border-t-0 @[460px]:pl-4 @[460px]:pt-0">
                {dayList(4)}
              </div>
            </div>
          ) : (
            <div className="my-auto flex justify-center py-0.5">
              {monthGrid("w-full max-w-[260px]", false)}
            </div>
          )
        ) : (
          /* Auto responsive ladder: S centered date tile · M tile + agenda · L adds multi-dot mini month */
          <div
            className={cn(
              "flex min-h-0 flex-1 gap-4",
              opts.align === "center"
                ? "items-center justify-center"
                : opts.align === "left"
                  ? "items-stretch justify-start"
                  : "items-center justify-center @[240px]:items-stretch @[240px]:justify-start",
            )}
          >
            <button
              type="button"
              data-no-drag
              className="my-auto flex w-20 shrink-0 flex-col items-center justify-center rounded-md py-0 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring @[240px]:w-24 @[240px]:py-0.5"
              aria-label={`${isSelectedToday ? "Today, " : ""}${DAYS[cp.weekdayIndex]} ${cp.day} ${monthName(cursor)}. Open calendar`}
              onClick={() => open(selectedDay, "day")}
            >
              <span className="font-mono text-[10px] font-medium tracking-[0.14em] text-muted-foreground">
                {MONTHS[cp.month - 1]}
              </span>
              <span
                className={cn(
                  "font-normal leading-none tracking-tighter tabular-nums",
                  compact ? "text-[34px] @[240px]:text-[40px]" : "text-[44px] @[240px]:text-[68px]",
                )}
              >
                {cp.day}
              </span>
              <span className={cn("font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground", compact ? "mt-0.5" : "mt-0.5 @[240px]:mt-1")}>
                {DAYS[cp.weekdayIndex]}
              </span>
            </button>
            <div
              className={cn(
                "scroll-auto min-h-0 min-w-0 flex-1 border-l border-border/45 pl-4",
                compact ? "hidden @[260px]:block" : "hidden @[240px]:block",
              )}
            >
              {dayList(compact ? 3 : 4)}
            </div>
            {monthGrid(
              cn("w-48 shrink-0 self-center border-l border-border/45 pl-4", compact ? "hidden" : "hidden @[520px]:block"),
              true,
            )}
          </div>
        )}
        <GoogleReconnectLine />
        {opts.helper ? (
          <button
            type="button"
            data-no-drag
            className="mt-1 inline-flex min-h-8 shrink-0 items-center self-start rounded-sm px-1 text-xs text-muted-foreground hover:text-foreground"
            onClick={() => open(selectedDay, mode === "auto" ? "month" : mode)}
          >
            Full calendar
          </button>
        ) : null}
      </div>
      {showSchedule ? quickCapture : null}
    </div>
  );
}
