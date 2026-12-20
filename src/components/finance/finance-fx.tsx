"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowLeftRight, Star } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { CCY_META, deskZone, phpQuote } from "@/lib/core/format";
import type { BookFx } from "@/lib/finance/books";
import { fxPairItem } from "@/lib/finance/market-board";
import type { MarketQuote } from "@/lib/finance/prices";
import { BOOK_CCY, WATCH_CATALOG, type BookCcy, type WatchItem } from "@/lib/core/types";
import { Chip, FIELD_SELECT } from "../ui/chip";
import { fxToPhp } from "./finance-market-bits";

const CONVERTER_CRYPTO_IDS = [
  "bitcoin",
  "ethereum",
  "solana",
  "ripple",
  "binancecoin",
  "dogecoin",
  "cardano",
  "avalanche-2",
  "chainlink",
  "the-open-network",
  "sui",
  "tether",
  "usd-coin",
] as const;

const PRESETS: Array<{ label: string; from: string; to: string }> = [
  { label: "USD → PHP", from: "USD", to: "PHP" },
  { label: "CNY → PHP", from: "CNY", to: "PHP" },
  { label: "USD → CNY", from: "USD", to: "CNY" },
  { label: "BTC → USD", from: "crypto:bitcoin", to: "USD" },
  { label: "BTC → PHP", from: "crypto:bitcoin", to: "PHP" },
  { label: "ETH → USD", from: "crypto:ethereum", to: "USD" },
];

const QUICK_AMOUNTS = ["1", "10", "100", "1000"] as const;

function isCryptoUnit(u: string): boolean {
  return u.startsWith("crypto:");
}

function cryptoIdOf(u: string): string {
  return u.slice("crypto:".length);
}

