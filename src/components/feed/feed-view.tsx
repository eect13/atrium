"use client";

import { useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";
import { Bookmark, BookmarkCheck, EyeOff, NotebookPen, Rss, Search } from "lucide-react";
import { FloatBtn } from "@/components/floats/desk-chrome";
import { OverflowMenu } from "@/components/ui/overflow-menu";
import { groupItems } from "@/lib/core/menu-groups";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { onExternalAnchorClick } from "@/lib/core/http";
import { NOTE_COLORS, uid } from "@/lib/core/format";
import { stripHtmlText, tagStory } from "@/lib/feed/headline";
import { FEED_ALL, feedDigest, feedSummary, interestStock, interestSuggestions, storiesFor, storyKey, withHub, withoutHub, type StockRef } from "@/lib/feed/feed";
import { fetchRelatedStories, stockNewsKey } from "@/lib/finance/research";
import { FEED_HOOK_EVENT, takeFeedHook, type FeedHookKind } from "@/lib/state/widget-menu";
import { useAtrium } from "@/lib/state/store";
import { WATCH_CATALOG, type NewsItem } from "@/lib/core/types";
import { Chip } from "../ui/chip";
import { FeedSources } from "./feed-sources";
import { FeedOptions, FeedSaved, FeedTopics } from "./feed-topics";
import {
  CurateDialog,
  DigestDialog,
  DigestHero,
  InterestDialog,
  SourceLine,
  StoryTag,
  SummaryBlock,
} from "./feed-panels";

const EYEBROW = "font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground";

type Hook = "sources" | "digest" | "curate" | "interest" | null;

/** Feed (was News) — layout B: interest chips in the topbar → digest hero → summary → stories, with a hub rail. */
export function FeedView({
  items,
  allItems,
  onRefresh,
  loading,
  error = false,
  errorMessage,
  missed = [],
}: {
  items: NewsItem[];
  /** Every story fetched (uncapped); Topics ranks these (Card 188 / Scout 186 §5.1). */
  allItems?: NewsItem[];
  onRefresh: () => void;
  loading: boolean;
  error?: boolean;
  errorMessage?: string;
  missed?: string[];
}) {
  const { feeds, enableStarterFeeds, newsQuery, setNewsQuery, prefs, updateFeed, watch, pane, setPane } = useAtrium(
    useShallow((s) => ({
      feeds: s.feeds,
      enableStarterFeeds: s.enableStarterFeeds,
      newsQuery: s.newsQuery,
      setNewsQuery: s.setNewsQuery,
      prefs: s.feedPrefs,
      updateFeed: s.updateFeed,
      watch: s.watch,
      pane: s.feedPane,
      setPane: s.setFeedPane,
    })),
  );
  const [hook, setHook] = useState<Hook>(null);
  useEffect(() => {
    const pending = takeFeedHook();
    if (pending) setHook(pending);
    const onHook = (ev: Event) => {
      const detail = (ev as CustomEvent<FeedHookKind>).detail;
      if (detail === "curate" || detail === "digest" || detail === "sources") {
        takeFeedHook();
        setHook(detail);
      }
    };
    window.addEventListener(FEED_HOOK_EVENT, onHook);
    return () => window.removeEventListener(FEED_HOOK_EVENT, onHook);
  }, []);
  const onCount = feeds.filter((f) => f.enabled).length;
  const interest = prefs.interest;
  // Stock-scoped interests: `$TICKER`, an UPPERCASE ticker, or an exact company name resolve to a stock.
  const catalog = useMemo<StockRef[]>(() => [...watch, ...WATCH_CATALOG], [watch]);
  const stockOf = useCallback((i: string) => interestStock(i, catalog), [catalog]);
  const stock = interest !== FEED_ALL ? stockOf(interest) : null;
  const stockNews = useQuery({
    queryKey: stock ? stockNewsKey(stock) : ["stock-news", "none"],
    queryFn: () => fetchRelatedStories({ data: { label: stock!.label, symbol: stock!.symbol, name: stock!.name, kind: stock!.kind } }),
    enabled: Boolean(stock),
    staleTime: 5 * 60_000,
    gcTime: 60 * 60_000,
    retry: 1,
  });
  // Harvested stock copy joins the RSS pool; storiesFor keeps only stories about the stock either way.
  const pool = useMemo(() => {
    const d = stock ? stockNews.data : undefined;
    if (!d) return items;
    const seen = new Set(items.map((n) => n.link));
    const extra: NewsItem[] = [...d.facts, ...d.rumors, ...d.earlier]
      .filter((r) => r.link && !seen.has(r.link) && (seen.add(r.link), true))
      .map((r) => ({ title: r.title, link: r.link, desc: r.desc, date: r.date, src: r.src, category: "markets" }));
    return [...items, ...extra].sort((a, b) => (Date.parse(b.date || "") || 0) - (Date.parse(a.date || "") || 0));
  }, [items, stock, stockNews.data]);
  const deferredQuery = useDeferredValue(newsQuery);
  const [visibleCount, setVisibleCount] = useState(36);
  useEffect(() => {
    setVisibleCount(36);
  }, [interest, deferredQuery]);
  const shown = useMemo(() => storiesFor(pool, prefs, deferredQuery, stockOf), [pool, prefs, deferredQuery, stockOf]);
  const inInterest = useMemo(() => storiesFor(pool, prefs, "", stockOf), [pool, prefs, stockOf]);
  const digest = useMemo(() => feedDigest(pool, prefs, 3, stockOf), [pool, prefs, stockOf]);
  const summary = useMemo(() => feedSummary(inInterest, interest), [inInterest, interest]);
  const suggestions = useMemo(() => interestSuggestions(items, prefs.interests), [items, prefs.interests]);
  const hero = shown[0];
  const rest = shown.slice(1);
  const q = newsQuery.trim();
  const open = (h: Hook) => {
    setHook(h);
  };
  const setOpen = (h: Exclude<Hook, null>) => (v: boolean) => setHook(v ? h : null);

  const savedUrls = useMemo(() => new Set(prefs.hub.map((h) => h.url)), [prefs.hub]);

  function toggleSaveStory(n: NewsItem) {
    const hit = prefs.hub.find((h) => h.url === n.link);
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
        topic: interest !== FEED_ALL ? interest : undefined,
        stockOf,
      }),
    );
    toast("Saved", { action: { label: "Undo", onClick: () => updateFeed((f) => withoutHub(f, id)) } });
  }

  function clipStoryToNote(n: NewsItem) {
    const st = useAtrium.getState();
    const topY = st.notes.filter((note) => !note.pinned).reduce((m, note) => Math.min(m, note.y), 0) - 10;
    const z = st.notes.reduce((m, note) => Math.max(m, note.z), 1) + 1;
    st.addNote({
      id: uid(),
      title: n.title,
      text: [n.src, n.link].filter(Boolean).join("\n"),
      color: NOTE_COLORS[0]!,
      x: 0,
      y: topY,
      z,
      w: 280,
      h: 240,
      pinned: false,
    });
    toast("Clipped to Notes", {
      action: {
        label: "Open",
        onClick: () => {
          const cur = useAtrium.getState();
          if (!cur.modules.notes) cur.toggleModule("notes");
          cur.setView("notes");
        },
      },
    });
  }

  function hideStory(n: NewsItem) {
    updateFeed((f) => ({
      ...f,
      hidden: f.hidden.includes(n.link) ? f.hidden : [n.link, ...f.hidden],
    }));
    toast("Story hidden", {
      action: {
        label: "Undo",
        onClick: () => updateFeed((f) => ({ ...f, hidden: f.hidden.filter((u) => u !== n.link) })),
      },
    });
  }

  const stockFailed = Boolean(stock && stockNews.isError && !shown.length);
  const emptyCopy = error
    ? errorMessage || "Couldn’t reach those sources."
    : stockFailed
      ? `Couldn’t load stories about ${stock!.label}.`
      : q
        ? `No stories matching “${q}”.`
        : stock
          ? stockNews.isFetching
            ? `Looking for stories about ${stock.label}…`
            : `No stories about ${stock.label} yet — unrelated headlines stay out.`
          : interest !== FEED_ALL
            ? `No stories for ${interest} yet. Pick All or edit the interest.`
          : "No stories from the sources on. Try another source or Refresh.";

  const roomy = prefs.comfortableDensity !== false;
  const storyGap = roomy ? "space-y-3" : "space-y-1.5";
  const storyPad = roomy ? "pb-3" : "pb-1.5";
  const cardPad = roomy ? "p-4" : "p-3";
  const cardMin = roomy ? "min-h-36" : "min-h-28";
  const gridGap = roomy ? "gap-4" : "gap-2";
  const restGap = roomy ? "gap-3" : "gap-2";

  const chips = (
    <div className="scroll-auto flex min-w-0 flex-nowrap gap-2 overflow-x-auto pb-1 lg:justify-end lg:pb-0" role="group" aria-label="Interests">
      <Chip active={interest === FEED_ALL} onClick={() => updateFeed((p) => ({ ...p, interest: FEED_ALL }))}>
        All
      </Chip>
      {prefs.interests.map((i) => (
        <Chip key={i} active={interest === i} onClick={() => updateFeed((p) => ({ ...p, interest: i }))}>
          {i}
        </Chip>
      ))}
      <Chip active={false} onClick={() => open("interest")} className="min-w-11 justify-center border-dashed">
        <span aria-hidden>+</span>
        <span className="sr-only">Add or edit interests</span>
      </Chip>
    </div>
  );

  const latest = (
    <>
      {/* Latest topbar: interest chips · hooks (Sources / Digest / Curate). */}
      <header className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border pb-2.5 lg:flex-nowrap">
        <div className="order-last w-full min-w-0 lg:order-none lg:w-auto lg:flex-1">{chips}</div>
        <div className="ml-auto flex shrink-0 items-center gap-2 lg:ml-0">
          <div className="hidden items-center gap-2 md:flex">
            {prefs.showSourcesStrip ? (
              <Button variant="outline" className="min-h-11" onClick={() => open("sources")}>
                {onCount ? `Sources · ${onCount}` : "Sources"}
              </Button>
            ) : null}
            <Button variant="outline" className="min-h-11" onClick={() => open("digest")}>
              Digest
            </Button>
            <Button variant="outline" className="min-h-11" onClick={() => open("curate")}>
              Curate
            </Button>
          </div>
          <div className="flex items-center gap-2 md:hidden">
            {prefs.showSourcesStrip ? (
              <Button variant="outline" size="icon" className="size-11" aria-label={`Sources${onCount ? `, ${onCount} on` : ""}`} onClick={() => open("sources")}>
                <Rss />
              </Button>
            ) : null}
            <OverflowMenu
              label="Feed menu"
              menuClassName="w-44"
              items={groupItems({ create: [{ label: "Digest…", onSelect: () => open("digest") }, { label: "Curate…", onSelect: () => open("curate") }, { label: "Refresh", onSelect: onRefresh }] })}
            />
          </div>
          <FloatBtn kind="news" />
        </div>
      </header>

      {missed.length && !error ? (
        <p className="mb-3 text-sm text-muted-foreground">
          {missed.length === 1
            ? `${missed[0]} didn’t answer. The rest of the feed is still here.`
            : `${missed.length} sources didn’t answer (${missed.slice(0, 4).join(", ")}${missed.length > 4 ? "…" : ""}). The rest of the feed is still here.`}
        </p>
      ) : null}

      <div className="grid gap-3 lg:items-start">
        <div className="min-w-0 space-y-3">
          {!onCount && !items.length ? (
            <section className="rounded-xl bg-card p-5 shadow-[var(--shadow-border)]">
              <p className={EYEBROW}>Daily digest</p>
              <p className="font-display mt-1 text-xl font-medium tracking-tight">No sources on</p>
              <p className="mt-2 text-sm text-muted-foreground">
                Sources stay off until you pick them. One tap turns on a starter set for this desk.
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button
                  className="min-h-11"
                  onClick={() => {
                    enableStarterFeeds();
                    toast("Starter sources on");
                    onRefresh();
                  }}
                >
                  Use starter sources
                </Button>
                <Button variant="outline" className="min-h-11" onClick={() => open("sources")}>
                  Open Sources
                </Button>
              </div>
            </section>
          ) : (
            <>
              <DigestHero lines={digest} prefs={prefs} loading={loading || stockNews.isFetching} onSettings={() => open("digest")} />
              {prefs.showSummary ? (
                <SummaryBlock summary={summary} interest={interest} sourcesOn={onCount} stock={stock?.label} />
              ) : null}
            </>
          )}

          <section aria-labelledby="feed-stories">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <h3 id="feed-stories" className={EYEBROW}>
                Stories
              </h3>
              {onCount || items.length ? (
                <form className="relative min-w-[180px] flex-1 sm:max-w-xs" onSubmit={(e) => e.preventDefault()}>
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={newsQuery}
                    onChange={(e) => setNewsQuery(e.target.value)}
                    placeholder="Search sources & topics"
                    className="h-9 pl-9"
                    aria-label="Search sources and topics"
                    autoComplete="off"
                  />
                </form>
              ) : null}
              <div className="grow" />
              <Button variant="ghost" size="sm" className="min-h-9" onClick={onRefresh} disabled={loading || !onCount}>
                {loading && onCount ? "Refreshing…" : "Refresh"}
              </Button>
            </div>
            {(() => {
              const qn = newsQuery.trim().toLowerCase();
              if (!qn) return null;
              const topics = prefs.interests.filter((i) => i.toLowerCase().includes(qn)).slice(0, 6);
              const sources = [...new Set(pool.map((n) => n.src).filter(Boolean))]
                .filter((s) => (s ?? "").toLowerCase().includes(qn))
                .slice(0, 6) as string[];
              if (!topics.length && !sources.length) return null;
              return (
                <div className="mb-3 flex flex-wrap gap-2" aria-label="Matching topics and sources">
                  {topics.map((i) => (
                    <button
                      key={`int-${i}`}
                      type="button"
                      className="min-h-8 rounded-full bg-muted px-3 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
                      onClick={() => {
                        updateFeed((p) => ({ ...p, interest: i }));
                        setNewsQuery("");
                      }}
                    >
                      Topic · {i}
                    </button>
                  ))}
                  {sources.map((s) => (
                    <button
                      key={`src-${s}`}
                      type="button"
                      className="min-h-8 rounded-full bg-muted px-3 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
                      onClick={() => setNewsQuery(s)}
                    >
                      Source · {s}
                    </button>
                  ))}
                </div>
              );
            })()}
            {hero ? (
              <div className={`grid md:grid-cols-[1.4fr_1fr] ${gridGap}`}>
                <article className={`flex flex-col justify-between rounded-xl bg-card shadow-[var(--shadow-border)] ${roomy ? "min-h-44 p-5" : "min-h-36 p-4"}`}>
                  <a
                    href={hero.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={onExternalAnchorClick}
                    className="block flex-1"
                  >
                    <StoryTag tag={tagStory(hero)} />
                    <h4 className={`font-display mt-2 font-medium leading-snug tracking-tight hover:underline ${roomy ? "text-2xl" : "text-xl"}`}>{hero.title}</h4>
                    {(() => {
                      const d = stripHtmlText(hero.desc);
                      const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
                      const dn = norm(d);
                      const tn = norm(hero.title);
                      return d && tn && dn !== tn && !dn.startsWith(tn) ? (
                        <p className="mt-2 line-clamp-3 text-sm text-muted-foreground">{d}</p>
                      ) : null;
                    })()}
                  </a>
                  <div className="mt-3 flex items-center justify-between gap-2">
                    <SourceLine n={hero} className="min-w-0 text-xs text-muted-foreground" />
                    <div className="flex shrink-0 items-center">
                      <button
                        type="button"
                        title="Clip to note"
                        aria-label={`Clip ${hero.title} to note`}
                        className="inline-flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                        onClick={() => clipStoryToNote(hero)}
                      >
                        <NotebookPen className="size-4" aria-hidden />
                      </button>
                      <button
                        type="button"
                        aria-pressed={savedUrls.has(hero.link)}
                        aria-label={savedUrls.has(hero.link) ? `Saved: ${hero.title}` : `Save ${hero.title}`}
                        className="inline-flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                        onClick={() => toggleSaveStory(hero)}
                      >
                        {savedUrls.has(hero.link) ? <BookmarkCheck className="size-4 text-foreground" aria-hidden /> : <Bookmark className="size-4" aria-hidden />}
                      </button>
                      <button
                        type="button"
                        aria-label={`Hide ${hero.title}`}
                        className="inline-flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                        onClick={() => hideStory(hero)}
                      >
                        <EyeOff className="size-4" aria-hidden />
                      </button>
                    </div>
                  </div>
                </article>
                <div className={storyGap}>
                  {rest.slice(0, 4).map((n, i) => (
                    <article key={storyKey(n, i)} className={`flex items-start gap-2 border-b border-border ${storyPad}`}>
                      <a
                        href={n.link}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={onExternalAnchorClick}
                        className="min-w-0 flex-1"
                      >
                        <StoryTag tag={tagStory(n)} />
                        <span className="mt-1 block text-sm leading-snug hover:underline">{n.title}</span>
                        <SourceLine n={n} className="mt-1 text-xs text-muted-foreground" />
                      </a>
                      <div className="flex shrink-0 items-center">
                        <button
                          type="button"
                          title="Clip to note"
                          aria-label={`Clip ${n.title} to note`}
                          className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                          onClick={() => clipStoryToNote(n)}
                        >
                          <NotebookPen className="size-3.5" aria-hidden />
                        </button>
                        <button
                          type="button"
                          aria-pressed={savedUrls.has(n.link)}
                          aria-label={savedUrls.has(n.link) ? `Saved: ${n.title}` : `Save ${n.title}`}
                          className="inline-flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                          onClick={() => toggleSaveStory(n)}
                        >
                          {savedUrls.has(n.link) ? <BookmarkCheck className="size-3.5 text-foreground" aria-hidden /> : <Bookmark className="size-3.5" aria-hidden />}
                        </button>
                        <button
                          type="button"
                          aria-label={`Hide ${n.title}`}
                          className="inline-flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                          onClick={() => hideStory(n)}
                        >
                          <EyeOff className="size-3.5" aria-hidden />
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            ) : loading && onCount ? (
              <div className={`grid md:grid-cols-[1.4fr_1fr] ${gridGap}`} aria-busy>
                <div className="flex min-h-44 flex-col justify-end rounded-xl bg-card p-5 shadow-[var(--shadow-border)]">
                  <Skeleton className="h-3 w-14" />
                  <Skeleton className="mt-3 h-8 w-5/6" />
                  <Skeleton className="mt-2 h-4 w-3/4" />
                  <Skeleton className="mt-4 h-3 w-20" />
                </div>
                <div className={storyGap}>
                  {Array.from({ length: 4 }, (_, i) => (
                    <div key={i} className={`border-b border-border ${storyPad}`}>
                      <Skeleton className="h-3 w-12" />
                      <Skeleton className="mt-2 h-4 w-full" />
                      <Skeleton className="mt-1 h-3 w-16" />
                    </div>
                  ))}
                </div>
              </div>
            ) : onCount || items.length || stockFailed ? (
              <div>
                <p className="text-sm text-muted-foreground">{emptyCopy}</p>
                {error || stockFailed ? (
                  <Button className="mt-3 min-h-11" variant="outline" onClick={() => (stockFailed ? void stockNews.refetch() : onRefresh())}>
                    Retry
                  </Button>
                ) : null}
              </div>
            ) : null}
            {rest.length > 4 ? (
              <>
                <div className={`mt-4 grid sm:grid-cols-2 xl:grid-cols-3 ${restGap}`}>
                  {rest.slice(4, 4 + visibleCount).map((n, i) => (
                  <article
                    key={storyKey(n, i + 4)}
                    className={`flex flex-col rounded-lg bg-card shadow-[var(--shadow-border)] ${cardMin} ${cardPad}`}
                  >
                    <a
                      href={n.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={onExternalAnchorClick}
                      className="flex flex-1 flex-col"
                    >
                      <StoryTag tag={tagStory(n)} />
                      <h4 className="mt-2 text-sm font-medium leading-snug hover:underline">{n.title}</h4>
                      {(() => {
                        const d = stripHtmlText(n.desc);
                        const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
                        const dn = norm(d);
                        const tn = norm(n.title);
                        return d && tn && dn !== tn && !dn.startsWith(tn) ? (
                          <p className="mt-2 line-clamp-3 grow text-xs text-muted-foreground">{d}</p>
                        ) : (
                          <span className="grow" />
                        );
                      })()}
                    </a>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <SourceLine n={n} />
                      <div className="flex shrink-0 items-center">
                        <button
                          type="button"
                          title="Clip to note"
                          aria-label={`Clip ${n.title} to note`}
                          className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                          onClick={() => clipStoryToNote(n)}
                        >
                          <NotebookPen className="size-3.5" aria-hidden />
                        </button>
                        <button
                          type="button"
                          aria-pressed={savedUrls.has(n.link)}
                          aria-label={savedUrls.has(n.link) ? `Saved: ${n.title}` : `Save ${n.title}`}
                          className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                          onClick={() => toggleSaveStory(n)}
                        >
                          {savedUrls.has(n.link) ? <BookmarkCheck className="size-3.5 text-foreground" aria-hidden /> : <Bookmark className="size-3.5" aria-hidden />}
                        </button>
                        <button
                          type="button"
                          aria-label={`Hide ${n.title}`}
                          className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                          onClick={() => hideStory(n)}
                        >
                          <EyeOff className="size-3.5" aria-hidden />
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
                </div>
                {rest.length > 4 + visibleCount ? (
                  <div className="mt-4 flex justify-center">
                    <Button variant="outline" className="min-h-11" onClick={() => setVisibleCount((c) => c + 36)}>
                      Show more stories ({rest.length - 4 - visibleCount} left)
                    </Button>
                  </div>
                ) : null}
              </>
            ) : null}
          </section>
        </div>

      </div>
    </>
  );

  const PANES = [
    ["latest", "Latest"],
    ["topics", "Topics"],
    ["saved", `Saved · ${prefs.hub.length}`],
    ["options", "Options"],
  ] as const;
  const paneTitle = { latest: "Latest", topics: "Topics", saved: "Saved", options: "Options" }[pane];
  const addSources = () => {
    setPane("options");
    requestAnimationFrame(() => document.getElementById("feed-opt-sources")?.focus());
  };

  return (
    <div>
      {/* Form 185 A: Finance-style sub-tabs; the h2 names the pane. Phone: chips on their own scroll row. */}
      <div className="mb-3 flex flex-wrap items-center gap-2 sm:mb-4">
        <h2 className="font-display text-xl font-medium tracking-tight sm:text-2xl">{paneTitle}</h2>
        <div className="grow" />
        <div className="-mx-3 flex w-full gap-2 overflow-x-auto px-3 pb-1 sm:mx-0 sm:w-auto sm:px-0 sm:pb-0" role="group" aria-label="Feed sections">
          {PANES.map(([id, label]) => (
            <Chip key={id} active={pane === id} onClick={() => setPane(id)} className="shrink-0">
              {label}
            </Chip>
          ))}
        </div>
      </div>
      {pane === "latest" ? (
        latest
      ) : pane === "topics" ? (
        <FeedTopics items={allItems ?? items} sourcesOn={onCount} onAddSources={addSources} />
      ) : pane === "saved" ? (
        <FeedSaved />
      ) : (
        <FeedOptions sourcesOn={onCount} onSources={() => open("sources")} />
      )}

      <FeedSources
        open={hook === "sources"}
        setOpen={setOpen("sources")}
        onRefresh={onRefresh}
      />
      <DigestDialog open={hook === "digest"} setOpen={setOpen("digest")} prefs={prefs} update={updateFeed} />
      <CurateDialog open={hook === "curate"} setOpen={setOpen("curate")} prefs={prefs} update={updateFeed} stories={inInterest} />
      <InterestDialog open={hook === "interest"} setOpen={setOpen("interest")} prefs={prefs} update={updateFeed} suggestions={suggestions} />
    </div>
  );
}
