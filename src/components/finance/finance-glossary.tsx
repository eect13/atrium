"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { HelpCircle } from "lucide-react";
import { cn } from "@/lib/core/utils";

/** Plain-English glossary for CFA desk metrics, technical levels, and index terms. */
export const FINANCE_GLOSSARY: Record<string, { title: string; meaning: string; howToRead: string }> = {
  PE: {
    title: "Price-to-Earnings (P/E)",
    meaning: "How many years of current annual earnings you are paying for one share.",
    howToRead: "Lower can mean cheaper (or slower growth); compare against peers in the same sector rather than across unrelated industries.",
  },
  "E/P": {
    title: "Earnings Yield (E/P)",
    meaning: "The inverse of P/E (1 ÷ P/E) — annual profit generated per peso/dollar invested.",
    howToRead: "Higher means more earnings per unit of price. Helpful to compare directly against bond or time-deposit yields.",
  },
  "P/B": {
    title: "Price-to-Book (P/B)",
    meaning: "Share price divided by net accounting book value (equity) per share.",
    howToRead: "Under 1.0x means trading below stated net asset value. Key metric for banks and REITs alongside ROE.",
  },
  Yield: {
    title: "Dividend Yield",
    meaning: "Trailing annual cash dividends divided by the current share price.",
    howToRead: "Higher pays more cash income, but unusually high yields can warn of a price drop or an unsustainable payout.",
  },
  ROE: {
    title: "Return on Equity (ROE)",
    meaning: "Net income divided by shareholders' equity — how efficiently the business compounds owners' capital.",
    howToRead: "Sustained 12–15%+ is solid for banks; compare alongside P/B to see whether you're paying fairly for that return.",
  },
  NIM: {
    title: "Net Interest Margin (NIM)",
    meaning: "Spread between what a bank earns on loans/investments and what it pays on deposits.",
    howToRead: "Higher NIM signals stronger core lending profitability; falling NIM can signal tighter competition or rate cuts.",
  },
  NPL: {
    title: "Non-Performing Loans (NPL Ratio)",
    meaning: "Percentage of a bank's loan book that is overdue or impaired.",
    howToRead: "Lower is healthier. A rising NPL ratio means borrowers are under stress and credit losses may increase.",
  },
  CET1: {
    title: "Common Equity Tier 1 (CET1)",
    meaning: "Core loss-absorbing capital buffer held by a bank against risk-weighted assets.",
    howToRead: "Higher means a stronger safety cushion (regulators typically require ~10%+ in PH; 13%+ is comfortable).",
  },
  "PSEi wt": {
    title: "PSEi Index Weight",
    meaning: "This stock's percentage share of the 30-member Philippine Stock Exchange Index.",
    howToRead: "Heavier weights move the main index more and attract larger passive/institutional fund flows.",
  },
  "52w": {
    title: "52-Week Range Position",
    meaning: "Where today's price sits between its lowest (0%) and highest (100%) price over the past year.",
    howToRead: "Near 0% is close to yearly lows; near 100% is testing yearly highs.",
  },
  Vol: {
    title: "Trading Volume / Turnover",
    meaning: "How much value or shares traded in the session.",
    howToRead: "Higher liquidity makes it easier to enter or exit without moving the price.",
  },
  "52w chg": {
    title: "1-Year Price Change",
    meaning: "Percentage gain or loss over the last 52 weeks (price only, excluding dividends).",
    howToRead: "Shows medium-term trend direction; combine with valuation so you don't chase overextended runs.",
  },
  SMA50: {
    title: "50-Day Simple Moving Average",
    meaning: "Average closing price over the past 50 trading sessions (~10 weeks).",
    howToRead: "Price above SMA50 suggests an intermediate uptrend; price below suggests weakness or consolidation.",
  },
  RSI: {
    title: "Relative Strength Index (14-day)",
    meaning: "Momentum oscillator from 0 to 100 measuring recent speed of gains vs losses.",
    howToRead: "Above 70 is stretched/overbought; below 30 is stretched/oversold; 40–60 is neutral.",
  },
  IndexLink: {
    title: "Correlation (r) & Beta (β)",
    meaning: "r (−1 to +1) measures how closely this stock moves with the index; β measures how big its swings are relative to the index.",
    howToRead: "β > 1 moves more sharply than the index (higher volatility); β < 1 is calmer/defensive. r near 0 moves independently.",
  },
  Levels: {
    title: "Support (S), Pivot (P) & Resistance (R)",
    meaning: "Reference price zones derived from the recent high/low range: Support is the floor, Pivot is the midpoint, Resistance is the ceiling.",
    howToRead: "Buyers often step in near Support; sellers often appear near Resistance. A clean break signals a range shift.",
  },
  Standpoint: {
    title: "Tape Standpoint (Bias)",
    meaning: "Short-term session posture (Bullish / Neutral / Bearish) based on current price action and tape range — not financial advice.",
    howToRead: "Use as a quick read of current momentum alongside Valuation and Risk invalidation levels.",
  },
  CfaDesk: {
    title: "CFA-Style Desk Note",
    meaning: "Combines public valuation multiples, price tape, index weight, and reported bank ratios into one structured summary.",
    howToRead: "It is a decision aid, not a price target or buy/sell recommendation. Always review the Gaps & Risk notes.",
  },
  Weighting: {
    title: "Free-Float Index Weighting & MTAR",
    meaning: "PSEi weights companies by publicly tradable shares (free float), not total shares. MTAR is the minimum turnover liquidity rule for index membership.",
    howToRead: "Higher index weight means bigger impact during index rebalances and foreign fund flows.",
  },
  Inverse: {
    title: "Inverse Exchange Rate",
    meaning: "How many units of the base currency equal 1 unit of the quote currency (1 ÷ spot rate).",
    howToRead: "Useful when converting in the opposite direction — e.g. CNY/PHP shows pesos per yuan while the inverse shows yuan per peso.",
  },
  Spot: {
    title: "Spot Exchange Rate",
    meaning: "Current indicative mid-market conversion rate between the base and quote currency.",
    howToRead: "Bank/remittance spreads typically sit slightly above or below the mid-market spot rate.",
  },
  Range24h: {
    title: "24-Hour High–Low Range",
    meaning: "Where the current price sits between its lowest (0%) and highest (100%) print over the past 24 hours.",
    howToRead: "Crypto trades 24/7, so this bar shows intraday volatility relative to the last day.",
  },
  Mcap: {
    title: "Market Capitalization",
    meaning: "Total market value of all circulating supply (price × circulating supply).",
    howToRead: "Larger caps tend to be more liquid and less volatile than smaller-cap tokens.",
  },
};