function formatConverted(value: number, targetUnit: string, locale: string): string {
  if (!Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  if (isCryptoUnit(targetUnit)) {
    const maxDigits = abs >= 100 ? 2 : abs >= 1 ? 4 : abs >= 0.01 ? 6 : 8;
    return value.toLocaleString(locale, { minimumFractionDigits: 0, maximumFractionDigits: maxDigits });
  }
  const maxDigits = abs === 0 ? 2 : abs >= 100 ? 2 : abs >= 1 ? 4 : abs >= 0.01 ? 4 : 6;
  return value.toLocaleString(locale, { minimumFractionDigits: abs >= 1 ? 2 : 0, maximumFractionDigits: maxDigits });
}

function unitCode(u: string, cryptoMeta: Map<string, { ticker: string; name: string }>): string {
  if (isCryptoUnit(u)) return cryptoMeta.get(cryptoIdOf(u))?.ticker ?? cryptoIdOf(u).toUpperCase();
  return u;
}

function unitPhpValue(u: string, fx: BookFx | null | undefined, quotes?: Record<string, MarketQuote>): number {
  if (!fx || !(fx.usdphp > 0)) return 0;
  if (isCryptoUnit(u)) {
    const id = cryptoIdOf(u);
    const q = quotes?.[id];
    if (q?.php && q.php > 0) return q.php;
    if (q?.usd && q.usd > 0) return q.usd * fx.usdphp;
    return 0;
  }
  return fxToPhp(u, fx);
}

export function FxConverter({
  fx,
  quotes,
  autoOpen = false,
  defaultFrom = "USD",
  defaultTo = "PHP",
  onWatchPair,
  isWatching,
}: {
  fx?: BookFx | null;
  quotes?: Record<string, MarketQuote>;
  autoOpen?: boolean;
  defaultFrom?: string;
  defaultTo?: string;
  onWatchPair?: (item: WatchItem) => void;
  isWatching?: (item: WatchItem) => boolean;
}) {
  const [fromUnit, setFromUnit] = useState<string>(defaultFrom);
  const [toUnit, setToUnit] = useState<string>(defaultTo);
  const [fxAmt, setFxAmt] = useState("100");
  const [fxOpen, setFxOpen] = useState(autoOpen);
  useEffect(() => {
    if (autoOpen) setFxOpen(true);
  }, [autoOpen]);

  const cryptoOptions = useMemo(() => {
    return CONVERTER_CRYPTO_IDS.map((id) => {
      const cat = WATCH_CATALOG.find((w) => w.kind === "crypto" && w.symbol === id);
      const q = quotes?.[id];
      return {
        id,
        ticker: q?.label ?? cat?.label ?? id.toUpperCase(),
        name: q?.name ?? cat?.name ?? id,
      };
    });
  }, [quotes]);

  const cryptoMeta = useMemo(
    () => new Map(cryptoOptions.map((c) => [c.id, { ticker: c.ticker, name: c.name }])),
    [cryptoOptions],
  );

  const hasFx = Boolean(fx && fx.usdphp > 0);
  const fromPhp = unitPhpValue(fromUnit, fx, quotes);
  const toPhp = unitPhpValue(toUnit, fx, quotes);
  const amtNum = Number(fxAmt);
  const unitRate = fromPhp > 0 && toPhp > 0 ? fromPhp / toPhp : 0;
  const invRate = unitRate > 0 ? 1 / unitRate : 0;
  const converted = unitRate > 0 && Number.isFinite(amtNum) ? amtNum * unitRate : 0;
  const locale = deskZone().locale;
  const fromCode = unitCode(fromUnit, cryptoMeta);
  const toCode = unitCode(toUnit, cryptoMeta);

  const watchCandidate = useMemo<WatchItem | null>(() => {
    if (!onWatchPair) return null;
    if (!isCryptoUnit(fromUnit) && !isCryptoUnit(toUnit) && fromUnit !== toUnit) {
      const id = `${fromUnit}${toUnit}`;
      const existing = WATCH_CATALOG.find((w) => w.kind === "fx" && w.symbol === id);
      return existing ?? fxPairItem(fromUnit as BookCcy, toUnit as BookCcy);
    }
    if (isCryptoUnit(fromUnit)) {
      const id = cryptoIdOf(fromUnit);
      return WATCH_CATALOG.find((w) => w.kind === "crypto" && w.symbol === id) ?? null;
    }
    if (isCryptoUnit(toUnit)) {
      const id = cryptoIdOf(toUnit);
      return WATCH_CATALOG.find((w) => w.kind === "crypto" && w.symbol === id) ?? null;
    }
    return null;
  }, [fromUnit, toUnit, onWatchPair]);

  const alreadyWatching = watchCandidate && isWatching ? isWatching(watchCandidate) : false;

  const usdRateLine = useMemo(() => {
    if (!hasFx || !fx) return null;
    const parts: string[] = [`USD/PHP ${phpQuote(fx.usdphp)}`];
    const cnyPhp = fxToPhp("CNY", fx);
    if (cnyPhp > 0) parts.push(`CNY/PHP ${phpQuote(cnyPhp)}`);
    const btc = quotes?.bitcoin;
    if (btc?.usd && btc.usd > 0) {
      parts.push(`BTC/USD $${Math.round(btc.usd).toLocaleString("en-US")}`);
    }
    return parts.join(" · ");
  }, [hasFx, fx, quotes]);

  return (
    <Card className="mb-4">
      <CardHeader className="flex-row items-center justify-between space-y-0">
        <CardTitle>FX & crypto converter</CardTitle>
        <Chip active={fxOpen} onClick={() => setFxOpen((v) => !v)}>
          {fxOpen ? "Hide" : "Show"}
        </Chip>
      </CardHeader>
      {fxOpen ? (
        <CardContent className="space-y-3">
          <div className="scroll-auto flex flex-nowrap gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap">
            {PRESETS.map((p) => (
              <Chip
                key={p.label}
                active={fromUnit === p.from && toUnit === p.to}
                onClick={() => {
                  setFromUnit(p.from);
                  setToUnit(p.to);
                }}
              >
                {p.label}
              </Chip>
            ))}
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="fx-amt">Amount</Label>
              <div className="flex items-center gap-1">
                {QUICK_AMOUNTS.map((a) => (
                  <button
                    key={a}
                    type="button"
                    className={`min-h-7 rounded-md border px-2 text-xs tabular-nums transition-colors ${
                      fxAmt === a
                        ? "border-primary bg-primary/15 text-foreground"
                        : "border-border text-muted-foreground hover:text-foreground"
                    }`}
                    onClick={() => setFxAmt(a)}
                  >
                    {Number(a).toLocaleString("en-US")}
                  </button>
                ))}
              </div>
            </div>
            <Input
              id="fx-amt"
              className="h-11 tabular-nums"
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              value={fxAmt}
              onChange={(e) => setFxAmt(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
            <div className="min-w-0 space-y-1">
              <Label htmlFor="fx-from">From</Label>
              <select
                id="fx-from"
                className={FIELD_SELECT}
                value={fromUnit}
                onChange={(e) => setFromUnit(e.target.value)}
              >
                <optgroup label="Fiat currencies">
                  {BOOK_CCY.map((u) => (
                    <option key={u} value={u}>
                      {u} — {CCY_META[u].name}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Crypto">
                  {cryptoOptions.map((c) => (
                    <option key={c.id} value={`crypto:${c.id}`}>
                      {c.ticker} — {c.name}
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>
            <button
              type="button"
              className="inline-flex size-11 items-center justify-center rounded-md border border-border text-muted-foreground hover:text-foreground"
              aria-label="Swap currencies"
              onClick={() => {
                setFromUnit(toUnit);
                setToUnit(fromUnit);
              }}
            >
              <ArrowLeftRight className="size-4" />
            </button>
            <div className="min-w-0 space-y-1">
              <Label htmlFor="fx-to">To</Label>
              <select
                id="fx-to"
                className={FIELD_SELECT}
                value={toUnit}
                onChange={(e) => setToUnit(e.target.value)}
              >
                <optgroup label="Fiat currencies">
                  {BOOK_CCY.map((u) => (
                    <option key={u} value={u}>
                      {u} — {CCY_META[u].name}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Crypto">
                  {cryptoOptions.map((c) => (
                    <option key={c.id} value={`crypto:${c.id}`}>
                      {c.ticker} — {c.name}
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>
          </div>
          <div className="flex flex-wrap items-end justify-between gap-3 pt-1">
            <div className="min-w-0">
              <p className="font-display text-3xl tabular-nums">
                {fx === undefined ? (
                  <Skeleton className="inline-block h-8 w-36" />
                ) : (
                  <>
                    {hasFx && unitRate > 0 ? formatConverted(converted, toUnit, locale) : "—"}{" "}
                    <span className="text-sm text-muted-foreground">{toCode}</span>
                  </>
                )}
              </p>
              {hasFx && unitRate > 0 ? (
                <p className="mt-1 text-xs tabular-nums text-muted-foreground">
                  1 {fromCode} = {formatConverted(unitRate, toUnit, locale)} {toCode}
                  {invRate > 0 && fromCode !== toCode
                    ? ` · 1 ${toCode} = ${formatConverted(invRate, fromUnit, locale)} ${fromCode}`
                    : ""}
                </p>
              ) : null}
            </div>
            {watchCandidate && onWatchPair ? (
              <button
                type="button"
                className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-md border border-border px-3 text-xs text-muted-foreground hover:text-foreground disabled:opacity-60"
                disabled={alreadyWatching}
                onClick={() => onWatchPair(watchCandidate)}
              >
                <Star className={alreadyWatching ? "size-3.5 fill-primary text-primary" : "size-3.5"} />
                {alreadyWatching ? `Watching ${watchCandidate.label}` : `Watch ${watchCandidate.label}`}
              </button>
            ) : null}
          </div>
          {usdRateLine ? (
            <p className="text-xs tabular-nums text-muted-foreground">{usdRateLine}</p>
          ) : fx !== undefined ? (
            <p className="text-xs text-muted-foreground">FX rates unavailable — retry or check connection.</p>
          ) : null}
        </CardContent>
      ) : (
        <CardContent>
          <p className="text-sm text-muted-foreground">
            Convert across 50 world currencies (including CNY, USD, PHP, EUR, JPY, SGD) and live crypto (BTC, ETH, SOL, USDT).
          </p>
        </CardContent>
      )}
    </Card>
  );
}
