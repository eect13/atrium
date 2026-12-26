"use client";

import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Shuffle } from "lucide-react";
import { toast } from "sonner";
import { useAtrium } from "@/lib/state/store";
import { widgetLook, widgetOpts } from "@/lib/state/widget-prefs";
import { cn } from "@/lib/core/utils";
import { LOCAL_QUOTES, loadDeskQuotes, quoteFromStorageEvent, readQuoteSeed, readQuoteSession, writeQuoteSession } from "@/lib/quotes/quotes";
import { Skeleton } from "@/components/ui/skeleton";
import { QuoteAttribution } from "@/components/quotes/quote-attribution";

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
    return (
      <div className={cn("flex h-full min-h-20 flex-col justify-center gap-1.5", centered ? "items-center text-center" : "items-start text-left")}>
        <p className="text-sm text-muted-foreground">No quote this session.</p>
        <button
          type="button"
          data-no-drag
          className="inline-flex min-h-9 items-center gap-1.5 rounded-md px-2 font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground hover:bg-muted hover:text-foreground"
          onClick={() => void shuffle()}
        >
          <Shuffle className="size-3" aria-hidden />
          Shuffle
        </button>
      </div>
    );
  }
  return (
    <div className={cn("flex h-full min-h-0 flex-col justify-between", compact ? "gap-1.5" : "gap-2")} data-quote-variant={variant}>
      <div className="scroll-auto flex min-h-0 flex-1 flex-col">
        <div className={cn("my-auto -translate-y-1.5 flex flex-col py-1", centered && "items-center text-center")}>
          <div aria-hidden className={cn("bg-foreground/25", compact ? "mb-1.5 h-0.5 w-5" : "mb-2.5 h-0.5 w-6")} />
          <p className={cn("max-w-prose font-display", compact ? "line-clamp-3 text-[13px] leading-[1.45] md:text-[14px]" : "line-clamp-5 text-[15px] leading-[1.5] md:text-[16px]")}>{text}</p>
        </div>
      </div>
      <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border/45 pt-1.5">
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