export function glossaryFor(label: string) {
  if (FINANCE_GLOSSARY[label]) return FINANCE_GLOSSARY[label];
  if (/52w/i.test(label)) return FINANCE_GLOSSARY["52w"];
  if (/spark|3m|1m|6m|1y|1w|1d/i.test(label)) {
    return {
      title: `${label} Range Position`,
      meaning: `Where the latest price sits inside its observed ${label} high–low range.`,
      howToRead: "0% is at the bottom of the observed range; 100% is at the top.",
    };
  }
  return undefined;
}

/**
 * Hover + Tap accessible explanation popover.
 * Works on desktop mouse hover, keyboard focus, AND mobile tap (unlike hover-only tooltips).
 */
export function MetricTip({
  term,
  label,
  className,
  children,
}: {
  term: string;
  label?: string;
  className?: string;
  children?: ReactNode;
}) {
  const entry = glossaryFor(term);
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const ac = new AbortController();
    document.addEventListener(
      "pointerdown",
      (e) => {
        if (!wrap.current?.contains(e.target as Node)) {
          setOpen(false);
          setPinned(false);
        }
      },
      { signal: ac.signal },
    );
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Escape") {
          setOpen(false);
          setPinned(false);
        }
      },
      { signal: ac.signal },
    );
    return () => ac.abort();
  }, [open]);

  if (!entry) return <span className={className}>{children ?? label ?? term}</span>;

  return (
    <span
      ref={wrap}
      className={cn("relative inline-flex items-center", className)}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => {
        if (!pinned) setOpen(false);
      }}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={`Explain ${entry.title}`}
        className="inline-flex items-center gap-1 rounded-sm text-left underline decoration-dotted decoration-muted-foreground/60 underline-offset-4 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={(e) => {
          e.stopPropagation();
          setPinned((p) => {
            const next = !p;
            setOpen(next);
            return next;
          });
        }}
      >
        <span>{children ?? label ?? term}</span>
        <HelpCircle className="size-3 shrink-0 opacity-70" aria-hidden />
      </button>
      {open ? (
        <span
          id={id}
          role="tooltip"
          data-why-popover=""
          className="absolute bottom-full left-0 z-50 mb-1.5 block w-64 max-w-[min(17rem,calc(100vw-2rem))] rounded-lg border border-border bg-card p-3 text-left text-xs normal-case tracking-normal text-card-foreground shadow-[var(--shadow-float)]"
        >
          <span className="block font-semibold text-foreground">{entry.title}</span>
          <span className="mt-1 block leading-relaxed text-muted-foreground">{entry.meaning}</span>
          <span className="mt-1.5 block border-t border-border/70 pt-1.5 leading-relaxed text-foreground/90">
            {entry.howToRead}
          </span>
        </span>
      ) : null}
    </span>
  );
}
