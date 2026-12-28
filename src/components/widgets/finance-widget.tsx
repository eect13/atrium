"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, Eye, EyeOff, RefreshCw } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { isoMonth, maskedMoney, moneyShort, moneyQuote, pct, relativeDesk } from "@/lib/core/format";
import { onExternalAnchorClick } from "@/lib/core/http";
import { liquidEffect, sumToHome, toHomeCcy } from "@/lib/finance/books";
import { fetchWatchHeadlines, type RelatedStory } from "@/lib/finance/research";
import { displayLast } from "@/lib/finance/market-board";
import { sessionSpark, tapeSpark } from "@/lib/finance/sparks";
import { useAtrium } from "@/lib/state/store";
import { widgetLook, widgetOpts } from "@/lib/state/widget-prefs";
import type { QuoteCcy, WatchItem } from "@/lib/core/types";
import { cn } from "@/lib/core/utils";
import { useMarkets } from "@/components/finance/use-markets";
import { openInAtrium } from "@/lib/desktop/open-in-atrium";
import { Spark } from "@/components/finance/spark";
import { Skeleton } from "@/components/ui/skeleton";

type WatchHeadline = RelatedStory & { ticker: string };
type LiveQuoteMap = Record<string, { price: number; change?: number; ccy: string; spark?: number[] }>;

