"use client";

import { useEffect, useState } from "react";
import { FloatBtn } from "@/components/floats/desk-chrome";
import { FINANCE_PANE_EVENT, takeFinancePane, type FinancePaneKind } from "@/lib/state/widget-menu";
import { useAtrium } from "@/lib/state/store";
import { FinanceBooks } from "./finance-books";
import { Chip } from "../ui/chip";
import { FinanceMarkets } from "./finance-markets";
import { FinanceOptions } from "./finance-options";

type Pane = "books" | "markets" | "options";

function clampPane(
  pane: Pane,
  marketsOn: boolean,
  booksOn: boolean,
  home: "books" | "markets",
): Pane {
  if (pane === "options") return "options";
  if (pane === "markets" && marketsOn) return "markets";
  if (pane === "books" && booksOn) return "books";
  if (home === "markets" && marketsOn) return "markets";
  if (booksOn) return "books";
  if (marketsOn) return "markets";
  return "options";
}

export function FinanceView() {
  const booksName = useAtrium((s) => s.books.name);
  const prefs = useAtrium((s) => s.marketPrefs);
  const boardFocus = useAtrium((s) => s.boardFocus);
  const marketsOn = prefs.showMarkets !== false;
  const booksOn = prefs.showBooks !== false;
  const home = prefs.home === "books" ? "books" : "markets";
  const [pane, setPane] = useState<Pane>(() => clampPane(home, marketsOn, booksOn, home));
  const shown = clampPane(pane, marketsOn, booksOn, home);

  useEffect(() => {
    setPane((p) => clampPane(p, marketsOn, booksOn, home));
  }, [marketsOn, booksOn, home]);

  useEffect(() => {
    if (boardFocus && marketsOn) setPane("markets");
  }, [boardFocus, marketsOn]);

  useEffect(() => {
    const pending = takeFinancePane();
    if (pending) setPane(clampPane(pending, marketsOn, booksOn, home));
    const onPane = (ev: Event) => {
      const next = (ev as CustomEvent<FinancePaneKind>).detail || takeFinancePane();
      if (next) setPane(clampPane(next, marketsOn, booksOn, home));
    };
    window.addEventListener(FINANCE_PANE_EVENT, onPane);
    return () => window.removeEventListener(FINANCE_PANE_EVENT, onPane);
  }, [marketsOn, booksOn, home]);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2 border-b border-border/50 pb-3">
        <div className="min-w-0">
          <h2 className="font-display text-xl font-medium tracking-tight sm:text-2xl">
            {shown === "markets"
              ? "Markets"
              : shown === "options"
                ? "Options"
                : booksName}
          </h2>
          <p className="hidden font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground sm:block">
            {shown === "markets"
              ? "Watcher · tape · converter"
              : shown === "options"
                ? "Cash tabs · board · backup"
                : "Register · wallet · backup"}
          </p>
        </div>
        <div className="grow" />
        <div className="flex flex-wrap gap-2">
          {marketsOn ? (
            <Chip active={shown === "markets"} onClick={() => setPane("markets")}>
              Markets
            </Chip>
          ) : null}
          {booksOn ? (
            <Chip active={shown === "books"} onClick={() => setPane("books")}>
              Books
            </Chip>
          ) : null}
          <Chip active={shown === "options"} onClick={() => setPane("options")}>
            Options
          </Chip>
        </div>
        <FloatBtn kind="finance" />
      </div>
      {shown === "markets" ? (
        <FinanceMarkets />
      ) : shown === "books" ? (
        <FinanceBooks />
      ) : (
        <FinanceOptions />
      )}
    </div>
  );
}
