"use client";

import { useDeferredValue } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchMarkets, VS_PARAM, type MarketSnapshot } from "@/lib/finance/prices";
import { rememberTape } from "@/lib/finance/sparks";
import { useAtrium } from "@/lib/state/store";
import { WATCH_CATALOG, type QuoteCcy } from "@/lib/core/types";
import { normalizeMarkets, regionOf } from "@/lib/core/region";
import { YAHOO_CORE_TAPE } from "@/lib/finance/yahoo";
import { isPseScreen, isYahooScreen } from "@/lib/finance/screener";
import { deskMarket, resolveIndexPair, unionYahooSymbols } from "@/lib/finance/desk-market";
import { parseFxPair } from "@/lib/finance/market-board";
import { writeLocal } from "@/lib/state/quota";

const MARKET_SNAP = "atrium.markets.snap";

function readSnap<T>(key: string): T | undefined {
  if (typeof localStorage === "undefined") return undefined;
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined;
  }
}

function writeSnap(key: string, value: unknown) {
  writeLocal(key, JSON.stringify(value));
}

function readValidMarketSnap(quoteCcy: QuoteCcy): MarketSnapshot | undefined {
  const snap = readSnap<{ ids: string[]; quoteCcy: QuoteCcy; data: MarketSnapshot }>(MARKET_SNAP);
  if (!snap?.data || snap.data.failed || !snap.data.quotes) return undefined;
  if (!Object.keys(snap.data.quotes).length) return undefined;
  if (snap.quoteCcy !== quoteCcy) return undefined;
  return snap.data;
}

export function useMarkets() {
  const watch = useAtrium((s) => s.watch);
  const quoteCcy = useAtrium((s) => s.quoteCcy);
  const financeOn = useAtrium((s) => s.modules.finance);
  const marketsOn = useAtrium((s) => s.marketPrefs.showMarkets !== false);
  const booksOn = useAtrium((s) => s.marketPrefs.showBooks !== false);
  const tab = useAtrium((s) => s.marketPrefs.tab);
  const screen = useAtrium((s) => s.marketPrefs.screen);
  const profile = useAtrium((s) => s.profile);
  const compareIndex = useAtrium((s) => s.marketPrefs.compareIndex);
  const baseIndex = useAtrium((s) => s.marketPrefs.baseIndex);
  const boardQuery = useAtrium((s) => s.boardQuery);
  const deferredQuery = useDeferredValue(boardQuery);
  const searching = deferredQuery.trim().length >= 2;
  const ids = watch
    .filter((w) => w.kind === "crypto" && !/-USD[T]?$/i.test(w.symbol))
    .map((w) => w.symbol);
  const fxPairs = [
    ...new Set([
      ...watch.filter((w) => w.kind === "fx").map((w) => w.symbol),
      ...(tab === "fx" && quoteCcy !== "PHP" && quoteCcy !== "USD"
        ? (["USD", "EUR", "GBP", "JPY", "CNY", "PHP", "SGD", "HKD", "KRW", "AUD", "CAD", "CHF"] as const)
            .filter((base) => base !== quoteCcy)
            .map((base) => `${base}${quoteCcy}`)
        : []),
    ]),
  ];
  const marketIds = normalizeMarkets(profile.markets, profile.region);
  const books = marketIds.map((id) => deskMarket(id));
  const hasPse = books.some((m) => m.pseHome);
  const foreign = books.find((m) => !m.pseHome);
  const primary = books[0] ?? deskMarket(profile.region);
  const pair = resolveIndexPair(marketIds, baseIndex, compareIndex);
  const wantYahoo = marketsOn;
  const yahoo = wantYahoo
    ? [
        ...new Set([
          ...YAHOO_CORE_TAPE,
          ...unionYahooSymbols(marketIds, pair.peer),
          pair.base,
          pair.peer,
          ...watch
            .filter(
              (w) =>
                w.kind === "global" ||
                w.kind === "cmdty" ||
                (w.kind === "crypto" && /-USD[T]?$/i.test(w.symbol)) ||
                (w.kind === "fx" && w.symbol.includes("=") && !parseFxPair(w.symbol)) ||
                /[.^]/.test(w.symbol),
            )
            .map((w) => w.symbol),
          ...(tab === "global" || searching
            ? WATCH_CATALOG.filter((w) => w.kind === "global").map((w) => w.symbol)
            : []),
          ...(tab === "cmdty" || searching
            ? WATCH_CATALOG.filter((w) => w.kind === "cmdty").map((w) => w.symbol)
            : []),
        ]),
      ]
    : [];
  const screener = marketsOn && tab === "screen" && isYahooScreen(screen) ? screen : undefined;
  const foreignIds = books.filter((m) => !m.pseHome).map((m) => m.id);
  const deskId = foreignIds[0] ?? primary.id;
  const yahooRegion = regionOf(deskId).yahoo;
  const wantPse =
    marketsOn &&
    (searching ||
      hasPse ||
      tab === "blue" ||
      tab === "reit" ||
      tab === "div" ||
      (tab === "screen" && isPseScreen(screen)) ||
      watch.some((w) => w.kind === "stock"));
  const wantHome =
    marketsOn &&
    Boolean(foreign) &&
    (searching || tab === "all" || tab === "watcher");
  const wantCrypto =
    marketsOn &&
    (searching ||
      tab === "crypto" ||
      tab === "watcher" ||
      tab === "all" ||
      watch.some((w) => w.kind === "crypto"));
  return useQuery({
    queryKey: ["markets", ids, quoteCcy, yahoo, fxPairs, wantPse, wantCrypto, wantHome, screener, yahooRegion, foreignIds],
    queryFn: async () => {
      const data = await fetchMarkets({
        data: { ids, vs: VS_PARAM[quoteCcy], yahoo, fxPairs, wantPse, wantCrypto, wantHome, screener, yahooRegion, desk: deskId, desks: foreignIds.length ? foreignIds : [deskId] },
      });
      const hasQuotes = Boolean(data.quotes && Object.keys(data.quotes).length > 0);
      if (data.failed && !hasQuotes) {
        throw new Error("Markets unavailable");
      }
      if (!data.failed && hasQuotes) {
        writeSnap(MARKET_SNAP, { ids, quoteCcy, data });
      }
      if (data.quotes) rememberTape(data.quotes);
      return data;
    },
    staleTime: 30_000,
    gcTime: 10 * 60_000,
    refetchInterval: marketsOn ? 60_000 : false,
    refetchOnWindowFocus: false,
    retry: 1,
    enabled: financeOn && (marketsOn || booksOn),
    initialData: () => readValidMarketSnap(quoteCcy),
    initialDataUpdatedAt: 0,
  });
}