function WatchNewsBody({
  watch,
  quotes = {},
  twoCol = false,
  compact = false,
  centered = false,
  onOpenMarkets,
}: {
  watch: WatchItem[];
  quotes?: LiveQuoteMap;
  twoCol?: boolean;
  compact?: boolean;
  centered?: boolean;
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
        className={cn(
          "min-h-11 w-full text-sm text-muted-foreground underline-offset-2 hover:text-foreground hover:underline",
          centered ? "text-center" : "text-left",
        )}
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
    <div className={cn(centered && "text-center")}>
      <div className={cn("mb-1.5 flex items-center gap-2 border-b border-border/45 pb-1.5", centered ? "justify-center" : "justify-between")}>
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
                "group block first:pt-1 last:pb-0 hover:text-foreground",
                compact ? "py-1" : "py-2",
                twoCol && (compact ? "@[460px]:py-1" : "@[460px]:py-2"),
                twoCol && idx < 2 && "@[460px]:pt-1",
                twoCol && (idx >= lastRowStart ? "@[460px]:border-b-0 @[460px]:pb-0" : "@[460px]:border-b @[460px]:border-border/45"),
              )}
            >
              <div className={cn("flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-muted-foreground", centered && "justify-center")}>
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
      <div className="grid grid-cols-[4.5rem_minmax(0,1fr)_max-content] divide-y divide-border/45 gap-x-3" aria-busy={quotesPending || undefined}>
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
            className={cn(
              "col-span-3 min-h-11 text-sm text-muted-foreground underline-offset-2 hover:text-foreground hover:underline",
              finOpts.align === "center" ? "text-center" : "text-left",
            )}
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
  const emptyMarketsOnly = !booksOn && marketsOn && !peekWatch.length && mode !== "both";
  const watchedKeys = new Set(
    peekWatch.flatMap((w) => [w.symbol.toUpperCase(), w.id.toUpperCase(), w.label.toUpperCase()]),
  );
  const pulseItems =
    !booksOn && marketsOn && mode === "overview" && peekWatch.length > 0 && !compact
      ? (
          [
            { id: "^PSEI.PS", label: "PSEi" },
            { id: "USDPHP", label: "USD/PHP" },
            { id: "bitcoin", label: "BTC" },
            { id: "ethereum", label: "ETH" },
            { id: "^GSPC", label: "S&P 500" },
          ] as const
        )
          .filter((p) => {
            const q = quotes[p.id];
            return Boolean(
              q &&
                Number.isFinite(q.price) &&
                !watchedKeys.has(p.id.toUpperCase()) &&
                !watchedKeys.has(p.label.toUpperCase()) &&
                !watchedKeys.has((q.label || "").toUpperCase()),
            );
          })
          .slice(0, 4)
      : [];
  const topGainers = (markets.data?.movers?.gainers ?? []).slice(0, 3);
  const topLosers = (markets.data?.movers?.losers ?? []).slice(0, 3);
  const showSessionMovers =
    !booksOn &&
    marketsOn &&
    mode === "overview" &&
    peekWatch.length > 0 &&
    peekWatch.length <= 4 &&
    !compact &&
    (topGainers.length > 0 || topLosers.length > 0);

  return (
    <div className="@container flex h-full min-h-0 flex-col">
      {emptyMarketsOnly ? (
        <div
          className={cn(
            "flex h-full min-h-24 flex-1 flex-col justify-center gap-1.5",
            finOpts.align === "left" ? "items-start text-left" : "items-center text-center",
          )}
        >
          <p className="text-sm text-muted-foreground">
            {mode === "news" ? "No watched tickers yet." : "Empty watcher."}
          </p>
          <button
            type="button"
            data-no-drag
            className="inline-flex min-h-11 items-center text-sm text-foreground underline-offset-2 hover:underline"
            onClick={openMarketsWatcher}
          >
            {mode === "news" ? "Watch a ticker in Markets" : "Open Markets to add names"}
          </button>
        </div>
      ) : marketsOn && mode === "news" ? (
        <WatchNewsBody watch={peekWatch} quotes={quotes} twoCol compact={compact} centered={finCentered} onOpenMarkets={openMarketsWatcher} />
      ) : marketsOn && mode === "both" ? (
        <div className="space-y-3 @[460px]:grid @[460px]:grid-cols-2 @[460px]:items-start @[460px]:gap-5 @[460px]:space-y-0">
          <div>
            <p
              className={cn(
                "mb-1 border-b border-border/45 pb-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground",
                finCentered && "text-center",
              )}
            >
              Watched prices
            </p>
            {watchListBlock}
          </div>
          <div className="border-t border-border/45 pt-2.5 @[460px]:border-l @[460px]:border-t-0 @[460px]:pl-5 @[460px]:pt-0">
            <WatchNewsBody watch={peekWatch} quotes={quotes} compact={compact} centered={finCentered} onOpenMarkets={openMarketsWatcher} />
          </div>
        </div>
      ) : (
        <div className={cn("flex h-full min-h-0 flex-1 flex-col", dualOverview && "@[460px]:grid @[460px]:grid-cols-2 @[460px]:items-start @[460px]:gap-5")}>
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
                <p className={cn("font-display leading-tight tabular-nums", compact ? "text-xl @[240px]:text-2xl" : "text-2xl @[240px]:text-3xl")}>{maskedMoney(liquid, mask, home)}</p>
                <div className={cn("hidden grid-cols-2 divide-x divide-border/45 border-t border-border/45 text-xs @[220px]:grid", compact ? "mt-1.5 pt-1.5" : "mt-2.5 pt-2")}>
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
            <div className={cn("flex min-h-0 flex-1 flex-col", booksOn && "mt-3 border-t border-border/45 pt-1 @[460px]:mt-0 @[460px]:border-l @[460px]:border-t-0 @[460px]:pl-5 @[460px]:pt-0")}>
              {watchListBlock}
              {showSessionMovers ? (
                <div className="mt-3 grid grid-cols-1 gap-3 border-t border-border/45 pt-2.5 @[420px]:grid-cols-2">
                  {(
                    [
                      { title: "Gainers", rows: topGainers },
                      { title: "Losers", rows: topLosers },
                    ] as const
                  )
                    .filter((g) => g.rows.length > 0)
                    .map((g) => (
                      <div key={g.title} className="min-w-0">
                        <p className={cn("mb-1.5 font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground", finCentered && "text-center")}>
                          {g.title}
                        </p>
                        <div className="divide-y divide-border/35">
                          {g.rows.map((q) => {
                            const shown = displayLast(q, { cryptoUsdt: marketPrefs.cryptoUsdt });
                            const up = (q.change ?? 0) >= 0;
                            return (
                              <button
                                key={q.id}
                                type="button"
                                data-no-drag
                                onClick={() => {
                                  setMarketPrefs({ home: "markets", tab: "all" });
                                  setBoardFocus(q.id);
                                  void openInAtrium("finance", setView);
                                }}
                                className="flex min-h-8 w-full items-center justify-between gap-2 py-1 text-left transition-colors hover:bg-muted/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              >
                                <span className="truncate font-mono text-xs font-medium text-foreground">{q.label}</span>
                                <span className="flex shrink-0 items-center gap-1.5 whitespace-nowrap font-mono text-[11px] tabular-nums">
                                  <span className="text-muted-foreground">{shown ? moneyShort(shown.price, shown.ccy) : "—"}</span>
                                  {q.change != null ? (
                                    <span className={cn("rounded px-1 py-px", up ? "bg-ok/15 text-ok" : "bg-destructive/15 text-destructive")}>
                                      {pct(q.change)}
                                    </span>
                                  ) : null}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                </div>
              ) : null}
              {!booksOn && mode === "overview" && peekWatch.length > 0 && !compact ? (
                <div className="mt-auto border-t border-border/45 pt-2.5">
                  {pulseItems.length ? (
                    <>
                      <p className={cn("mb-2 font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground", finCentered && "text-center")}>
                        Market pulse
                      </p>
                      <div className="grid grid-cols-2 gap-1.5 @[420px]:grid-cols-4">
                        {pulseItems.map((p) => {
                          const q = quotes[p.id];
                          if (!q) return null;
                          const shown = displayLast(q, { cryptoUsdt: marketPrefs.cryptoUsdt });
                          const up = (q.change ?? 0) >= 0;
                          return (
                            <button
                              key={p.id}
                              type="button"
                              data-no-drag
                              onClick={() => {
                                setMarketPrefs({ home: "markets", tab: "all" });
                                setBoardFocus(q.id);
                                void openInAtrium("finance", setView);
                              }}
                              className="flex flex-col items-start rounded-lg border border-border/35 bg-foreground/[0.03] px-2.5 py-2 text-left transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">{p.label}</span>
                              <span className="mt-0.5 font-sans text-xs font-medium tabular-nums text-foreground">
                                {shown ? moneyShort(shown.price, shown.ccy) : "—"}
                              </span>
                              {q.change != null ? (
                                <span className={cn("mt-0.5 font-mono text-[10px] tabular-nums", up ? "text-ok" : "text-destructive")}>
                                  {pct(q.change)}
                                </span>
                              ) : null}
                            </button>
                          );
                        })}
                      </div>
                    </>
                  ) : null}
                  <button
                    type="button"
                    data-no-drag
                    className={cn(
                      "mt-2 inline-flex min-h-7 items-center gap-1 font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground hover:text-foreground",
                      finCentered && "self-center",
                    )}
                    onClick={() => {
                      setMarketPrefs({ home: "markets", tab: "all" });
                      void openInAtrium("finance", setView);
                    }}
                  >
                    Open Markets
                    <ArrowUpRight className="size-3" aria-hidden />
                  </button>
                </div>
              ) : null}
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

