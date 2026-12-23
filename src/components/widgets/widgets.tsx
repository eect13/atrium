"use client";

import { requestFeedHook, SHELL_ACTIONS } from "@/lib/state/widget-menu";
import { useEffect, useMemo, useRef, useState, type ComponentPropsWithoutRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpRight,
  Bookmark,
  BookmarkCheck,
  Check,
  ChevronLeft,
  Copy,
  Eye,
  EyeOff,
  Pin,
  Plus,
  RefreshCw,
  Shuffle,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";
import {
  deskZone,
  inkOnPaper,
  isoMonth,
  maskedMoney,
  moneyShort,
  moneyQuote,
  NOTE_COLORS,
  noteTitle,
  pct,
  relativeDesk,
  uid,
} from "@/lib/core/format";
import { eventCatTagStyle } from "@/lib/calendar/event-cats";
import { type SpanSegment } from "@/lib/calendar/span-layout";
import { onExternalAnchorClick } from "@/lib/core/http";
import { formatBytes, liquidEffect, sumToHome, toHomeCcy } from "@/lib/finance/books";
import { useSystemStats } from "@/components/system/use-system-stats";
import { formatRate, formatTemp, loadTone, type LoadTone } from "@/lib/system/resources";
import { fetchWatchHeadlines, type RelatedStory } from "@/lib/finance/research";
import { displayLast } from "@/lib/finance/market-board";
import { sessionSpark, tapeSpark } from "@/lib/finance/sparks";
import { useAtrium } from "@/lib/state/store";
import {
  cityFromTz,
  clockChangeLabel,
  clockGreeting,
  clockList,
  differentCivilDay,
  formatOffsetVsLocal,
  formatZoneDate,
  formatZoneTime,
  nextClockChange,
  zoneHMS,
} from "@/lib/clock/clock";
import { extractNoteCheckItems, toggleNoteCheckItem } from "@/lib/notes/note-checks";
import { widgetLook, widgetOpts } from "@/lib/state/widget-prefs";
import { AnalogClock } from "@/components/clock/analog-clock";
import { CalendarTiles } from "@/components/widgets/calendar-tiles";
import { FEED_ALL, feedDigest, feedSummary, interestStock, withHub, withoutHub, type StockRef } from "@/lib/feed/feed";
import { picksFor, whyLine, withDismissed, withoutDismissed } from "@/lib/feed/topic-finder";
import { WATCH_CATALOG, type CalendarEvent, type NewsItem, type QuoteCcy, type WatchItem, type WidgetKind } from "@/lib/core/types";
import { cn } from "@/lib/core/utils";
import { WeatherGlance, useWeather } from "@/components/weather/weather-panel";
import { hasWeatherPin } from "@/lib/weather/weather";
import { useMarkets } from "@/components/finance/use-markets";
import { LOCAL_QUOTES, loadDeskQuotes, quoteFromStorageEvent, readQuoteSeed, readQuoteSession, writeQuoteSession } from "@/lib/quotes/quotes";
import { storyAge, storyDesk, tagStory } from "@/lib/feed/headline";
import { openInAtrium } from "@/lib/desktop/open-in-atrium";
import { regionOf } from "@/lib/core/region";
import { refreshWidgetData } from "@/lib/state/widget-refresh";
import { Spark } from "@/components/finance/spark";
import { Skeleton } from "@/components/ui/skeleton";
import { QuoteAttribution } from "@/components/quotes/quote-attribution";
import { resolvedStrokeColor, toSmoothPath } from "@/components/notes/note-ink";

export function WeatherBody() {
  const profile = useAtrium((s) => s.profile);
  const dashPrefs = useAtrium((s) => s.dashPrefs);
  const setView = useAtrium((s) => s.setView);
  const setWidgetOpt = useAtrium((s) => s.setWidgetOpt);
  const opts = widgetOpts(dashPrefs, "weather");
  const compact = widgetLook(dashPrefs).compact;
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const dayOf = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    let t: ReturnType<typeof setInterval> | null = null;
    const sync = () => {
      const next = new Date();
      setNow((prev) => (dayOf(prev) === dayOf(next) ? prev : next));
    };
    const stop = () => {
      if (t !== null) {
        clearInterval(t);
        t = null;
      }
    };
    const start = () => {
      stop();
      sync();
      t = setInterval(sync, 5 * 60_000);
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
  const z = deskZone();
  const weather = useWeather();
  const pinned = hasWeatherPin(profile);
  const centered = opts.align === "center";
  const autoCenter = opts.align === "auto";
  const headerTz = weather.data?.timezone || profile.tz?.trim() || z.tz;
  const cityLabel = profile.city.trim() || headerTz.split("/").pop()?.replace(/_/g, " ") || "";
  const shortCity = cityLabel.split(",")[0]?.trim() || cityLabel;
  let dateLabel: string;
  try {
    dateLabel = now.toLocaleDateString(z.locale, {
      weekday: "short",
      month: "short",
      day: "numeric",
      timeZone: headerTz,
    });
  } catch {
    dateLabel = now.toLocaleDateString(z.locale, {
      weekday: "short",
      month: "short",
      day: "numeric",
      timeZone: z.tz,
    });
  }
  return (
    <div className="@container flex h-full min-h-0 flex-col">
      <div className="my-auto flex flex-col @[220px]:my-0">
        {pinned ? (
          <div
            className={cn(
              "flex shrink-0 items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground",
              compact ? "mb-1.5" : "mb-2.5",
              centered && "justify-center text-center",
              autoCenter && "justify-center text-center @[220px]:justify-start @[220px]:text-left",
              !centered && !autoCenter && "justify-start",
            )}
          >
            {profile.city.trim() ? (
              <button
                type="button"
                data-no-drag
                title={cityLabel}
                className="truncate font-medium text-foreground/90 transition-colors hover:text-foreground hover:underline"
                onClick={() => void openInAtrium("weather", setView)}
              >
                {shortCity}
              </button>
            ) : (
              <span title={cityLabel} className="truncate font-medium text-foreground/90">{shortCity}</span>
            )}
            <span aria-hidden className="opacity-45">·</span>
            <span className="shrink-0">{dateLabel}</span>
          </div>
        ) : null}
        <WeatherGlance
          hours={compact ? 4 : 6}
          days={compact ? 4 : 7}
          showDetails={opts.details && !compact}
          showHourly={opts.hourly}
          showDays={opts.forecast}
          unit={opts.tempUnit}
          accent={opts.accentDots !== false}
          onToggleUnit={() => setWidgetOpt("weather", "tempUnit", opts.tempUnit === "f" ? "c" : "f")}
          align={opts.align}
          compact={compact}
        />
      </div>
    </div>
  );
}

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



export function QuoteBody({ variant = "widget" }: { variant?: "widget" | "float" } = {}) {
  const queryClient = useQueryClient();
  const dashPrefs = useAtrium((s) => s.dashPrefs);
  const quoteOpts = widgetOpts(dashPrefs, "quote");
  const compact = widgetLook(dashPrefs).compact;
  const showAttr = quoteOpts.attribution;
  const centered = quoteOpts.align !== "left";
  const [copied, setCopied] = useState(false);
  const q = useQuery({
    queryKey: ["quotes", "session"],
    queryFn: async () => {
      const hit = readQuoteSession();
      if (hit) return hit;
      const data = await loadDeskQuotes({ mode: "random", limit: 8, seed: readQuoteSeed() }).catch(() => ({ quotes: LOCAL_QUOTES }));
      const first = data.quotes[0] ?? LOCAL_QUOTES[0];
      if (first) writeQuoteSession(first);
      return first ?? null;
    },
    staleTime: Infinity,
    gcTime: 6 * 60 * 60_000,
    networkMode: "always",
  });
  const text = q.data?.text;
  const textRef = useRef(text);
  textRef.current = text;
  const shufflingRef = useRef(false);
  const copyTimerRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    },
    [],
  );
  // Widget ↔ float mirror (Form 152 N9): Random in another window updates this one.
  useEffect(() => {
    const on = (e: StorageEvent) => {
      const next = quoteFromStorageEvent(e.key, e.newValue);
      if (next) queryClient.setQueryData(["quotes", "session"], next);
    };
    window.addEventListener("storage", on);
    return () => window.removeEventListener("storage", on);
  }, [queryClient]);

  async function shuffle() {
    if (shufflingRef.current) return;
    shufflingRef.current = true;
    try {
      const current = queryClient.getQueryData<{ text?: string }>(["quotes", "session"])?.text ?? textRef.current;
      const data = await loadDeskQuotes({ mode: "random", limit: 8, seed: `${Date.now()}` }).catch(() => ({ quotes: LOCAL_QUOTES }));
      const next = data.quotes.find((row) => row.text !== current) ?? data.quotes[0] ?? LOCAL_QUOTES[0];
      if (!next) return;
      writeQuoteSession(next);
      queryClient.setQueryData(["quotes", "session"], next);
    } finally {
      shufflingRef.current = false;
    }
  }

  useEffect(() => {
    const onShuffle = () => void shuffle();
    window.addEventListener("atrium:quote-shuffle", onShuffle);
    return () => window.removeEventListener("atrium:quote-shuffle", onShuffle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryClient]);

  if (q.isPending && !text) {
    return (
      <div aria-busy>
        <Skeleton className="h-5 w-full" />
        <Skeleton className="mt-2 h-5 w-4/5" />
        <Skeleton className="mt-3 h-3 w-24" />
      </div>
    );
  }
  if (!text) {
    return <p className="text-sm text-muted-foreground">No quote this session.</p>;
  }
  return (
    <div className={cn("flex h-full min-h-0 flex-col justify-between", compact ? "gap-1.5" : "gap-2")} data-quote-variant={variant}>
      <div className="scroll-auto flex min-h-0 flex-1 flex-col">
        <div className={cn("my-auto -translate-y-1.5 flex flex-col py-1", centered && "items-center text-center")}>
          <div aria-hidden className={cn("bg-foreground/25", compact ? "mb-1.5 h-0.5 w-5" : "mb-2.5 h-0.5 w-6")} />
          <p className={cn("max-w-prose font-display", compact ? "line-clamp-3 text-[13px] leading-[1.45] md:text-[14px]" : "line-clamp-5 text-[15px] leading-[1.5] md:text-[16px]")}>{text}</p>
        </div>
      </div>
      <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border/40 pt-1.5">
        <div className="flex shrink-0 items-center gap-1 opacity-0 transition-opacity duration-150 ease-out focus-within:opacity-100 group-hover/w:opacity-100 [@media(hover:none)]:opacity-100">
          <button
            type="button"
            data-no-drag
            className="inline-flex min-h-7 shrink-0 items-center gap-1 rounded-md px-1.5 font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground hover:bg-muted hover:text-foreground"
            onClick={() => void shuffle()}
            aria-label="Random"
          >
            <Shuffle className="size-3" />
            Random
          </button>
          <button
            type="button"
            data-no-drag
            aria-label="Copy quote"
            className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
            onClick={() => {
              const attr = q.data?.author ? ` — ${q.data.author}` : "";
              void navigator.clipboard?.writeText(`"${text}"${attr}`).then(() => {
                setCopied(true);
                toast("Quote copied");
                if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
                copyTimerRef.current = window.setTimeout(() => setCopied(false), 1400);
              });
            }}
          >
            {copied ? <Check className="size-3 text-ok" aria-hidden /> : <Copy className="size-3" aria-hidden />}
          </button>
        </div>
        {showAttr && q.data ? (
          <QuoteAttribution q={q.data} layout="inline" className="min-w-0 text-right text-[11px] opacity-75" />
        ) : (
          <span />
        )}
      </div>
    </div>
  );
}

type WatchHeadline = RelatedStory & { ticker: string };
type LiveQuoteMap = Record<string, { price: number; change?: number; ccy: string; spark?: number[] }>;

function WatchNewsBody({
  watch,
  quotes = {},
  twoCol = false,
  onOpenMarkets,
}: {
  watch: WatchItem[];
  quotes?: LiveQuoteMap;
  twoCol?: boolean;
  onOpenMarkets: () => void;
}) {
  const sample = useMemo(() => watch.slice(0, 5), [watch]);
  const watchByLabel = useMemo(() => {
    const m = new Map<string, WatchItem>();
    for (const w of watch) {
      m.set(w.label.toUpperCase(), w);
      m.set(w.symbol.toUpperCase(), w);
    }
    return m;
  }, [watch]);
  const key = sample.map((w) => w.symbol).join(",");
  const q = useQuery<WatchHeadline[]>({
    queryKey: ["watch-news", key],
    enabled: sample.length > 0,
    staleTime: 10 * 60_000,
    gcTime: 60 * 60_000,
    retry: 1,
    queryFn: async () => {
      const res = await fetchWatchHeadlines(sample, { limit: 8 });
      if (!res.stories.length && res.missed.length) {
        throw new Error(`Couldn’t reach ${res.missed.join(", ")}`);
      }
      return res.stories;
    },
  });

  if (!sample.length) {
    return (
      <button
        type="button"
        data-no-drag
        className="min-h-11 text-left text-sm text-muted-foreground hover:text-foreground"
        onClick={onOpenMarkets}
      >
        Watch a ticker in Markets to read its headlines here.
      </button>
    );
  }

  if (q.isPending && !q.data) {
    return (
      <div className="space-y-2.5" aria-busy>
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="space-y-1">
            <Skeleton className="h-3 w-16" />
            <Skeleton className="h-4 w-full" />
          </div>
        ))}
      </div>
    );
  }

  if (q.isError && !q.data?.length) {
    return (
      <div className="space-y-1">
        <p className="text-sm text-muted-foreground">Couldn’t load watched stock news.</p>
        <button
          type="button"
          data-no-drag
          className="inline-flex min-h-11 items-center text-xs underline"
          onClick={() => void q.refetch()}
        >
          Retry news
        </button>
      </div>
    );
  }

  const stories = q.data ?? [];
  if (!stories.length) {
    return (
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">No recent headlines for watched tickers.</p>
        <button
          type="button"
          data-no-drag
          aria-label="Refresh watched stock news"
          className="inline-flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
          onClick={() => void q.refetch()}
        >
          <RefreshCw className={cn("size-3.5", q.isFetching && "animate-spin")} aria-hidden />
        </button>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-2 border-b border-border/45 pb-1.5">
        <p className="truncate font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
          Watched news · {sample.map((w) => w.label).join(" · ")}
        </p>
        <button
          type="button"
          data-no-drag
          aria-label="Refresh watched stock news"
          className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
          onClick={() => void q.refetch()}
        >
          <RefreshCw className={cn("size-3.5", q.isFetching && "animate-spin")} aria-hidden />
        </button>
      </div>
      <div className={cn("divide-y divide-border/45", twoCol && "@[460px]:grid @[460px]:grid-cols-2 @[460px]:gap-x-5 @[460px]:divide-y-0")}>
        {stories.map((s, idx) => {
          const lastRowStart = stories.length - (stories.length % 2 === 0 ? 2 : 1);
          const item = watchByLabel.get(s.ticker.toUpperCase());
          const live = item ? (quotes[item.symbol] ?? quotes[item.id] ?? quotes[item.label]) : quotes[s.ticker];
          const up = (live?.change ?? 0) >= 0;
          return (
            <a
              key={`${s.ticker}-${s.link}`}
              href={s.link}
              target="_blank"
              rel="noopener noreferrer"
              data-no-drag
              onClick={onExternalAnchorClick}
              className={cn(
                "group block py-2 first:pt-1 last:pb-0 hover:text-foreground",
                twoCol && "@[460px]:py-2",
                twoCol && idx < 2 && "@[460px]:pt-1",
                twoCol && (idx >= lastRowStart ? "@[460px]:border-b-0 @[460px]:pb-0" : "@[460px]:border-b @[460px]:border-border/45"),
              )}
            >
              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-muted-foreground">
                <span className="rounded bg-muted px-1.5 py-0.5 font-semibold text-foreground">
                  {s.ticker}
                </span>
                {live && Number.isFinite(live.price) ? (
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <span className="text-foreground">{moneyShort(live.price, live.ccy)}</span>
                    {live.change != null ? (
                      <span className={cn("rounded px-1 py-px", up ? "bg-ok/10 text-ok" : "bg-destructive/10 text-destructive")}>
                        {pct(live.change)}
                      </span>
                    ) : null}
                  </span>
                ) : null}
                <span className="truncate">
                  {s.src}
                  {s.date ? ` · ${relativeDesk(s.date)}` : ""}
                </span>
              </div>
              <p className="mt-1 line-clamp-2 text-sm font-medium leading-snug group-hover:underline">{s.title}</p>
            </a>
          );
        })}
      </div>
    </div>
  );
}

