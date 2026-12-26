"use client";

import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, Bookmark, BookmarkCheck, EyeOff, Pin, X } from "lucide-react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";
import { requestFeedHook } from "@/lib/state/widget-menu";
import { uid } from "@/lib/core/format";
import { onExternalAnchorClick } from "@/lib/core/http";
import { useAtrium } from "@/lib/state/store";
import { widgetLook, widgetOpts } from "@/lib/state/widget-prefs";
import { FEED_ALL, feedDigest, feedSummary, interestStock, withHub, withoutHub, type StockRef } from "@/lib/feed/feed";
import { picksFor, whyLine, withDismissed, withoutDismissed } from "@/lib/feed/topic-finder";
import { WATCH_CATALOG, type NewsItem } from "@/lib/core/types";
import { cn } from "@/lib/core/utils";
import { storyAge, storyDesk, tagStory } from "@/lib/feed/headline";
import { openInAtrium } from "@/lib/desktop/open-in-atrium";
import { refreshWidgetData } from "@/lib/state/widget-refresh";
import { Skeleton } from "@/components/ui/skeleton";

const FAVICON_TONES = [
  "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/20",
  "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/20",
  "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/20",
  "bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/20",
  "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/20",
  "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/20",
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
  const dense = widgetLook(dashPrefs).compact;
  const singleLine = opts.compact;
  const tightRow = dense || singleLine;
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
                className={cn("group/item relative flex items-start gap-2 first:pt-0", tightRow ? "py-1.5" : "py-2")}
              >
                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={onExternalAnchorClick}
                  className="min-w-0 flex-1"
                >
                  {opts.categories && item.topic ? (
                    <span className={cn("block font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground", singleLine && "truncate")}>
                      {item.topic}
                    </span>
                  ) : null}
                  <span className={cn("block text-[13px] font-medium leading-[1.45] hover:underline", singleLine ? "truncate" : "line-clamp-2")}>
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
              <li key={`${n.link}-${i}`} className={cn("group/item relative flex items-start gap-2.5 first:pt-0", tightRow ? "py-1.5" : "py-2")}>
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
                  <span className={cn("block text-[13px] font-medium leading-[1.45] hover:underline", singleLine ? "truncate" : "line-clamp-2")}>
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
                <div key={p.id} className={cn("group/item relative flex items-start gap-2 first:pt-0", tightRow ? "py-1.5" : "py-2")}>
                  <a
                    href={s.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={onExternalAnchorClick}
                    className="min-w-0 flex-1"
                  >
                    <span className={cn("block text-[13px] font-medium leading-[1.45] hover:underline", singleLine ? "truncate" : "line-clamp-2")}>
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
                tightRow ? "py-1.5" : "py-2",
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
                <span className={cn("block text-[13px] font-medium leading-[1.45] group-hover:underline", opts.categories && "@[220px]:mt-1", singleLine ? "truncate" : "line-clamp-2")}>{n.title}</span>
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