export function FinancePeek() {
  const { txs, accounts, watch, books, setBooks, setView, setBoardFocus, setMarketPrefs, marketPrefs, dashPrefs } = useAtrium(
    useShallow((s) => ({
      txs: s.txs,
      accounts: s.accounts,
      watch: s.watch,
      books: s.books,
      setBooks: s.setBooks,
      setView: s.setView,
      setBoardFocus: s.setBoardFocus,
      setMarketPrefs: s.setMarketPrefs,
      marketPrefs: s.marketPrefs,
      dashPrefs: s.dashPrefs,
    })),
  );
  const finOpts = widgetOpts(dashPrefs, "finance");
  const compact = widgetLook(dashPrefs).compact;
  const mode = finOpts.mode ?? (finOpts.watchNews ? "both" : "overview");
  const [absChange, setAbsChange] = useState(false);
  const prefix = isoMonth();
  const mask = Boolean(books.mask);
  const home = books.currency ?? "PHP";
  const markets = useMarkets();
  const fx = markets.data?.fx;
  const { spent, net, liquid } = useMemo(() => {
    const byId = new Map(accounts.map((a) => [a.id, a]));
    let s = 0;
    let inc = 0;
    for (const t of txs) {
      if (!t.date.startsWith(prefix)) continue;
      const eff = liquidEffect(t);
      if (eff === 0) continue;
      const acc = t.accountId ? byId.get(t.accountId) : undefined;
      const n = toHomeCcy(Math.abs(eff), acc?.currency ?? home, home, fx) ?? 0;
      if (eff < 0) s += n;
      else inc += n;
    }
    const liq = sumToHome(
      accounts.map((a) => ({ amount: a.balance, currency: a.currency ?? home })),
      home,
      fx,
    ).total;
    return { spent: s, net: inc - s, liquid: liq };
  }, [txs, accounts, prefix, home, fx]);
  const quotes = markets.data?.quotes ?? {};
  const quotesPending = markets.isPending && !markets.data;
  const marketsOn = marketPrefs.showMarkets !== false;
  const booksOn = marketPrefs.showBooks !== false;

  const peekWatch = useMemo(() => {
    const seen = new Set<string>();
    const out: WatchItem[] = [];
    for (const w of watch) {
      const k = w.symbol.toUpperCase();
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(w);
    }
    return out.slice(0, compact ? (booksOn ? 4 : 6) : (booksOn ? 6 : 8));
  }, [watch, booksOn, compact]);

  const openMarketsWatcher = () => {
    setMarketPrefs({ home: "markets", tab: "watcher" });
    void openInAtrium("finance", setView);
  };

  const watchListBlock = (
    <div>
      <div className="grid grid-cols-[4.5rem_minmax(0,1fr)_max-content] divide-y divide-border/40 gap-x-3" aria-busy={quotesPending || undefined}>
        {peekWatch.length ? peekWatch.map((w) => {
          const q = quotes[w.symbol] ?? quotes[w.id] ?? quotes[w.label];
          const shown = displayLast(q, { cryptoUsdt: marketPrefs.cryptoUsdt });
          const spark =
            q?.spark && q.spark.length >= 2
              ? q.spark
              : tapeSpark(w.symbol, 90) ??
                (q && Number.isFinite(q.price) ? sessionSpark(q.price, q.change, w.symbol) : undefined);
          const ch = q?.change;
          const up = (ch ?? 0) >= 0;
          const absDelta =
            shown && ch != null && Number.isFinite(shown.price) && 1 + ch / 100 !== 0
              ? shown.price - shown.price / (1 + ch / 100)
              : null;
          return (
            <div
              key={w.id}
              className={cn("col-span-3 grid grid-cols-subgrid items-center transition-colors", compact ? "min-h-8 py-0.5" : "min-h-10 py-1")}
            >
              <button
                type="button"
                data-no-drag
                className="text-left font-mono text-xs font-semibold tracking-tight text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => {
                  setMarketPrefs({ home: "markets", tab: "watcher" });
                  setBoardFocus(w.symbol);
                  void openInAtrium("finance", setView);
                }}
              >
                {w.label}
              </button>
              {quotesPending && !q ? (
                <Skeleton className="col-span-2 h-4 w-full" />
              ) : (
                <>
                  {spark && spark.length >= 2 ? (
                    <button
                      type="button"
                      data-no-drag
                      aria-label={`Open ${w.label} chart`}
                      className="hidden w-full min-w-0 @[220px]:block"
                      onClick={() => {
                        setMarketPrefs({ home: "markets", tab: "watcher" });
                        setBoardFocus(w.symbol);
                        void openInAtrium("finance", setView);
                      }}
                    >
                      <Spark values={spark} up={up} className={cn("w-full min-w-0", compact ? "h-5" : "h-7 sm:h-8")} />
                    </button>
                  ) : (
                    <span />
                  )}
                  <span className="flex items-center justify-end gap-1.5 whitespace-nowrap font-mono tabular-nums text-xs">
                    <span className="text-foreground">{shown ? moneyShort(shown.price, shown.ccy) : "—"}</span>
                    {shown && ch != null ? (
                      <button
                        type="button"
                        data-no-drag
                        title={absChange ? "Click for % change" : "Click for currency change"}
                        className={cn(
                          "rounded px-1.5 py-0.5 text-[11px] tabular-nums transition-opacity hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          up ? "bg-ok/15 text-ok" : "bg-destructive/15 text-destructive",
                        )}
                        onClick={() => setAbsChange((v) => !v)}
                      >
                        {absChange && absDelta != null
                          ? `${absDelta >= 0 ? "+" : "−"}${moneyShort(Math.abs(absDelta), shown.ccy)}`
                          : pct(ch)}
                      </button>
                    ) : null}
                  </span>
                </>
              )}
            </div>
          );
        }) : (
          <button
            type="button"
            data-no-drag
            className="col-span-3 min-h-11 text-left text-sm text-muted-foreground"
            onClick={openMarketsWatcher}
          >
            Empty watcher — open Markets to add names.
          </button>
        )}
      </div>
      {markets.data?.gaps?.length ? (
        <p className="mt-2 font-mono text-[11px] text-muted-foreground">{markets.data.gaps.join(" · ")} didn’t answer.</p>
      ) : null}
      {markets.isError || markets.data?.failed || markets.data?.gaps?.length ? (
        <button type="button" className="mt-2 inline-flex min-h-11 items-center text-xs underline" onClick={() => void markets.refetch()}>
          Retry prices
        </button>
      ) : null}
    </div>
  );

  const dualOverview = booksOn && marketsOn && mode === "overview";
  const finCentered = finOpts.align === "center";

  return (
    <div className="@container">
      {marketsOn && mode === "news" ? (
        <WatchNewsBody watch={peekWatch} quotes={quotes} twoCol onOpenMarkets={openMarketsWatcher} />
      ) : marketsOn && mode === "both" ? (
        <div className="space-y-3 @[460px]:grid @[460px]:grid-cols-2 @[460px]:items-start @[460px]:gap-5 @[460px]:space-y-0">
          <div>
            <p className="mb-1 border-b border-border/45 pb-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
              Watched prices
            </p>
            {watchListBlock}
          </div>
          <div className="border-t border-border/50 pt-2.5 @[460px]:border-l @[460px]:border-t-0 @[460px]:pl-5 @[460px]:pt-0">
            <WatchNewsBody watch={peekWatch} quotes={quotes} onOpenMarkets={openMarketsWatcher} />
          </div>
        </div>
      ) : (
        <div className={cn(dualOverview && "@[460px]:grid @[460px]:grid-cols-2 @[460px]:items-start @[460px]:gap-5")}>
          {booksOn ? (
            <div className={cn(finCentered && "text-center")}>
              <div className={cn("flex items-center gap-2", finCentered ? "justify-center" : "justify-between")}>
                <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">Available balance</p>
                <button
                  type="button"
                  data-no-drag
                  className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                  aria-label={mask ? "Show balances" : "Hide balances"}
                  aria-pressed={mask}
                  onClick={() => setBooks({ mask: !mask })}
                >
                  {mask ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                </button>
              </div>
              <button
                type="button"
                data-no-drag
                className={cn(
                  "mt-0.5 block w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  finCentered ? "text-center" : "text-left",
                )}
                onClick={() => {
                  setMarketPrefs({ home: "books" });
                  void openInAtrium("finance", setView);
                }}
              >
                <p className="font-display text-2xl leading-tight tabular-nums @[240px]:text-3xl">{maskedMoney(liquid, mask, home)}</p>
                <div className="mt-2.5 hidden grid-cols-2 divide-x divide-border/45 border-t border-border/45 pt-2 text-xs @[220px]:grid">
                  <div className={finCentered ? "px-2" : "pr-2"}>
                    <span className="block font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">Month spent</span>
                    <span className="font-mono tabular-nums text-foreground">{maskedMoney(spent, mask, home)}</span>
                  </div>
                  <div className={finCentered ? "px-2" : "pl-3"}>
                    <span className="block font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">Month net</span>
                    <span className={cn("font-mono tabular-nums", !mask && (net > 0 ? "text-ok" : net < 0 ? "text-destructive" : "text-foreground"))}>
                      {mask ? "••••" : `${net >= 0 ? "+" : "−"}${maskedMoney(Math.abs(net), false, home)}`}
                    </span>
                  </div>
                </div>
              </button>
            </div>
          ) : null}
          {marketsOn ? (
            <div className={cn(booksOn && "mt-3 border-t border-border/50 pt-1 @[460px]:mt-0 @[460px]:border-l @[460px]:border-t-0 @[460px]:pl-5 @[460px]:pt-0")}>
              {watchListBlock}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

export function QuoteRow({
  label,
  price,
  change,
  ccy = "PHP",
}: {
  label: string;
  price?: number;
  change?: number;
  ccy?: QuoteCcy;
}) {
  const ch = change ?? 0;
  return (
    <div className="flex min-h-11 items-center justify-between gap-3 border-b border-border text-sm">
      <span className="font-mono">{label}</span>
      <span className={`tabular-nums ${ch >= 0 ? "text-ok" : "text-destructive"}`}>
        {price != null ? moneyQuote(price, ccy) : "—"}
        {price != null && change != null ? ` ${pct(ch)}` : ""}
      </span>
    </div>
  );
}

function QuickNoteForm() {
  const addNote = useAtrium((s) => s.addNote);
  const notesLen = useAtrium((s) => s.notes.length);
  const [draft, setDraft] = useState("");
  const [colorIdx, setColorIdx] = useState<number | null>(null);

  function submitQuickNote(e: React.FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    const live = useAtrium.getState().notes;
    const color = NOTE_COLORS[(colorIdx ?? live.length) % NOTE_COLORS.length]!;
    addNote({
      id: uid(),
      text,
      color,
      x: 0,
      y: live.reduce((m, n) => Math.min(m, n.y), 0) - 10,
      z: live.reduce((m, n) => Math.max(m, n.z), 1) + 1,
      w: 280,
      h: 240,
      pinned: false,
    });
    setDraft("");
    toast("Note added");
  }

  return (
    <form onSubmit={submitQuickNote} data-no-drag className="flex shrink-0 items-center gap-1.5 border-t border-border/40 pt-1.5">
      <Plus className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      <input
        type="text"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder="Quick note…"
        aria-label="Quick add note"
        className="h-7 min-w-0 flex-1 bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
      />
      <div className="flex shrink-0 items-center gap-1 opacity-0 transition-opacity duration-150 focus-within:opacity-100 group-hover/w:opacity-100 [@media(hover:none)]:opacity-100" role="radiogroup" aria-label="Note paper color">
        {NOTE_COLORS.slice(0, 5).map((hex, i) => {
          const active = (colorIdx ?? notesLen % NOTE_COLORS.length) === i;
          return (
            <button
              key={hex}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={`Color ${i + 1}`}
              className={cn(
                "size-3.5 rounded-full transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active && "ring-1 ring-foreground ring-offset-1 ring-offset-card",
              )}
              style={{ background: hex }}
              onClick={() => setColorIdx(i)}
            />
          );
        })}
      </div>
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
}

/** Card 216 N4/N5: tactile mini sticky-paper tiles; tap opens note; inline "+ Quick note" capture. */
export function NotesPeek() {
  const notes = useAtrium((s) => s.notes);
  const dashPrefs = useAtrium((s) => s.dashPrefs);
  const updateNote = useAtrium((s) => s.updateNote);
  const notesOpts = widgetOpts(dashPrefs, "notes");
  const compact = widgetLook(dashPrefs).compact;
  const showSnippets = notesOpts.snippets && !compact;
  const maxChecks = compact ? 2 : 3;
  const notesCentered = notesOpts.align === "center";
  const ordered = useMemo(() => [...notes].sort((a, b) => a.y - b.y || a.x - b.x), [notes]);
  const shown = ordered.slice(0, 4);
  const more = ordered.length - shown.length;

  return (
    <div className={cn("@container flex h-full min-h-0 flex-col justify-between", compact ? "gap-1.5" : "gap-2")}>
      <div className={cn("min-h-0 flex-1", notesCentered && "flex flex-col justify-center")}>
        {shown.length ? (
          <div
            className={cn(
              "grid",
              compact ? "gap-1.5" : "gap-2",
              notesCentered
                ? shown.length === 1
                  ? "mx-auto w-full max-w-[260px] grid-cols-1"
                  : shown.length === 2
                    ? "mx-auto w-full max-w-[440px] grid-cols-1 @[220px]:grid-cols-2"
                    : shown.length === 3
                      ? "mx-auto w-full max-w-[640px] grid-cols-1 @[220px]:grid-cols-2 @[460px]:grid-cols-3"
                      : "grid-cols-1 @[220px]:grid-cols-2 @[460px]:grid-cols-4"
                : "grid-cols-1 @[220px]:grid-cols-2 @[460px]:grid-cols-4",
            )}
          >
            {shown.map((n) => {
              const title = noteTitle(n);
              const checks = extractNoteCheckItems(n);
              const body = n.text.trim().replace(/\s+/g, " ");
              const snippet = showSnippets && checks.length === 0 && body && body !== title ? body : "";
              const hasInk = Boolean(n.ink && n.ink.length > 0);
              const ink = inkOnPaper(n.color);
              return (
                <div
                  key={n.id}
                  role="button"
                  tabIndex={0}
                  data-no-drag
                  data-peek-note={n.id}
                  className={cn(
                    "group relative flex cursor-pointer flex-col rounded-lg shadow-xs ring-1 ring-black/10 transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    compact ? "min-h-11 p-2" : "min-h-14 p-2.5",
                    notesCentered ? "items-center justify-center gap-1 text-center" : "justify-between text-left",
                  )}
                  style={{ background: n.color, color: ink }}
                  onClick={() => openNote(n.id)}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      openNote(n.id);
                    }
                  }}
                >
                  <div className={cn("flex w-full items-start gap-1", notesCentered ? "justify-center px-3" : "justify-between")}>
                    <span className="line-clamp-1 text-xs font-semibold leading-snug">{title}</span>
                    {n.pinned ? (
                      <Pin
                        className={cn("size-2.5 shrink-0 opacity-65", notesCentered && "absolute right-2 top-2")}
                        aria-hidden
                      />
                    ) : null}
                  </div>
                  {checks.length > 0 ? (
                    <div className={cn("mt-1.5 space-y-1", notesCentered ? "mx-auto w-fit max-w-full text-left" : "w-full")}>
                      {checks.slice(0, maxChecks).map((item) => (
                        <button
                          key={`${n.id}-chk-${item.index}`}
                          type="button"
                          data-no-drag
                          aria-pressed={item.done}
                          aria-label={`${item.done ? "Uncheck" : "Check"} ${item.text}`}
                          className="flex w-full items-center justify-start gap-1.5 rounded px-0.5 py-0.5 text-left text-[11px] leading-tight transition-opacity hover:bg-black/10 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-current"
                          onClick={(e) => {
                            e.stopPropagation();
                            const patch = toggleNoteCheckItem(n, item.index);
                            if (patch) updateNote(n.id, patch);
                          }}
                        >
                          <span
                            aria-hidden
                            className={cn(
                              "inline-flex size-3.5 shrink-0 items-center justify-center rounded-[3px] border border-current/55",
                              item.done && "bg-current/15",
                            )}
                          >
                            {item.done ? <Check className="size-2.5" strokeWidth={2.5} /> : null}
                          </span>
                          <span className={cn("min-w-0 truncate", item.done && "line-through opacity-60")}>
                            {item.text}
                          </span>
                        </button>
                      ))}
                      {checks.length > maxChecks ? (
                        <span className={cn("block text-[10px] opacity-65", notesCentered && "text-center")}>+{checks.length - maxChecks} more</span>
                      ) : null}
                    </div>
                  ) : hasInk && !snippet ? (
                    <svg
                      viewBox="0 0 100 100"
                      preserveAspectRatio="xMidYMid meet"
                      aria-hidden
                      className="mt-1 h-10 w-full opacity-85"
                    >
                      {n.ink!.map((s, i) => (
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
                    </svg>
                  ) : snippet ? (
                    <>
                      <span className="mt-0.5 line-clamp-2 text-[11px] leading-snug opacity-75">{snippet}</span>
                      {hasInk ? (
                        <svg
                          viewBox="0 0 100 100"
                          preserveAspectRatio="xMidYMid meet"
                          aria-hidden
                          className="mt-1 h-8 w-full opacity-75"
                        >
                          {n.ink!.map((s, i) => (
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
                        </svg>
                      ) : null}
                    </>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="flex h-full min-h-24 flex-col items-center justify-center gap-1.5 text-center">
            <p className="text-sm text-muted-foreground">No notes yet.</p>
            <button type="button" data-no-drag className="inline-flex min-h-9 items-center gap-1 rounded-sm px-2 text-sm hover:bg-muted" onClick={SHELL_ACTIONS["new-note"]}>
              + New note
            </button>
          </div>
        )}
        {more > 0 ? (
          <button
            type="button"
            data-no-drag
            className={cn("mt-1.5 block min-h-7 w-full font-mono text-[11px] text-muted-foreground hover:text-foreground", notesCentered ? "text-center" : "text-left")}
            onClick={() => void openInAtrium("notes", useAtrium.getState().setView)}
          >
            +{more} more
          </button>
        ) : null}
      </div>
      <QuickNoteForm />
    </div>
  );
}

/** Opens the Notes page on one note: a floating note is brought back to the board first. */
function openNote(id: string) {
  const st = useAtrium.getState();
  if (st.notes.find((n) => n.id === id)?.pinned) st.unpinNote(id);
  void openInAtrium("notes", st.setView);
  st.raise("note", id);
  window.setTimeout(() => {
    const el = document.querySelector<HTMLElement>(`[data-note-id="${CSS.escape(id)}"]`);
    el?.scrollIntoView({ block: "center" });
    el?.querySelector<HTMLElement>("textarea,[contenteditable=true]")?.focus();
  }, 60);
}

const FAVICON_TONES = [
  "bg-sky-500/15 text-sky-300 border-sky-500/20",
  "bg-emerald-500/15 text-emerald-300 border-emerald-500/20",
  "bg-amber-500/15 text-amber-300 border-amber-500/20",
  "bg-violet-500/15 text-violet-300 border-violet-500/20",
  "bg-rose-500/15 text-rose-300 border-rose-500/20",
  "bg-cyan-500/15 text-cyan-300 border-cyan-500/20",
] as const;

function SourceFavicon({ link, src }: { link: string; src: string }) {
  const { letter, tone } = useMemo(() => {
    let key = src.trim();
    if (!key) {
      try {
        key = new URL(link).hostname.replace(/^www\./, "");
      } catch {
        key = "";
      }
    }
    const ch = (key.charAt(0) || "?").toUpperCase();
    let h = 0;
    for (let i = 0; i < key.length; i += 1) {
      h = (h * 31 + key.charCodeAt(i)) >>> 0;
    }
    return { letter: ch, tone: FAVICON_TONES[h % FAVICON_TONES.length]! };
  }, [link, src]);
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex size-3.5 shrink-0 items-center justify-center rounded-[4px] border font-mono text-[8px] font-semibold leading-none",
        tone,
      )}
    >
      {letter}
    </span>
  );
}

export function NewsPeek({
  headlines,
  allHeadlines,
  loading = false,
  error = false,
  missed = [],
}: {
  headlines: NewsItem[];
  allHeadlines?: NewsItem[];
  loading?: boolean;
  error?: boolean;
  missed?: string[];
}) {
  const queryClient = useQueryClient();
  const { setView, setFeedPane, dashPrefs, feeds, enableStarterFeeds, feedPrefs, updateFeed, watch } = useAtrium(
    useShallow((s) => ({
      setView: s.setView,
      setFeedPane: s.setFeedPane,
      dashPrefs: s.dashPrefs,
      feeds: s.feeds,
      enableStarterFeeds: s.enableStarterFeeds,
      feedPrefs: s.feedPrefs,
      updateFeed: s.updateFeed,
      watch: s.watch,
    })),
  );
  const opts = widgetOpts(dashPrefs, "news");
  const compact = opts.compact || widgetLook(dashPrefs).compact;
  const mode = opts.mode ?? "latest";
  const feedOn = feeds.some((f) => f.enabled);
  const [topicSel, setTopicSel] = useState<string | null>(null);
  const pool = allHeadlines && allHeadlines.length ? allHeadlines : headlines;
  const catalog = useMemo<StockRef[]>(() => [...watch, ...WATCH_CATALOG], [watch]);
  const stockOf = useMemo(() => (label: string) => interestStock(label, catalog), [catalog]);
  const savedUrls = useMemo(() => new Set(feedPrefs.hub.map((h) => h.url)), [feedPrefs.hub]);
  const pinnedUrls = useMemo(() => new Set(feedPrefs.pinned), [feedPrefs.pinned]);
  const activeTopic = topicSel && feedPrefs.interests.includes(topicSel) ? topicSel : (feedPrefs.interests[0] ?? "");
  const topicRes = useMemo(
    () => (mode === "topics" && activeTopic ? picksFor(activeTopic, pool, feedPrefs, { stockOf, hideDismissed: feedPrefs.hideDismissed }) : null),
    [mode, activeTopic, pool, feedPrefs, stockOf],
  );
  const digestData = useMemo(
    () => (mode === "digest" ? { lines: feedDigest(pool, feedPrefs, 4, stockOf), summary: feedSummary(pool, FEED_ALL) } : null),
    [mode, pool, feedPrefs, stockOf],
  );
  const newsCentered = opts.align === "center";
  const showActions = opts.showActions !== false;

  const toggleSave = (n: { link: string; title: string; src?: string }, topic?: string) => {
    const hit = feedPrefs.hub.find((h) => h.url === n.link);
    if (hit) {
      updateFeed((f) => withoutHub(f, hit.id));
      toast("Removed from Saved");
      return;
    }
    const id = uid();
    updateFeed((f) =>
      withHub(f, {
        id,
        url: n.link,
        title: n.title,
        src: n.src,
        at: new Date().toISOString(),
        topic,
        stockOf,
      }),
    );
    toast("Saved", { action: { label: "Undo", onClick: () => updateFeed((f) => withoutHub(f, id)) } });
  };

  const togglePin = (url: string) => {
    const wasPinned = pinnedUrls.has(url);
    updateFeed((f) => ({
      ...f,
      pinned: wasPinned ? f.pinned.filter((u) => u !== url) : [url, ...f.pinned.filter((u) => u !== url)],
    }));
    toast(wasPinned ? "Unpinned story" : "Pinned to top");
  };

  const hideStory = (url: string) => {
    updateFeed((f) => ({
      ...f,
      hidden: f.hidden.includes(url) ? f.hidden : [url, ...f.hidden],
    }));
    toast("Story hidden", {
      action: {
        label: "Undo",
        onClick: () => updateFeed((f) => ({ ...f, hidden: f.hidden.filter((u) => u !== url) })),
      },
    });
  };

  // Saved mode works even when RSS sources are off or offline.
  if (mode === "saved") {
    const saved = feedPrefs.hub.slice(0, 8);
    if (!saved.length) {
      return (
        <div className="flex h-full min-h-24 flex-col items-center justify-center gap-1.5 text-center">
          <p className="text-sm text-muted-foreground">No saved items yet.</p>
          <button
            type="button"
            data-no-drag
            className="inline-flex min-h-9 items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
            onClick={() => {
              setFeedPane("saved");
              void openInAtrium("news", setView);
            }}
          >
            Open Saved
            <ArrowUpRight className="size-3" aria-hidden />
          </button>
        </div>
      );
    }
    return (
      <div className={cn("@container flex h-full min-h-0 flex-col", newsCentered && "text-center")}>
        <div className="divide-y divide-border/45">
          {saved.map((item) => {
            const age = storyAge(item.at);
            return (
              <div
                key={item.id}
                className={cn("group/item relative flex items-start gap-2 first:pt-0", compact ? "py-1.5" : "py-2")}
              >
                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={onExternalAnchorClick}
                  className="min-w-0 flex-1"
                >
                  {opts.categories && item.topic ? (
                    <span className={cn("block font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground", compact && "truncate")}>
                      {item.topic}
                    </span>
                  ) : null}
                  <span className={cn("block text-[13px] font-medium leading-[1.45] hover:underline", compact ? "truncate" : "line-clamp-2")}>
                    {item.title}
                  </span>
                  <span className={cn("mt-0.5 flex items-center gap-1.5 truncate font-mono text-[11px] text-muted-foreground/75", newsCentered && "justify-center")}>
                    <SourceFavicon link={item.url} src={item.src ?? item.title} />
                    <span className="truncate">
                      {item.src ?? "Saved"}
                      {age ? ` · ${age}` : ""}
                    </span>
                  </span>
                </a>
                {showActions ? (
                  <div className="absolute right-0 top-1.5 z-[2] flex items-center gap-0.5 rounded-md bg-card/95 p-0.5 opacity-0 shadow-xs backdrop-blur-xs transition-opacity focus-within:opacity-100 group-hover/item:opacity-100 [@media(hover:none)]:static [@media(hover:none)]:bg-transparent [@media(hover:none)]:p-0 [@media(hover:none)]:opacity-100 [@media(hover:none)]:shadow-none">
                    <button
                      type="button"
                      data-no-drag
                      aria-label={`Remove ${item.title} from Saved`}
                      className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                      onClick={() => {
                        updateFeed((f) => withoutHub(f, item.id));
                        toast("Removed from Saved", {
                          action: {
                            label: "Undo",
                            onClick: () => updateFeed((f) => withHub(f, item)),
                          },
                        });
                      }}
                    >
                      <X className="size-3.5" aria-hidden />
                    </button>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
        <button
          type="button"
          data-no-drag
          className={cn(
            "mt-auto inline-flex min-h-8 items-center gap-1 pt-2 font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground hover:text-foreground",
            newsCentered ? "self-center" : "self-start",
          )}
          onClick={() => {
            setFeedPane("saved");
            void openInAtrium("news", setView);
          }}
        >
          Open Saved{feedPrefs.hub.length > saved.length ? ` (${feedPrefs.hub.length})` : ""}
          <ArrowUpRight className="size-3" aria-hidden />
        </button>
      </div>
    );
  }

  if (!headlines.length) {
    if (loading) {
      return (
        <div className="space-y-3" aria-busy>
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i}>
              <Skeleton className="h-3 w-14" />
              <Skeleton className="mt-1.5 h-4 w-full" />
              <Skeleton className="mt-1 h-3 w-20" />
            </div>
          ))}
        </div>
      );
    }
    if (error) {
      return (
        <div className="space-y-1">
          <p className="text-sm text-muted-foreground">Feed unavailable.</p>
          <button
            type="button"
            data-no-drag
            className="inline-flex min-h-9 items-center text-xs text-foreground underline underline-offset-2 hover:opacity-80"
            onClick={() => refreshWidgetData("news", queryClient)}
          >
            Retry feed
          </button>
        </div>
      );
    }
    return (
      <div className="flex h-full min-h-24 flex-col items-center justify-center gap-1.5 text-center">
        <p className="text-sm text-muted-foreground">{feedOn ? "No stories yet." : "No sources on."}</p>
        {!feedOn ? (
          <button
            type="button"
            className="inline-flex min-h-11 items-center text-sm text-foreground underline-offset-2 hover:underline"
            onClick={() => {
              enableStarterFeeds();
              toast("Starter sources on");
            }}
          >
            Use starter sources
          </button>
        ) : (
          <button type="button" className="inline-flex min-h-11 items-center text-sm text-muted-foreground hover:text-foreground" onClick={() => void openInAtrium("news", setView)}>
            Open Feed
          </button>
        )}
      </div>
    );
  }

  if (mode === "digest") {
    const lines = digestData?.lines ?? [];
    const summary = digestData?.summary ?? { count: 0, sources: 0, top: [], line: "" };
    return (
      <div className={cn("@container flex h-full min-h-0 flex-col", newsCentered && "text-center")}>
        <p className="mb-2 font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
          {feedPrefs.digestOn ? `Digest · ${feedPrefs.digestFreq} ${feedPrefs.digestTime}` : "Digest paused"}
          {summary.count ? ` · ${summary.count} stories` : ""}
        </p>
        <ol className="divide-y divide-border/45">
          {lines.map((line, i) => {
            const n = line.story;
            const age = storyAge(n.date);
            const isSaved = savedUrls.has(n.link);
            return (
              <li key={`${n.link}-${i}`} className={cn("group/item relative flex items-start gap-2.5 first:pt-0", compact ? "py-1.5" : "py-2")}>
                {!newsCentered ? (
                  <span className="mt-0.5 w-3.5 shrink-0 font-mono text-[11px] font-medium tabular-nums text-muted-foreground">
                    {i + 1}
                  </span>
                ) : null}
                <a
                  href={n.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={onExternalAnchorClick}
                  className="min-w-0 flex-1"
                >
                  {opts.categories && line.label ? (
                    <span className="block font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
                      {newsCentered ? `${i + 1} · ${line.label}` : line.label}
                    </span>
                  ) : newsCentered ? (
                    <span className="block font-mono text-[10px] tabular-nums text-muted-foreground">
                      {i + 1}
                    </span>
                  ) : null}
                  <span className={cn("block text-[13px] font-medium leading-[1.45] hover:underline", compact ? "truncate" : "line-clamp-2")}>
                    {n.title}
                  </span>
                  <span className={cn("mt-0.5 flex items-center gap-1.5 truncate font-mono text-[11px] text-muted-foreground/75", newsCentered && "justify-center")}>
                    <SourceFavicon link={n.link} src={n.src} />
                    <span className="truncate">
                      {n.src}
                      {age ? ` · ${age}` : ""}
                    </span>
                  </span>
                </a>
                {showActions ? (
                  <div
                    className={cn(
                      "absolute right-0 top-1.5 z-[2] flex items-center gap-0.5 rounded-md bg-card/95 p-0.5 shadow-xs backdrop-blur-xs transition-opacity focus-within:opacity-100 [@media(hover:none)]:static [@media(hover:none)]:bg-transparent [@media(hover:none)]:p-0 [@media(hover:none)]:opacity-100 [@media(hover:none)]:shadow-none",
                      isSaved ? "opacity-90" : "opacity-0 group-hover/item:opacity-100",
                    )}
                  >
                    <button
                      type="button"
                      data-no-drag
                      aria-label={isSaved ? `Remove ${n.title} from Saved` : `Save ${n.title}`}
                      aria-pressed={isSaved}
                      className={cn(
                        "inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground",
                        isSaved && "text-foreground",
                      )}
                      onClick={() => toggleSave(n, line.label)}
                    >
                      {isSaved ? <BookmarkCheck className="size-3.5" aria-hidden /> : <Bookmark className="size-3.5" aria-hidden />}
                    </button>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>
        <div className={cn("mt-auto flex items-center gap-3 pt-2", newsCentered && "justify-center")}>
          <button
            type="button"
            data-no-drag
            className="inline-flex min-h-8 items-center gap-1 font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground hover:text-foreground"
            onClick={() => requestFeedHook("digest")}
          >
            Digest settings
            <ArrowUpRight className="size-3" aria-hidden />
          </button>
          <button
            type="button"
            data-no-drag
            className="inline-flex min-h-8 items-center gap-1 font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground hover:text-foreground"
            onClick={() => requestFeedHook("curate")}
          >
            Curate
          </button>
        </div>
      </div>
    );
  }

  if (mode === "topics") {
    const interests = feedPrefs.interests;
    if (!interests.length) {
      return (
        <div className="flex h-full min-h-24 flex-col items-center justify-center gap-1.5 text-center">
          <p className="text-sm text-muted-foreground">No followed topics yet.</p>
          <button
            type="button"
            data-no-drag
            className="inline-flex min-h-9 items-center gap-1 text-xs text-foreground underline underline-offset-2 hover:opacity-80"
            onClick={() => {
              setFeedPane("topics");
              void openInAtrium("news", setView);
            }}
          >
            Follow a topic
            <ArrowUpRight className="size-3" aria-hidden />
          </button>
        </div>
      );
    }
    const picks = topicRes ? topicRes.picks.slice(0, 6) : [];
    return (
      <div className={cn("@container flex h-full min-h-0 flex-col", newsCentered && "text-center")}>
        <div className={cn("scroll-auto mb-2 flex flex-nowrap gap-1 overflow-x-auto pb-0.5", newsCentered && "justify-center")} data-no-drag>
          {interests.map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={t === activeTopic}
              className={cn(
                "shrink-0 rounded-full border px-2.5 py-0.5 font-mono text-[10px] transition-colors",
                t === activeTopic
                  ? "border-transparent bg-foreground text-background"
                  : "border-border/60 text-muted-foreground hover:text-foreground",
              )}
              onClick={() => setTopicSel(t)}
            >
              {t}
            </button>
          ))}
        </div>
        {picks.length ? (
          <div className="divide-y divide-border/45">
            {picks.map((p) => {
              const s = p.lead;
              const isSaved = savedUrls.has(s.link);
              const age = storyAge(s.date);
              return (
                <div key={p.id} className={cn("group/item relative flex items-start gap-2 first:pt-0", compact ? "py-1.5" : "py-2")}>
                  <a
                    href={s.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={onExternalAnchorClick}
                    className="min-w-0 flex-1"
                  >
                    <span className={cn("block text-[13px] font-medium leading-[1.45] hover:underline", compact ? "truncate" : "line-clamp-2")}>
                      {s.title}
                    </span>
                    <span className={cn("mt-0.5 flex items-center gap-1.5 truncate font-mono text-[11px] text-muted-foreground/75", newsCentered && "justify-center")}>
                      <SourceFavicon link={s.link} src={s.src} />
                      <span className="truncate">
                        {p.sources[0] ?? s.src}
                        {age ? ` · ${age}` : ""}
                        {feedPrefs.showWhy ? ` · ${whyLine(p)}` : ""}
                      </span>
                    </span>
                  </a>
                  {showActions ? (
                    <div
                      className={cn(
                        "absolute right-0 top-1.5 z-[2] flex shrink-0 items-center gap-0.5 rounded-md bg-card/95 p-0.5 shadow-xs backdrop-blur-xs transition-opacity focus-within:opacity-100 [@media(hover:none)]:static [@media(hover:none)]:bg-transparent [@media(hover:none)]:p-0 [@media(hover:none)]:opacity-100 [@media(hover:none)]:shadow-none",
                        isSaved ? "opacity-90" : "opacity-0 group-hover/item:opacity-100",
                      )}
                      data-no-drag
                    >
                      <button
                        type="button"
                        aria-label={isSaved ? `Remove ${s.title} from Saved` : `Save ${s.title}`}
                        aria-pressed={isSaved}
                        className={cn(
                          "inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground",
                          isSaved && "text-foreground",
                        )}
                        onClick={() => toggleSave(s, activeTopic)}
                      >
                        {isSaved ? <BookmarkCheck className="size-3.5" aria-hidden /> : <Bookmark className="size-3.5" aria-hidden />}
                      </button>
                      <button
                        type="button"
                        aria-label={`Dismiss ${s.title}`}
                        className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                        onClick={() => {
                          updateFeed((f) => withDismissed(f, p));
                          toast("Dismissed", {
                            action: { label: "Undo", onClick: () => updateFeed((f) => withoutDismissed(f, p.id)) },
                          });
                        }}
                      >
                        <X className="size-3.5" aria-hidden />
                      </button>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="py-4 text-xs text-muted-foreground">No picks on “{activeTopic}” this week.</p>
        )}
        <button
          type="button"
          data-no-drag
          className={cn(
            "mt-auto inline-flex min-h-8 items-center gap-1 pt-2 font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground hover:text-foreground",
            newsCentered ? "self-center" : "self-start",
          )}
          onClick={() => {
            setFeedPane("topics");
            void openInAtrium("news", setView);
          }}
        >
          Open Topics
          <ArrowUpRight className="size-3" aria-hidden />
        </button>
      </div>
    );
  }

  const shown = headlines.slice(0, 6);
  const lastRowStart = shown.length - (shown.length % 2 === 0 ? 2 : 1);

  return (
    <div className={cn("@container", newsCentered && "text-center")}>
      <div className="divide-y divide-border/45 @[460px]:grid @[460px]:grid-cols-2 @[460px]:gap-x-5 @[460px]:divide-y-0">
        {shown.map((n, idx) => {
          const age = storyAge(n.date);
          const desk = storyDesk(n);
          const isSaved = savedUrls.has(n.link);
          const isPinned = pinnedUrls.has(n.link);
          const isTopRow = idx < 2;
          const isBottomRow = idx >= lastRowStart;
          return (
            <div
              key={`${n.src}-${n.link}-${n.title}`}
              className={cn(
                "group/item relative flex items-start gap-2 first:pt-0 last:pb-0 @[460px]:py-2.5",
                compact ? "py-1.5" : "py-2",
                isTopRow && "@[460px]:pt-0",
                isBottomRow ? "@[460px]:border-b-0 @[460px]:pb-0" : "@[460px]:border-b @[460px]:border-border/45",
                idx >= 4 && "hidden @[240px]:flex",
              )}
            >
              <a
                href={n.link}
                target="_blank"
                rel="noopener noreferrer"
                onClick={onExternalAnchorClick}
                className="group min-w-0 flex-1"
              >
                {opts.categories ? (
                  <span
                    className={cn(
                      "hidden items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground @[220px]:flex",
                      newsCentered && "justify-center",
                    )}
                  >
                    {isPinned ? "Pinned · " : ""}
                    {tagStory(n)}
                  </span>
                ) : null}
                <span className={cn("block text-[13px] font-medium leading-[1.45] group-hover:underline", opts.categories && "@[220px]:mt-1", compact ? "truncate" : "line-clamp-2")}>{n.title}</span>
                <span
                  className={cn(
                    "mt-1 flex items-center gap-1.5 truncate font-mono text-[11px] text-muted-foreground/75",
                    newsCentered && "justify-center",
                  )}
                >
                  <SourceFavicon link={n.link} src={n.src} />
                  <span className="truncate">
                    {n.src}
                    {desk ? ` · ${desk}` : ""}
                    {age ? ` · ${age}` : ""}
                  </span>
                </span>
              </a>
              {showActions ? (
                <div
                  className={cn(
                    "absolute right-0 top-1.5 z-[2] flex shrink-0 items-center gap-0.5 rounded-md bg-card/95 p-0.5 shadow-xs backdrop-blur-xs transition-opacity focus-within:opacity-100 [@media(hover:none)]:static [@media(hover:none)]:bg-transparent [@media(hover:none)]:p-0 [@media(hover:none)]:opacity-100 [@media(hover:none)]:shadow-none",
                    isPinned || isSaved ? "opacity-90" : "opacity-0 group-hover/item:opacity-100",
                  )}
                  data-no-drag
                >
                  <button
                    type="button"
                    aria-label={isPinned ? `Unpin ${n.title}` : `Pin ${n.title}`}
                    aria-pressed={isPinned}
                    className={cn(
                      "inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground",
                      isPinned && "text-foreground",
                    )}
                    onClick={() => togglePin(n.link)}
                  >
                    <Pin className="size-3" aria-hidden />
                  </button>
                  <button
                    type="button"
                    aria-label={isSaved ? `Remove ${n.title} from Saved` : `Save ${n.title}`}
                    aria-pressed={isSaved}
                    className={cn(
                      "inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground",
                      isSaved && "text-foreground",
                    )}
                    onClick={() => toggleSave(n)}
                  >
                    {isSaved ? <BookmarkCheck className="size-3" aria-hidden /> : <Bookmark className="size-3" aria-hidden />}
                  </button>
                  <button
                    type="button"
                    aria-label={`Hide ${n.title}`}
                    className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                    onClick={() => hideStory(n.link)}
                  >
                    <EyeOff className="size-3" aria-hidden />
                  </button>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
      {missed.length ? (
        <p className="pt-2 font-mono text-[11px] text-muted-foreground">
          {missed.length === 1 ? `${missed[0]} didn’t answer.` : `${missed.length} sources didn’t answer.`}
        </p>
      ) : null}
    </div>
  );
}

const CLOCK_ROWS_MAX = 6;

export function ClockBody({ preview = false }: { preview?: boolean }) {
  const profile = useAtrium((s) => s.profile);
  const clockPrefs = useAtrium((s) => s.clockPrefs);
  const updateClock = useAtrium((s) => s.updateClock);
  const setWidgetOpt = useAtrium((s) => s.setWidgetOpt);
  const dashPrefs = useAtrium((s) => s.dashPrefs);
  const setView = useAtrium((s) => s.setView);
  const opts = widgetOpts(dashPrefs, "clock");
  const look = widgetLook(dashPrefs);
  const analog = look.clockStyle === "analog";
  const seconds = opts.seconds && !preview;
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
      if (seconds) {
        interval = setInterval(() => setNow(new Date()), 1000);
        return;
      }
      // Align to the exact minute boundary so the clock flips at :00 in lockstep with DeskClock.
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
  }, [seconds]);
  const primary = profile.tz?.trim() || regionOf(profile.region).tz;
  const zones = clockList(primary, clockPrefs);
  const hour24 = clockPrefs.hour24;
  const locale = profile.locale;
  const main = zones[0]!;
  const rest = zones.slice(1);
  const shown = rest.slice(0, CLOCK_ROWS_MAX);
  const hidden = rest.length - shown.length;
  const change = (z: string) => {
    if (!opts.changes) return null;
    const c = nextClockChange(z, now);
    return c ? clockChangeLabel(c, z, locale) : null;
  };
  const mainChange = change(main);
  const clockOnly = Boolean(opts.clockOnly);
  const hasWorldList = !clockOnly && shown.length > 0 && !look.compact;
  const centerAll = clockOnly || opts.align === "center";
  const smartCenter = !clockOnly && opts.align === "auto";
  if (clockOnly) {
    return (
      <div className="@container flex h-full min-h-0 flex-col items-center justify-center text-center">
        <div className="flex max-h-full w-full min-h-0 -translate-y-1.5 items-center justify-center">
          {analog ? (
            <button
              type="button"
              data-no-drag
              title={seconds ? "Click to hide second hand" : "Click to show second hand"}
              aria-label={`${formatZoneTime(now, main, { hour24, seconds, locale })}. Click to toggle second hand`}
              className={cn(
                "flex aspect-square h-full w-auto items-center justify-center rounded-full transition-transform hover:scale-[1.02] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                look.compact ? "max-h-28 max-w-[116px] @[300px]:max-h-32" : "max-h-40 max-w-[168px] @[300px]:max-h-44",
              )}
              onClick={() => setWidgetOpt("clock", "seconds", !opts.seconds)}
            >
              <AnalogClock
                {...zoneHMS(now, main)}
                seconds={seconds}
                label={formatZoneTime(now, main, { hour24: true, locale })}
                className="size-full"
              />
            </button>
          ) : (
            <button
              type="button"
              data-no-drag
              title={`Click to switch to ${hour24 ? "12-hour" : "24-hour"} clock`}
              aria-label={`${formatZoneTime(now, main, { hour24, seconds, locale })}. Click to toggle 12 or 24 hour format`}
              className={cn(
                "max-w-full truncate rounded-md font-sans font-semibold leading-none tabular-nums tracking-tight transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                seconds
                  ? look.compact
                    ? "text-[28px] @[220px]:text-[34px] @[320px]:text-[44px]"
                    : "text-[34px] @[220px]:text-[44px] @[320px]:text-[56px] @[420px]:text-[68px]"
                  : look.compact
                    ? "text-[34px] @[220px]:text-[44px] @[320px]:text-[56px]"
                    : "text-[44px] @[220px]:text-[60px] @[320px]:text-[72px] @[420px]:text-[84px]",
              )}
              onClick={() => updateClock((p) => ({ ...p, hour24: !p.hour24 }))}
            >
              {formatZoneTime(now, main, { hour24, seconds, locale })}
            </button>
          )}
        </div>
      </div>
    );
  }
  return (
    // Card 204 ladder (container width): S <220 compact · M 220–419 balanced (never clips) · L ≥420 adds cities.
    <div
      className={cn(
        "@container flex h-full min-h-0 flex-col",
        centerAll
          ? "items-center text-center"
          : smartCenter
            ? cn("items-center text-center", hasWorldList && "@[420px]:items-stretch @[420px]:justify-between @[420px]:text-left")
            : "justify-between",
      )}
    >
      <div
        className={cn(
          "flex flex-col",
          centerAll
            ? "my-auto -translate-y-1.5 items-center"
            : smartCenter
              ? cn("my-auto -translate-y-1.5 items-center", hasWorldList && "@[420px]:my-0 @[420px]:translate-y-0 @[420px]:items-start")
              : "items-start",
        )}
      >
        <div
          className={cn(
            "flex flex-col gap-1.5",
            centerAll ? "items-center" : smartCenter ? cn("items-center", hasWorldList && "@[420px]:items-start") : "items-start",
            analog && !centerAll && "items-center @[260px]:flex-row @[260px]:gap-3.5 @[260px]:text-left",
          )}
        >
          {analog ? (
            <button
              type="button"
              data-no-drag
              title={seconds ? "Click to hide second hand" : "Click to show second hand"}
              aria-label={`${formatZoneTime(now, main, { hour24, seconds, locale })}. Click to toggle second hand`}
              className="shrink-0 rounded-full transition-transform hover:scale-[1.02] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => setWidgetOpt("clock", "seconds", !opts.seconds)}
            >
              <AnalogClock
                {...zoneHMS(now, main)}
                seconds={seconds}
                label={formatZoneTime(now, main, { hour24: true, locale })}
                className={cn("size-20 shrink-0", look.compact ? "@[420px]:size-28" : "@[240px]:size-24 @[360px]:size-28")}
              />
            </button>
          ) : (
            <button
              type="button"
              data-no-drag
              title={`Click to switch to ${hour24 ? "12-hour" : "24-hour"} clock`}
              aria-label={`${formatZoneTime(now, main, { hour24, seconds, locale })}. Click to toggle 12 or 24 hour format`}
              className={cn(
                "max-w-full truncate rounded-md font-sans font-semibold leading-none tabular-nums tracking-tight transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                seconds
                  ? look.compact
                    ? "text-[30px] @[360px]:text-[44px] @[420px]:text-[56px]"
                    : "text-[30px] @[220px]:text-[38px] @[320px]:text-[48px] @[420px]:text-[60px]"
                  : look.compact
                    ? "text-[38px] @[340px]:text-[54px] @[420px]:text-[76px]"
                    : "text-[38px] @[220px]:text-[52px] @[340px]:text-[64px] @[420px]:text-[76px]",
              )}
              onClick={() => updateClock((p) => ({ ...p, hour24: !p.hour24 }))}
            >
              {formatZoneTime(now, main, { hour24, seconds, locale })}
            </button>
          )}
          <div className={cn("min-w-0", analog && "flex flex-col items-center @[260px]:items-start")}>
            {!preview && profile.name.trim() ? (
              <p className="truncate text-[11px] leading-snug text-muted-foreground/75">
                {clockGreeting(now, main)}, {profile.name.trim()}
              </p>
            ) : null}
            <p className="min-w-0 text-[11px] leading-snug text-muted-foreground/80">
              <span className="block truncate">{preview ? formatZoneDate(now, main, locale) : `${formatZoneDate(now, main, locale)} · ${cityFromTz(main)}`}</span>
            </p>
            {analog ? (
              <button
                type="button"
                data-no-drag
                title={`Click to switch to ${hour24 ? "12-hour" : "24-hour"} clock`}
                className="mt-0.5 block font-mono text-sm font-semibold tabular-nums text-foreground hover:opacity-80"
                onClick={() => updateClock((p) => ({ ...p, hour24: !p.hour24 }))}
              >
                {formatZoneTime(now, main, { hour24, seconds, locale })}
              </button>
            ) : null}
          </div>
        </div>
        {mainChange ? (
          <p className="mt-2 font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground">
            {mainChange}
          </p>
        ) : null}
      </div>
      {shown.length ? (
        <ul className={cn("mt-3 w-full divide-y divide-border/45 border-t border-border/45 text-left", look.compact ? "hidden" : "hidden @[420px]:block")} aria-label="World clocks">
          {shown.map((z) => {
            const ch = change(z);
            return (
              <li key={z} className="py-2">
                <div className="flex min-h-9 items-center justify-between gap-3">
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{cityFromTz(z)}</span>
                    <span className="block font-mono text-[11px] tabular-nums text-muted-foreground">
                      {formatOffsetVsLocal(now, z, main)}
                      {differentCivilDay(now, z, main) ? ` · ${now.toLocaleDateString(locale || "en-GB", { timeZone: z, weekday: "short" })}` : ""}
                      {ch ? <span className="text-foreground"> · {ch}</span> : null}
                    </span>
                  </span>
                  <span className="whitespace-nowrap font-mono text-[20px] tabular-nums">{formatZoneTime(now, z, { hour24, locale })}</span>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
      {opts.helper ? (
        <button
          type="button"
          className="mt-1 inline-flex min-h-11 items-center gap-1.5 rounded-sm px-1 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
          onClick={() => {
            void openInAtrium("clock", setView);
          }}
        >
          {!rest.length ? "Add cities in Clock tab" : hidden > 0 ? `+${hidden} more in Clock tab` : "Edit in Clock tab"}
          <ArrowUpRight className="size-3.5" aria-hidden />
        </button>
      ) : hidden > 0 ? (
        <p className="mt-1 text-xs text-muted-foreground">+{hidden} more</p>
      ) : null}
    </div>
  );
}

function sysBarClass(tone: LoadTone) {
  if (tone === "high") return "bg-destructive";
  if (tone === "warn") return "bg-amber-500";
  return "bg-ok";
}

function sysStrokeClass(tone: LoadTone) {
  if (tone === "high") return "stroke-destructive";
  if (tone === "warn") return "stroke-amber-500";
  return "stroke-ok";
}

function ResourceRing({
  label,
  pct,
  sub,
  tone,
}: {
  label: string;
  pct: number | null;
  sub?: string;
  tone: LoadTone;
}) {
  const clamped = pct == null ? 0 : Math.min(100, Math.max(0, pct));
  const r = 24;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - clamped / 100);
  return (
    <div className="flex flex-col items-center gap-1 text-center">
      <div className="relative flex size-16 items-center justify-center">
        <svg viewBox="0 0 60 60" className="-rotate-90 size-full" aria-hidden>
          <circle cx="30" cy="30" r={r} fill="none" strokeWidth="4.5" className="stroke-muted" />
          <circle
            cx="30"
            cy="30"
            r={r}
            fill="none"
            strokeWidth="4.5"
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={offset}
            className={cn("transition-[stroke-dashoffset] duration-300", sysStrokeClass(tone))}
          />
        </svg>
        <span className="absolute font-mono text-xs font-semibold tabular-nums text-foreground">
          {pct == null ? "—" : `${Math.round(clamped)}%`}
        </span>
      </div>
      <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">{label}</span>
      {sub ? <span className="font-mono text-[10px] tabular-nums text-muted-foreground/75">{sub}</span> : null}
    </div>
  );
}

export function SystemBody() {
  const dashPrefs = useAtrium((s) => s.dashPrefs);
  const opts = widgetOpts(dashPrefs, "system");
  const compact = widgetLook(dashPrefs).compact;
  const mode = opts.mode ?? "overview";
  const { data: stats, isPending, cpuHistory, memHistory, gpuHistory } = useSystemStats();
  const centered = opts.align === "center";

  if (isPending && !stats) {
    return (
      <div className="space-y-3" aria-busy>
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="space-y-1.5">
            <div className="flex justify-between">
              <Skeleton className="h-3 w-12" />
              <Skeleton className="h-3 w-10" />
            </div>
            <Skeleton className="h-1.5 w-full rounded-full" />
          </div>
        ))}
      </div>
    );
  }
  if (!stats) {
    return <p className="text-sm text-muted-foreground">System metrics unavailable.</p>;
  }

  const cpuVal = stats.cpuAvailable ? stats.cpuPct : null;
  const memVal = stats.memTotalBytes > 0 && (stats.native || stats.memUsedBytes > 0) ? stats.memPct : null;
  const diskVal = stats.diskTotalBytes > 0 ? stats.diskPct : null;

  const cpuTone = loadTone(cpuVal ?? 0);
  const memTone = loadTone(memVal ?? 0);
  const diskTone = loadTone(diskVal ?? 0);
  const showGpu = opts.showGpu && stats.gpu != null && stats.gpu.utilAvailable;
  const gpuVal = stats.gpu?.utilPct ?? null;
  const gpuTone = loadTone(gpuVal ?? 0);
  const gpuMemLabel = stats.gpu?.memoryKind === "shared" ? "Shared" : "";
  const hasNet = stats.netRxBps != null && stats.netTxBps != null;
  const diskShortLabel = stats.platform === "android" ? "Storage" : stats.native ? stats.diskLabel : "Store";
  const diskRowLabel = stats.platform === "android" ? "Storage" : stats.native ? `Disk ${stats.diskLabel}` : "Storage";

  const rightMeta = [
    hasNet ? `${stats.cpuCores}c` : "",
    stats.batteryPct != null
      ? `${stats.batteryPct}%${stats.batteryCharging ? "⚡" : ""}${stats.batteryTempC != null ? ` ${formatTemp(stats.batteryTempC)}` : ""}`
      : "",
    !stats.native ? "Web" : "",
  ]
    .filter(Boolean)
    .join(" · ");

  const footerMeta = opts.showUptime ? (
    <div
      className={cn(
        "mt-auto flex flex-wrap items-center gap-x-2 gap-y-0.5 border-t border-border/40 font-mono text-[10px] tabular-nums text-muted-foreground",
        compact ? "pt-1" : "pt-1.5",
        centered ? "justify-center" : "justify-between",
      )}
    >
      <span className="truncate">
        {hasNet
          ? `↓ ${formatRate(stats.netRxBps!)} · ↑ ${formatRate(stats.netTxBps!)}`
          : `${stats.cpuCores} ${stats.cpuCores === 1 ? "core" : "cores"}`}
      </span>
      {rightMeta ? <span className="shrink-0">{rightMeta}</span> : null}
    </div>
  ) : null;

  if (mode === "gauges") {
    return (
      <div className="@container flex h-full min-h-0 flex-col justify-between gap-2">
        <div
          className={cn(
            "my-auto flex flex-wrap items-center",
            compact ? "gap-2.5" : "gap-4",
            opts.align === "left" ? "justify-start" : "justify-around",
          )}
        >
          {stats.cpuAvailable ? (
            <ResourceRing label="CPU" pct={cpuVal} sub={`${stats.cpuCores}c`} tone={cpuTone} />
          ) : null}
          {showGpu && stats.gpu ? (
            <ResourceRing
              label="GPU"
              pct={gpuVal}
              sub={
                stats.gpu.tempC != null
                  ? formatTemp(stats.gpu.tempC)
                  : stats.gpu.vramTotalBytes > 0
                    ? formatBytes(stats.gpu.vramUsedBytes)
                    : undefined
              }
              tone={gpuTone}
            />
          ) : null}
          <ResourceRing
            label={stats.native ? "RAM" : "Heap"}
            pct={memVal}
            sub={stats.memTotalBytes > 0 ? formatBytes(stats.memTotalBytes) : undefined}
            tone={memTone}
          />
          {opts.showDisk ? (
            <ResourceRing
              label={diskShortLabel}
              pct={diskVal}
              sub={stats.diskTotalBytes > 0 ? formatBytes(stats.diskUsedBytes) : undefined}
              tone={diskTone}
            />
          ) : null}
        </div>
        {footerMeta}
      </div>
    );
  }

  if (mode === "compact") {
    const rows = [
      ...(stats.cpuAvailable ? [{ label: "CPU", val: cpuVal, tone: cpuTone }] : []),
      ...(showGpu ? [{ label: "GPU", val: gpuVal, tone: gpuTone }] : []),
      { label: stats.native ? "RAM" : "Heap", val: memVal, tone: memTone },
      ...(opts.showDisk ? [{ label: diskShortLabel, val: diskVal, tone: diskTone }] : []),
    ];
    return (
      <div className="@container flex h-full min-h-0 flex-col justify-between gap-2">
        <div
          className={cn(
            "my-auto grid grid-cols-1 gap-x-5 gap-y-2.5",
            rows.length >= 4
              ? "@[520px]:grid-cols-2 @[840px]:grid-cols-4"
              : rows.length === 3
                ? "@[520px]:grid-cols-3"
                : rows.length === 2
                  ? "@[460px]:grid-cols-2"
                  : "",
          )}
        >
          {rows.map((r) => (
            <div key={r.label} className="flex items-center gap-2.5 font-mono text-[11px] tabular-nums">
              <span className="w-12 shrink-0 text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
                {r.label}
              </span>
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                <div
                  className={cn("h-full rounded-full transition-[width] duration-300", sysBarClass(r.tone))}
                  style={{ width: `${r.val == null ? 0 : Math.min(100, r.val)}%` }}
                />
              </div>
              <span className="w-9 shrink-0 text-right font-medium text-foreground">
                {r.val == null ? "—" : `${Math.round(r.val)}%`}
              </span>
            </div>
          ))}
        </div>
        {footerMeta}
      </div>
    );
  }

  const rows = [
    ...(stats.cpuAvailable
      ? [
          {
            label: "CPU",
            val: cpuVal,
            tone: cpuTone,
            detail: `${stats.cpuCores} threads`,
            spark: opts.showSparks && !compact && cpuHistory.length >= 2 ? cpuHistory : undefined,
          },
        ]
      : []),
    ...(showGpu && stats.gpu
      ? [
          {
            label: "GPU",
            val: gpuVal,
            tone: gpuTone,
            detail: [
              stats.gpu.vramTotalBytes > 0
                ? `${gpuMemLabel ? `${gpuMemLabel} ` : ""}${formatBytes(stats.gpu.vramUsedBytes)} / ${formatBytes(stats.gpu.vramTotalBytes)}`
                : "",
              stats.gpu.tempC != null ? formatTemp(stats.gpu.tempC) : "",
            ]
              .filter(Boolean)
              .join(" · "),
            spark: opts.showSparks && !compact && gpuHistory.length >= 2 ? gpuHistory : undefined,
          },
        ]
      : []),
    {
      label: stats.native ? "Memory" : "JS Heap",
      val: memVal,
      tone: memTone,
      detail:
        stats.memUsedBytes > 0 && stats.memTotalBytes > 0
          ? `${formatBytes(stats.memUsedBytes)} / ${formatBytes(stats.memTotalBytes)}`
          : stats.memTotalBytes > 0
            ? `~${formatBytes(stats.memTotalBytes)}`
            : "—",
      spark: opts.showSparks && !compact && stats.memUsedBytes > 0 && memHistory.length >= 2 ? memHistory : undefined,
    },
    ...(opts.showDisk
      ? [
          {
            label: diskRowLabel,
            val: diskVal,
            tone: diskTone,
            detail:
              stats.diskTotalBytes > 0
                ? `${formatBytes(stats.diskUsedBytes)} / ${formatBytes(stats.diskTotalBytes)}`
                : "—",
            spark: undefined,
          },
        ]
      : []),
  ];

  return (
    <div className={cn("@container flex h-full min-h-0 flex-col justify-between", compact ? "gap-1.5" : "gap-2", centered && "text-center")}>
      <div
        className={cn(
          "my-auto grid grid-cols-1 gap-x-5",
          compact ? "gap-y-1.5" : "gap-y-2.5",
          rows.length >= 4
            ? "@[520px]:grid-cols-2 @[840px]:grid-cols-4"
            : rows.length === 3
              ? "@[520px]:grid-cols-3"
              : rows.length === 2
                ? "@[460px]:grid-cols-2"
                : "",
        )}
      >
        {rows.map((r) => (
          <div key={r.label} className="min-w-0 space-y-1">
            <div className={cn("flex items-baseline gap-2", centered ? "justify-center" : "justify-between")}>
              <span className="font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
                {r.label}
              </span>
              <span className="flex min-w-0 items-center gap-2 font-mono text-xs tabular-nums">
                <span className="hidden truncate text-[10px] text-muted-foreground @[200px]:inline">{r.detail}</span>
                <span className="shrink-0 font-semibold text-foreground">
                  {r.val == null ? "—" : `${Math.round(r.val)}%`}
                </span>
              </span>
            </div>
            <div className="flex items-center gap-2.5">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                <div
                  className={cn("h-full rounded-full transition-[width] duration-300", sysBarClass(r.tone))}
                  style={{ width: `${r.val == null ? 0 : Math.min(100, r.val)}%` }}
                />
              </div>
              {r.spark ? <Spark values={r.spark} up={r.tone === "ok"} className="hidden h-5 w-14 shrink-0 @[240px]:block" /> : null}
            </div>
          </div>
        ))}
      </div>
      {footerMeta}
    </div>
  );
}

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
