"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarDays,
  Clock,
  CloudSun,
  Cpu,
  LayoutGrid,
  Menu,
  Newspaper,
  NotebookPen,
  PanelLeft,
  PanelLeftClose,
  Quote,
  Search,
  Settings2,
  Wallet,
  X,
} from "lucide-react";
import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from "react";
import { markQuoteLaunch } from "@/lib/quotes/quotes";
import { browserKV, dropOldQuoteCaches } from "@/lib/quotes/quote-cache";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";
import { AtriumBadge } from "@/components/shell/atrium-mark";
import { ThemeToggle } from "@/components/shell/theme-toggle";
import { defaultEventTarget, queueGoogleWrite, refreshStatus, syncNow, writableGoogleCalendars } from "@/lib/calendar/accounts";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
const DesktopLayer = lazy(() =>
  import("@/components/floats/desktop-layer").then((m) => ({ default: m.DesktopLayer })),
);
const DashboardView = lazy(() =>
  import("@/components/shell/dashboard-view").then((m) => ({ default: m.DashboardView })),
);
const CalendarView = lazy(() =>
  import("@/components/calendar/calendar-view").then((m) => ({ default: m.CalendarView })),
);
const NotesView = lazy(() =>
  import("@/components/notes/notes-view").then((m) => ({ default: m.NotesView })),
);
const OptionsView = lazy(() =>
  import("@/components/options/options-view").then((m) => ({ default: m.OptionsView })),
);
const FinanceView = lazy(() =>
  import("@/components/finance/finance-view").then((m) => ({ default: m.FinanceView })),
);
const FeedView = lazy(() =>
  import("@/components/feed/feed-view").then((m) => ({ default: m.FeedView })),
);
const QuotesView = lazy(() =>
  import("@/components/quotes/quotes-view").then((m) => ({ default: m.QuotesView })),
);
const WeatherView = lazy(() =>
  import("@/components/weather/weather-view").then((m) => ({ default: m.WeatherView })),
);
const ClockView = lazy(() =>
  import("@/components/clock/clock-view").then((m) => ({ default: m.ClockView })),
);
const SystemView = lazy(() =>
  import("@/components/system/system-view").then((m) => ({ default: m.SystemView })),
);
const WarmQueries = lazy(() =>
  import("@/components/shell/warm-queries").then((m) => ({ default: m.WarmQueries })),
);
import { DeskMenu } from "@/components/floats/desk-chrome";
import { getQuickActions, resolveCommand, suggestCommands, type CommandHit } from "@/lib/state/desk-search";
import { clearFeedCache, fetchFeed } from "@/lib/feed/feeds";
import { FEED_ALL, storiesFor } from "@/lib/feed/feed";
import { mixStories, stripHtmlText } from "@/lib/feed/headline";
import { NOTE_COLORS, deskZone, isoDate, uid } from "@/lib/core/format";
import { applyDeskProfile, normalizeMarkets, regionOf } from "@/lib/core/region";
import { useModHint } from "@/lib/core/keys";
import { parseWhen } from "@/lib/calendar/parse-when";
import { NEWS_REFRESH_SIGNAL, refreshWidgetData } from "@/lib/state/widget-refresh";
import { useAtrium } from "@/lib/state/store";
import { buildAppContextItems } from "@/lib/state/app-context-menu";
import { DASH_CARDS, dashVisible } from "@/lib/state/dash";
import { requestFeedHook, requestOpenCalAccounts, requestOptionsSection } from "@/lib/state/widget-menu";
import { requestQuickAdd } from "@/lib/calendar/quick-add";
import { saveProfileBackup } from "@/lib/state/profile-desk";
import { shouldOpenContextMenu, type ContextPoint } from "@/lib/core/context-menu";
import { OverflowMenu } from "@/components/ui/overflow-menu";
import { tabSortPatch } from "@/lib/finance/market-board";
import { openExternal } from "@/lib/core/http";
import { WATCH_CATALOG, type Feed, type ModuleId, type NewsItem, type ViewId } from "@/lib/core/types";
import { toViewId } from "@/lib/core/types";
import { features } from "@/lib/core/features";
import { rememberMainWindow } from "@/lib/desktop/native-session";
import { homeNativeFloats, syncNativeSnapMode } from "@/lib/desktop/native-float";
import { cardShadow, effectiveShadowStrength } from "@/lib/desktop/desk-snap";
import { widgetLook } from "@/lib/state/widget-prefs";
import { captureDeskBoxes } from "@/lib/desktop/desk-capture";
import { startRealmSync } from "@/lib/state/realm-wire";
import { isMobileApp, nativeWindows } from "@/lib/core/platform";
import { listenUnlockAll, UNLOCK_SHORTCUT, unlockShortcutOk } from "@/lib/desktop/desk-unlock";
import { onStateFileWarning } from "@/lib/state/state-file";
import { focusViewHeading, listenOpenView } from "@/lib/desktop/open-in-atrium";
import { useFloatsAllowed } from "@/lib/core/use-platform";
import { onStorageQuota, writeLocal } from "@/lib/state/quota";
import { APP_VERSION } from "@/lib/core/version";
import { cn } from "@/lib/core/utils";
import { markCrashedView } from "@/lib/core/view-crash";
import { androidBack } from "@/lib/core/android-back";


class ViewCrash extends Component<{ children: ReactNode; view: string }, { err: Error | null }> {
  state: { err: Error | null } = { err: null };
  static getDerivedStateFromError(err: Error) {
    return { err };
  }
  componentDidCatch(err: Error, info: ErrorInfo) {
    console.error("Atrium view crashed", err, info.componentStack);
    markCrashedView(this.props.view);
  }
  render() {
    if (this.state.err) {
      return (
        <div className="p-6 text-sm">
          <p className="font-medium">This tab crashed.</p>
          <p className="mt-1 text-muted-foreground">{this.state.err.message}</p>
        </div>
      );
    }
    return this.props.children;
  }
}

const NEWS_SNAP = "atrium.news.snap";

function readNewsSnap(ids: string[]): { items: NewsItem[]; missed: string[]; all?: NewsItem[] } | undefined {
  if (typeof localStorage === "undefined") return undefined;
  try {
    const raw = JSON.parse(localStorage.getItem(NEWS_SNAP) ?? "null") as {
      key?: string;
      items?: NewsItem[];
      missed?: string[];
      all?: NewsItem[];
    };
    if (!raw || raw.key !== ids.join(",") || !Array.isArray(raw.items) || !raw.items.length) return undefined;
    const cleanStory = (it: NewsItem): NewsItem => ({
      ...it,
      title: stripHtmlText(it.title) || it.title,
      desc: stripHtmlText(it.desc),
    });
    return {
      items: raw.items.map(cleanStory),
      missed: Array.isArray(raw.missed) ? raw.missed : [],
      all: Array.isArray(raw.all) && raw.all.length ? raw.all.map(cleanStory) : undefined,
    };
  } catch {
    return undefined;
  }
}

function writeNewsSnap(ids: string[], items: NewsItem[], missed: string[] = [], all?: NewsItem[]) {
  if (typeof localStorage === "undefined") return;
  if (!ids.length || !items.length) {
    try {
      localStorage.removeItem(NEWS_SNAP);
    } catch {
      /* ignore */
    }
    return;
  }
  const payload = {
    key: ids.join(","),
    items,
    missed,
    ...(all && all.length ? { all: all.slice(0, 150) } : {}),
  };
  writeLocal(NEWS_SNAP, JSON.stringify(payload));
}

const NAV: {
  id: ViewId;
  label: string;
  icon: typeof LayoutGrid;
  module?: ModuleId;
}[] = [
  { id: "dashboard", label: "Dashboard", icon: LayoutGrid },
  { id: "calendar", label: "Calendar", icon: CalendarDays },
  { id: "weather", label: "Weather", icon: CloudSun, module: "weather" },
  { id: "clock", label: "Clock", icon: Clock, module: "clock" },
  { id: "notes", label: "Notes", icon: NotebookPen, module: "notes" },
  { id: "finance", label: "Finance", icon: Wallet, module: "finance" },
  { id: "quotes", label: "Quotes", icon: Quote, module: "quotes" },
  { id: "news", label: "Feed", icon: Newspaper, module: "news" },
  { id: "system", label: "System", icon: Cpu, module: "system" },
];

/** `items` = the 40 mixed headlines Latest shows; `all` = every story fetched (Topics ranks these, Card 188). */
type Briefing = { items: NewsItem[]; missed: string[]; all?: NewsItem[] };

async function pullFeeds(list: Feed[]): Promise<{ items: NewsItem[]; missed: string[] }> {
  const batches = await Promise.allSettled(
    list.map((f) =>
      fetchFeed({
        data: {
          url: f.url,
          name: f.name,
          category: f.category,
          ...(f.region ? { region: f.region } : {}),
        },
      }).then((items) => ({ name: f.name, items })),
    ),
  );
  const items: NewsItem[] = [];
  const missed: string[] = [];
  for (let i = 0; i < batches.length; i += 1) {
    const b = batches[i];
    if (b?.status === "fulfilled" && b.value.items.length) items.push(...b.value.items);
    else missed.push(list[i]?.name || "A feed");
  }
  return { items, missed };
}

function ViewFallback() {
  const profile = useAtrium((s) => s.profile);
  const z = deskZone();
  const today = new Date();
  const city = (profile.tz || z.tz).split("/").pop()?.replace(/_/g, " ");
  return (
    <div className="p-1">
      <p className="text-xs uppercase tracking-[0.08em] text-muted-foreground">Today</p>
      <p className="mt-1 font-display text-2xl font-medium tracking-tight">
        {today.toLocaleDateString(z.locale, {
          weekday: "long",
          month: "long",
          day: "numeric",
          timeZone: z.tz,
        })}
      </p>
      <p className="mt-1 text-sm text-muted-foreground">
        {today.toLocaleDateString(z.locale, { year: "numeric", timeZone: z.tz })}
        {city ? ` · ${city}` : ""}
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Skeleton className="h-28 rounded-lg" />
        <Skeleton className="h-28 rounded-lg" />
      </div>
    </div>
  );
}

function DeskClock() {
  const profile = useAtrium((s) => s.profile);
  const hour24 = useAtrium((s) => s.clockPrefs.hour24);
  const showTopBar = useAtrium((s) => s.clockPrefs.showTopBar !== false);
  const [clock, setClock] = useState("");
  useEffect(() => {
    applyDeskProfile(profile);
    if (!showTopBar) return;
    const tick = () => {
      const z = deskZone();
      const city = (profile.tz || z.tz).split("/").pop()?.replace(/_/g, " ") || z.tz;
      setClock(
        `${new Date().toLocaleString(z.locale, {
          weekday: "short",
          hour: "numeric",
          minute: "2-digit",
          second: "2-digit",
          hour12: !hour24,
          timeZone: z.tz,
        })} · ${city}`,
      );
    };
    let t: ReturnType<typeof setInterval> | null = null;
    const stop = () => {
      if (t !== null) {
        clearInterval(t);
        t = null;
      }
    };
    const start = () => {
      stop();
      tick();
      t = setInterval(tick, 1000);
    };
    const onVis = () => {
      if (document.visibilityState === "hidden") stop();
      else start();
    };
    if (document.visibilityState !== "hidden") start();
    else tick();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [profile, hour24, showTopBar]);
  if (!showTopBar) return null;
  return (
    <>
      <span className="font-mono tabular-nums text-[0.65rem] uppercase tracking-[0.1em] text-muted-foreground lg:hidden">
        {(profile.tz || regionOf(profile.region).tz).split("/").pop()?.replace(/_/g, " ")}
      </span>
      <span className="hidden font-mono tabular-nums text-xs text-muted-foreground lg:inline">{clock}</span>
    </>
  );
}

function NavButton({
  navId,
  label,
  icon: Icon,
  on,
  onClick,
  collapsed = false,
}: {
  navId?: ViewId;
  label: string;
  icon: typeof LayoutGrid;
  on: boolean;
  onClick: () => void;
  collapsed?: boolean;
}) {
  const btn = (
    <button
      type="button"
      data-nav-id={navId}
      aria-current={on ? "page" : undefined}
      aria-label={collapsed ? label : undefined}
      onClick={onClick}
      className={cn(
        "relative flex min-h-11 items-center rounded-lg text-left text-sm transition-[background-color,color] duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        collapsed ? "w-full justify-center px-0" : "gap-3 px-3",
        on
          ? "bg-muted font-medium text-foreground before:absolute before:bottom-2.5 before:left-0 before:top-2.5 before:w-0.5 before:rounded-full before:bg-foreground"
          : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
      )}
    >
      <Icon className="size-4 shrink-0" />
      {collapsed ? null : <span className="truncate">{label}</span>}
    </button>
  );
  if (!collapsed) return btn;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{btn}</TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}

function RailFoot({
  optionsOn,
  onOptions,
  collapsed,
  onToggle,
}: {
  optionsOn: boolean;
  onOptions: () => void;
  collapsed?: boolean;
  onToggle?: () => void;
}) {
  return (
    <div className="mt-auto border-t border-border pt-3">
      {onToggle ? (
        <button
          type="button"
          className={cn(
            "flex min-h-11 w-full items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            collapsed ? "justify-center" : "gap-3 px-3",
          )}
          onClick={onToggle}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? <PanelLeft className="size-4" /> : <PanelLeftClose className="size-4" />}
          {collapsed ? null : <span className="text-sm">Collapse</span>}
        </button>
      ) : null}
      <NavButton label="Options" icon={Settings2} on={optionsOn} onClick={onOptions} collapsed={collapsed} />
    </div>
  );
}

function CommandBar({ floats, go }: { floats: boolean; go: (raw: ViewId | "topics") => void }) {
  const {
    notes,
    events,
    hub,
    modules,
    toggleModule,
    addEvent,
    addNote,
    addTx,
    setMarketPrefs,
    setBoardQuery,
    setBoardFocus,
    marketPrefs,
    profile,
    theme,
    setTheme,
    setView,
    setFeedPane,
  } = useAtrium(
    useShallow((s) => ({
      notes: s.notes,
      events: s.events,
      hub: s.feedPrefs.hub,
      modules: s.modules,
      toggleModule: s.toggleModule,
      addEvent: s.addEvent,
      addNote: s.addNote,
      addTx: s.addTx,
      setMarketPrefs: s.setMarketPrefs,
      setBoardQuery: s.setBoardQuery,
      setBoardFocus: s.setBoardFocus,
      marketPrefs: s.marketPrefs,
      profile: s.profile,
      theme: s.theme,
      setTheme: s.setTheme,
      setView: s.setView,
      setFeedPane: s.setFeedPane,
    })),
  );
  const [cmd, setCmd] = useState("");
  const [hit, setHit] = useState(-1);
  const [omniOpen, setOmniOpen] = useState(false);
  const omniWrap = useRef<HTMLDivElement>(null);
  const modHint = useModHint();
  const isQuery = cmd.trim().length > 0;
  const activeHits = useMemo(
    () =>
      isQuery
        ? suggestCommands(cmd, WATCH_CATALOG, { notes, events, saved: hub, floats })
        : getQuickActions(floats),
    [isQuery, cmd, notes, events, hub, floats],
  );

  useEffect(() => {
    setHit(-1);
  }, [cmd]);

  useEffect(() => {
    const ac = new AbortController();
    window.addEventListener(
      "keydown",
      (e) => {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
          e.preventDefault();
          document.getElementById("omni")?.focus();
        }
      },
      { signal: ac.signal },
    );
    return () => ac.abort();
  }, []);

  useEffect(() => {
    const ac = new AbortController();
    document.addEventListener(
      "pointerdown",
      (e) => {
        if (!omniWrap.current?.contains(e.target as Node)) {
          setHit(-1);
          setOmniOpen(false);
        }
      },
      { signal: ac.signal },
    );
    return () => ac.abort();
  }, []);

  function runHit(item: CommandHit) {
    setCmd("");
    setHit(-1);
    setOmniOpen(false);
    const act = item.action;
    if (!act) {
      runCommand(item.fill);
      return;
    }
    if (act.kind === "open-note") {
      const st = useAtrium.getState();
      if (st.notes.find((n) => n.id === act.id)?.pinned) st.unpinNote(act.id);
      if (!modules.notes) toggleModule("notes");
      go("notes");
      st.raise("note", act.id);
      window.setTimeout(() => {
        const el = document.querySelector<HTMLElement>(`[data-note-id="${CSS.escape(act.id)}"]`);
        el?.scrollIntoView({ block: "center" });
        el?.querySelector<HTMLElement>("textarea,[contenteditable=true]")?.focus();
      }, 60);
      return;
    }
    if (act.kind === "open-event") {
      const st = useAtrium.getState();
      st.setCalMode("day");
      st.setCalCursor(act.day);
      go("calendar");
      return;
    }
    if (act.kind === "open-saved") {
      if (act.url) {
        void openExternal(act.url);
      } else {
        setFeedPane("saved");
        go("news");
      }
      return;
    }
    if (act.kind === "open-options") {
      requestOptionsSection(act.section);
      go("options");
      return;
    }
    if (act.action === "new-note") {
      const topY = notes.filter((n) => !n.pinned).reduce((m, n) => Math.min(m, n.y), 0) - 10;
      addNote({
        id: uid(),
        text: "",
        color: NOTE_COLORS[0],
        x: 0,
        y: topY,
        z: notes.reduce((m, n) => Math.max(m, n.z), 1) + 1,
        w: 280,
        h: 240,
        pinned: false,
      });
      if (!modules.notes) toggleModule("notes");
      go("notes");
      toast("New note added");
      return;
    }
    if (act.action === "new-event") {
      requestQuickAdd(`${isoDate()}T09:00`);
      go("calendar");
      return;
    }
    if (act.action === "float-widget") {
      requestOptionsSection("opt-desk");
      go("options");
      return;
    }
    if (act.action === "backup-profile") {
      void saveProfileBackup({ dir: profile.backupDir, prompt: profile.backupPrompt })
        .then((res) => {
          if (res.saved) toast(res.path ? `Saved to ${res.path}` : "Profile file downloaded");
        })
        .catch((err) => {
          toast(err instanceof Error ? err.message : "Could not save backup file.");
        });
      return;
    }
    setTheme(theme === "dark" ? "light" : "dark");
  }

  function runCommand(raw: string) {
    const s = raw.trim();
    if (!s) return;
    setCmd("");
    setHit(-1);
    setOmniOpen(false);
    const parsed = resolveCommand(s);
    if (parsed.type === "note") {
      if (!parsed.text) {
        toast("Write something after note:");
        return;
      }
      addNote({
        id: uid(),
        text: parsed.text,
        color: NOTE_COLORS[0],
        x: 40,
        y: 40,
        z: 99,
        w: 208,
        h: 176,
        pinned: false,
      });
      if (!modules.notes) toggleModule("notes");
      setView("notes");
      toast("Note added");
      return;
    }
    if (parsed.type === "spend") {
      const accts = useAtrium.getState().accounts;
      const acct = accts.find((a) => !a.hidden && a.kind === "cash") ?? accts.find((a) => !a.hidden) ?? accts[0];
      addTx({
        id: uid(),
        date: isoDate(),
        payee: parsed.payee,
        amount: parsed.amount,
        cat: "other",
        kind: "expense",
        status: "cleared",
        accountId: acct?.id,
      });
      if (!modules.finance) toggleModule("finance");
      setMarketPrefs({ home: "books", showBooks: true });
      setView("finance");
      toast(acct ? `Logged expense from ${acct.name}` : "Logged expense");
      return;
    }
    if (parsed.type === "view") {
      go(parsed.view);
      return;
    }
    if (parsed.type === "ticker") {
      if (!modules.finance) toggleModule("finance");
      setMarketPrefs({
        ...tabSortPatch(
          parsed.tab,
          { tab: marketPrefs.tab, sort: marketPrefs.sort },
          { pse: normalizeMarkets(profile.markets, profile.region).includes("PH") },
        ),
        home: "markets",
        showMarkets: true,
      });
      setBoardQuery(parsed.item.label);
      setBoardFocus(parsed.item.symbol);
      setView("finance");
      toast(parsed.item.label);
      return;
    }
    if (parsed.type === "search") {
      if (!modules.finance) toggleModule("finance");
      setMarketPrefs({ home: "markets", showMarkets: true });
      setBoardQuery(parsed.query);
      setBoardFocus(null);
      setView("finance");
      toast(`Search “${parsed.query}”`);
      return;
    }
    if (parsed.type === "event") {
      const ev = parseWhen(parsed.text);
      const target = defaultEventTarget(writableGoogleCalendars());
      const created =
        target !== "local"
          ? { id: uid(), ...ev, cat: "personal", loc: "", source: "google" as const, calId: target }
          : { id: uid(), ...ev, cat: "personal", loc: "", source: "local" as const };
      addEvent(created);
      if (created.source === "google") void queueGoogleWrite("create", created);
      setView("calendar");
      toast("Event: " + ev.title);
      return;
    }
    toast("Nothing matched — try BDO, finance, or Lunch Friday 1pm");
  }

  return (
    <div className="relative min-w-0 flex-1" ref={omniWrap}>
      <Search className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <Input
        id="omni"
        value={cmd}
        onFocus={() => setOmniOpen(true)}
        onChange={(e) => {
          setCmd(e.target.value);
          setOmniOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && activeHits.length) {
            e.preventDefault();
            setOmniOpen(true);
            setHit((i) => (i + 1) % activeHits.length);
            return;
          }
          if (e.key === "ArrowUp" && activeHits.length) {
            e.preventDefault();
            setOmniOpen(true);
            setHit((i) => (i <= 0 ? activeHits.length - 1 : i - 1));
            return;
          }
          if (e.key === "Escape") {
            e.preventDefault();
            setOmniOpen(false);
            setCmd("");
            setHit(-1);
            return;
          }
          if (e.key === "Enter") {
            e.preventDefault();
            const pick = hit >= 0 ? activeHits[hit] : undefined;
            if (pick) runHit(pick);
            else if (isQuery) runCommand(cmd);
          }
        }}
        placeholder="Search notes, events, views, tickers, or type a command…"
        autoComplete="off"
        spellCheck={false}
        className="h-10! rounded-md border border-border/80 bg-muted/65 pl-9 pr-10 text-base transition-colors placeholder:text-muted-foreground/85 hover:border-border focus-visible:border-ring/50 focus-visible:bg-card md:pr-16 md:text-sm"
        role="combobox"
        aria-label="Command bar"
        aria-autocomplete="list"
        aria-expanded={Boolean(omniOpen && activeHits.length)}
        aria-controls="omni-hits"
        aria-activedescendant={omniOpen && hit >= 0 && hit < activeHits.length ? `omni-hit-${hit}` : undefined}
      />
      {cmd.length > 0 ? (
        <button
          type="button"
          aria-label="Clear search"
          className="absolute right-2 top-1/2 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => {
            setCmd("");
            setHit(-1);
            setOmniOpen(false);
            document.getElementById("omni")?.focus();
          }}
        >
          <X className="size-3.5" aria-hidden />
        </button>
      ) : (
        <kbd className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded-sm border border-border bg-background px-1.5 font-mono text-[0.65rem] leading-5 text-muted-foreground md:pointer-fine:inline">
          {modHint}
        </kbd>
      )}
      {omniOpen && activeHits.length ? (
        <div className="absolute left-0 right-0 top-full z-[80] mt-1.5 overflow-hidden rounded-lg border border-border bg-card shadow-[var(--shadow-float)]">
          {!isQuery ? (
            <div className="border-b border-border/60 px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
              Quick actions
            </div>
          ) : null}
          <ul
            id="omni-hits"
            role="listbox"
            className="max-h-72 overflow-auto py-1"
          >
            {activeHits.map((h, i) => (
              <li
                key={h.id}
                id={`omni-hit-${i}`}
                role="option"
                aria-selected={i === hit}
                className={cn(
                  "flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 px-3 text-left text-sm transition-colors",
                  i === hit ? "bg-muted text-foreground" : "hover:bg-muted/70",
                )}
                onMouseDown={(e) => {
                  e.preventDefault();
                }}
                onClick={() => runHit(h)}
              >
                <span className="truncate">{h.label}</span>
                <span className="shrink-0 font-mono text-[11px] text-muted-foreground">{h.hint}</span>
              </li>
            ))}
          </ul>
          <div className="flex items-center justify-between border-t border-border/60 px-3 py-1.5 font-mono text-[10px] text-muted-foreground">
            <span>↑↓ navigate · Enter run · Esc close</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function AtriumApp() {
  const floats = useFloatsAllowed();
  const mobileApp = isMobileApp();
  // Main window only (floats render FloatShell): new launch → new session quote, shared with floats.
  useState(() => {
    markQuoteLaunch();
    dropOldQuoteCaches(browserKV() as Storage | undefined);
  });
  const {
    view,
    setView,
    setFeedPane,
    modules,
    toggleModule,
    addNote,
    feeds,
    feedPrefs,
    railCollapsed,
    setRailCollapsed,
    setMarketPrefs,
    marketPrefs,
    profile,
    theme,
    setTheme,
    dashOrder,
    dashHidden,
    showAllDashCards,
    dashLocked,
    setDashLocked,
    resetDash,
    notesLayout,
    setNotesLayout,
    hour24,
    updateClock,
    windows,
    openWindow,
    closeWindow,
    closeAllWindows,
    homeWindows,
    notes,
  } = useAtrium(
    useShallow((s) => ({
      view: s.view,
      setView: s.setView,
      setFeedPane: s.setFeedPane,
      modules: s.modules,
      toggleModule: s.toggleModule,
      addNote: s.addNote,
      feeds: s.feeds,
      feedPrefs: s.feedPrefs,
      railCollapsed: s.railCollapsed,
      setRailCollapsed: s.setRailCollapsed,
      setMarketPrefs: s.setMarketPrefs,
      marketPrefs: s.marketPrefs,
      profile: s.profile,
      theme: s.theme,
      setTheme: s.setTheme,
      dashOrder: s.dashOrder,
      dashHidden: s.dashHidden,
      showAllDashCards: s.showAllDashCards,
      dashLocked: s.dashLocked,
      setDashLocked: s.setDashLocked,
      resetDash: s.resetDash,
      notesLayout: s.notesLayout,
      setNotesLayout: s.setNotesLayout,
      hour24: s.clockPrefs.hour24,
      updateClock: s.updateClock,
      windows: s.windows,
      openWindow: s.openWindow,
      closeWindow: s.closeWindow,
      closeAllWindows: s.closeAllWindows,
      homeWindows: s.homeWindows,
      notes: s.notes,
    })),
  );
  const [appCtx, setAppCtx] = useState<{ point: ContextPoint; navTarget: ViewId | null } | null>(null);
  // FORM-WCAG #2 (2.4.11): while keyboard focus is in main, the float layer drops under it.
  const [floatsUnder, setFloatsUnder] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  // Card 199: Android hardware/gesture Back (MainActivity → window.__atriumBack): drawer, then sheet,
  // then dialog; false = nothing open, so the native side falls back to the default exit.
  const menuOpenRef = useRef(menuOpen);
  menuOpenRef.current = menuOpen;
  useEffect(() => {
    if (floats || typeof window === "undefined") return;
    const w = window as Window & { __atriumBack?: () => boolean };
    w.__atriumBack = () => androidBack(menuOpenRef.current, () => setMenuOpen(false));
    return () => {
      delete w.__atriumBack;
    };
  }, [floats]);
  const queryClient = useQueryClient();

  useEffect(() => rememberMainWindow(captureDeskBoxes), []);
  useEffect(() => startRealmSync(useAtrium), []);
  useEffect(() => listenUnlockAll(() => useAtrium.getState().unlockAllWindows()), []);
  // Card 216 §6: a float's "Open in Atrium" lands on its feature with the heading focused.
  useEffect(() => listenOpenView((v) => (useAtrium.getState().setView(v), focusViewHeading())), []);
  // Card 228 B3: Google web sign-in returns to `/?view=calendar&accounts=1` (the only route is "/").
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (features.googleCalendar && q.get("accounts") === "1" && window.opener && window.name === "atrium-google") {
      window.close();
      return;
    }
    const v = q.get("view");
    if (!v) return;
    useAtrium.getState().setView(toViewId(v, useAtrium.getState().view));
    q.delete("view");
    window.history.replaceState(null, "", `${window.location.pathname}${q.size ? `?${q}` : ""}`);
  }, []);
  useEffect(() => {
    // Card 212: another app owns the shortcut → say so once; tray and Options still unlock.
    if (!nativeWindows()) return;
    const t = window.setTimeout(() => {
      void unlockShortcutOk().then((ok) => {
        if (!ok) toast(`${UNLOCK_SHORTCUT} is in use by another app. Unlock widgets from the tray or Options › Widgets.`);
      });
    }, 1500);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => onStorageQuota((message) => toast(message)), []);
  useEffect(() => onStateFileWarning((message) => toast(message)), []);
  const deskSnap = useAtrium((s) => widgetLook(s.dashPrefs).deskSnap);
  const deskShadow = useAtrium((s) => widgetLook(s.dashPrefs).deskShadow);
  const deskShadowOn = useAtrium((s) => widgetLook(s.dashPrefs).deskShadowOn);
  const deskShadowStyle = useAtrium((s) => widgetLook(s.dashPrefs).deskShadowStyle);
  useEffect(() => {
    void syncNativeSnapMode(deskSnap);
  }, [deskSnap]);
  useEffect(() => {
    document.documentElement.style.setProperty(
      "--glass-shadow",
      cardShadow(effectiveShadowStrength({ deskShadow, deskShadowOn }), {
        light: theme === "light",
        style: deskShadowStyle,
      }),
    );
  }, [deskShadow, deskShadowOn, deskShadowStyle, theme]);

  useEffect(() => {
    if (!features.googleCalendar) return;
    let lastAttempt = 0;
    const kick = (force = false) => {
      const now = Date.now();
      if (!force && now - lastAttempt < 60_000) return;
      lastAttempt = now;
      void refreshStatus().then((st) => {
        if (st.state === "connected") void syncNow();
      });
    };
    kick(true);
    const onFocus = () => kick();
    const onOnline = () => kick(true);
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onOnline);
    };
  }, []);

  useEffect(() => {
    const dash = window.setTimeout(() => {
      void import("@/components/shell/dashboard-view");
    }, 50);
    const rest = window.setTimeout(() => {
      const m = useAtrium.getState().modules;
      if (m.finance) void import("@/components/finance/finance-view");
      if (m.weather !== false) void import("@/components/weather/weather-view");
    }, 400);
    return () => {
      window.clearTimeout(dash);
      window.clearTimeout(rest);
    };
  }, []);

  /** `topics` is the old Topic Finder link: it opens Feed › Topics (Form 185). */
  const go = useCallback(
    (raw: ViewId | "topics") => {
      const id: ViewId = raw === "topics" ? "news" : raw;
      if (raw === "topics") setFeedPane("topics");
      const item = NAV.find((n) => n.id === id);
      if (item?.module && !modules[item.module]) toggleModule(item.module);
      setView(id);
      setMenuOpen(false);
    },
    [modules, setFeedPane, setView, toggleModule],
  );

  const enabledFeeds = useMemo(() => feeds.filter((f) => f.enabled), [feeds]);
  const enabledKey = useMemo(() => enabledFeeds.map((f) => f.id).join(","), [enabledFeeds]);
  const newsOn = modules.news && enabledFeeds.length > 0;
  const news = useQuery<Briefing>({
    queryKey: ["feeds", enabledKey],
    enabled: newsOn,
    queryFn: async ({ signal }) => {
      const enabled = enabledFeeds;
      if (!enabled.length) return { items: [], missed: [] } satisfies Briefing;
      const items: NewsItem[] = [];
      const missed: string[] = [];
      const size = 8;
      let lastPublishedCount = 0;
      let lastPublishAt = 0;
      for (let i = 0; i < enabled.length; i += size) {
        if (signal.aborted) break;
        const batch = await pullFeeds(enabled.slice(i, i + size));
        if (signal.aborted) break;
        items.push(...batch.items);
        missed.push(...batch.missed);
        if (i + size < enabled.length) {
          const now = Date.now();
          if (items.length > lastPublishedCount && now - lastPublishAt >= 700) {
            const mixed = mixStories(items, 40);
            if (!signal.aborted) {
              queryClient.setQueryData<Briefing>(["feeds", enabledKey], { items: mixed, missed: [...missed], all: [...items] });
            }
            lastPublishedCount = items.length;
            lastPublishAt = now;
          }
          await new Promise((resolve) => setTimeout(resolve, 40));
        }
      }
      if (!items.length && missed.length) {
        const label = missed.length === 1 ? missed[0] : `${missed.length} sources`;
        throw new Error(`${label} didn’t answer.`);
      }
      const mixed = mixStories(items, 40);
      return { items: mixed, missed, all: items } satisfies Briefing;
    },
    staleTime: 15 * 60_000,
    gcTime: 60 * 60_000,
    placeholderData: (prev) => {
      if (!newsOn) return { items: [], missed: [] };
      if (prev) return prev;
      const ids = enabledKey ? enabledKey.split(",") : [];
      const snap = readNewsSnap(ids);
      return snap ? { items: snap.items, missed: snap.missed, all: snap.all } : undefined;
    },
  });

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === NEWS_REFRESH_SIGNAL) {
        void queryClient.invalidateQueries({ queryKey: ["feeds"] });
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [queryClient]);

  const title = view === "options" ? "Options" : (NAV.find((n) => n.id === view)?.label ?? "Atrium");
  const rawHeadlines = useMemo(() => (newsOn ? (news.data?.items ?? []) : []), [newsOn, news.data?.items]);
  const allStories = useMemo(() => (newsOn ? (news.data?.all ?? rawHeadlines) : []), [newsOn, news.data?.all, rawHeadlines]);
  const newsMissed = useMemo(() => (newsOn ? (news.data?.missed ?? []) : []), [newsOn, news.data?.missed]);
  // Dashboard & Floating News respect Feed curation (muted sources, hidden stories, pinned stories).
  const widgetHeadlines = useMemo(
    () => storiesFor(rawHeadlines, { ...feedPrefs, interest: FEED_ALL }, ""),
    [rawHeadlines, feedPrefs],
  );
  useEffect(() => {
    if (news.isFetching) return;
    const t = window.setTimeout(() => {
      const ids = enabledKey ? enabledKey.split(",") : [];
      writeNewsSnap(ids, widgetHeadlines, newsMissed, allStories);
    }, 600);
    return () => window.clearTimeout(t);
  }, [enabledKey, widgetHeadlines, newsMissed, allStories, news.isFetching]);
  const newsLoading = newsOn && news.isLoading && !rawHeadlines.length;
  const newsErrorMessage = news.error instanceof Error ? news.error.message : undefined;

  const appCtxItems = useMemo(
    () =>
      buildAppContextItems({
        view,
        navTarget: appCtx?.navTarget ?? null,
        floatsAllowed: floats,
        theme,
        railCollapsed,
        dashLocked,
        notesLayout,
        hour24,
        marketHome: marketPrefs.home,
        hiddenDashCount: DASH_CARDS.length - dashVisible(dashOrder, modules, dashHidden).length,
        modules,
        openFloatKinds: windows.map((w) => w.kind),
        hasAnyFloats: windows.length > 0 || notes.some((n) => n.pinned),
        actions: {
          go,
          toggleModule,
          openFloat: (kind) => openWindow(kind),
          closeFloatKind: (kind) => {
            for (const w of windows) if (w.kind === kind) closeWindow(w.id);
          },
          focusSearch: () => {
            const el = document.getElementById("omni") as HTMLInputElement | null;
            el?.focus();
            el?.select();
          },
          newNote: () => {
            const topY = notes.filter((n) => !n.pinned).reduce((m, n) => Math.min(m, n.y), 0) - 10;
            addNote({
              id: uid(),
              text: "",
              color: NOTE_COLORS[0],
              x: 0,
              y: topY,
              z: notes.reduce((m, n) => Math.max(m, n.z), 1) + 1,
              w: 280,
              h: 240,
              pinned: false,
            });
            if (!modules.notes) toggleModule("notes");
            go("notes");
            toast("New note added");
          },
          newEvent: () => {
            requestQuickAdd(`${isoDate()}T09:00`);
            go("calendar");
          },
          openCalAccounts: () => {
            requestOpenCalAccounts();
            go("calendar");
          },
          toggleDashLocked: () => setDashLocked(!dashLocked),
          resetDash: () => {
            resetDash();
            toast("Dashboard layout reset");
          },
          showAllDashCards: () => {
            showAllDashCards();
            toast("All widgets shown");
          },
          toggleNotesLayout: () => setNotesLayout(notesLayout === "board" ? "list" : "board"),
          toggleHour24: () => updateClock((p) => ({ ...p, hour24: !p.hour24 })),
          toggleMarketHome: () =>
            setMarketPrefs({ home: marketPrefs.home === "markets" ? "books" : "markets" }),
          openFeedPane: (pane) => {
            setFeedPane(pane);
            go("news");
          },
          openFeedCurate: () => {
            requestFeedHook("curate");
            go("news");
          },
          refreshView: () => {
            if (view === "weather") refreshWidgetData("weather", queryClient);
            else if (view === "finance") refreshWidgetData("finance", queryClient);
            else if (view === "news") refreshWidgetData("news", queryClient);
            else if (view === "quotes") refreshWidgetData("quote", queryClient);
            else if (view === "system") refreshWidgetData("system", queryClient);
            else void queryClient.invalidateQueries();
            toast("Refreshing…");
          },
          toggleRail: () => setRailCollapsed(!railCollapsed),
          toggleTheme: () => setTheme(theme === "dark" ? "light" : "dark"),
          homeWindows: () => {
            homeWindows();
            const st = useAtrium.getState();
            void homeNativeFloats([
              ...st.windows.map((w) => ({ kind: "widget" as const, id: w.id, x: w.x, y: w.y })),
              ...st.notes.filter((n) => n.pinned).map((n) => ({ kind: "note" as const, id: n.id, x: n.x, y: n.y })),
            ]);
            toast("Brought floating windows back on-screen");
          },
          closeAllFloats: () => closeAllWindows(),
          backupProfile: () => {
            void saveProfileBackup({ dir: profile.backupDir, prompt: profile.backupPrompt })
              .then((res) => {
                if (res.saved) toast(res.path ? `Saved to ${res.path}` : "Profile file downloaded");
              })
              .catch((err) => {
                toast(err instanceof Error ? err.message : "Could not save backup file.");
              });
          },
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      view,
      appCtx?.navTarget,
      floats,
      theme,
      railCollapsed,
      dashOrder,
    dashHidden,
    showAllDashCards,
    dashLocked,
      notesLayout,
      hour24,
      marketPrefs.home,
      modules,
      windows,
      notes,
      profile.backupDir,
      profile.backupPrompt,
      queryClient,
    ],
  );

  const navButtons = NAV.map((n) => {
    const off = Boolean(n.module && modules[n.module] === false);
    return (
      <NavButton
        key={n.id}
        navId={n.id}
        label={off ? `${n.label} · off` : n.label}
        icon={n.icon}
        on={view === n.id}
        onClick={() => go(n.id)}
        collapsed={railCollapsed}
      />
    );
  });

  return (
    <div
      className="flex h-dvh max-h-dvh overflow-hidden bg-background text-foreground"
      onContextMenu={(e) => {
        if (e.defaultPrevented || !shouldOpenContextMenu(e)) return;
        e.preventDefault();
        const navEl = (e.target as HTMLElement | null)?.closest?.("[data-nav-id]");
        const rawNav = navEl?.getAttribute("data-nav-id");
        setAppCtx({
          point: { x: e.clientX, y: e.clientY },
          navTarget: rawNav ? toViewId(rawNav, view) : null,
        });
      }}
    >
      <Suspense fallback={null}>
        <WarmQueries />
      </Suspense>
      <aside
        className={cn(
          "relative z-50 hidden shrink-0 flex-col border-r border-border bg-sidebar lg:flex",
          railCollapsed ? "w-[4.5rem]" : "w-56",
          // Card 199: tablet app: keep the brand below the status bar (edge-to-edge).
          !floats && "pt-[max(env(safe-area-inset-top),1.5rem)] pl-[max(env(safe-area-inset-left),0.5rem)]",
        )}
      >
        <div
          className={cn(
            "flex h-14 shrink-0 items-center gap-3 border-b border-border",
            railCollapsed ? "justify-center px-2" : "px-4",
          )}
        >
          <AtriumBadge />
          {railCollapsed ? null : (
            <div>
              <p className="text-sm font-medium tracking-wide">Atrium</p>
              <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">{`v${APP_VERSION}`}</p>
            </div>
          )}
        </div>
        <div className={cn("flex min-h-0 flex-1 flex-col", railCollapsed ? "p-2" : "p-3")}>
          <nav
            className={cn(
              "flex min-h-0 flex-1 flex-col gap-1",
              railCollapsed ? "overflow-hidden" : "scroll-auto",
            )}
            aria-label="Sections"
          >
            {navButtons}
          </nav>
          <RailFoot
            optionsOn={view === "options"}
            onOptions={() => go("options")}
            collapsed={railCollapsed}
            onToggle={() => setRailCollapsed(!railCollapsed)}
          />
        </div>
      </aside>

      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent side="left" className="flex flex-col bg-sidebar">
          <div className="mb-6 flex items-center gap-3 pr-10">
            <AtriumBadge />
            <div>
              <SheetTitle className="text-sm font-medium tracking-wide">Atrium</SheetTitle>
              <p className="text-xs uppercase tracking-[0.08em] text-muted-foreground">
                {`v${APP_VERSION}`}
              </p>
            </div>
          </div>
          <nav className="flex flex-1 flex-col gap-1" aria-label="All sections">
            {NAV.map((n) => {
              const off = Boolean(n.module && modules[n.module] === false);
              return (
                <NavButton
                  key={n.id}
                  navId={n.id}
                  label={off ? `${n.label} · off` : n.label}
                  icon={n.icon}
                  on={view === n.id}
                  onClick={() => go(n.id)}
                />
              );
            })}
          </nav>
          <RailFoot
            optionsOn={view === "options"}
            onOptions={() => go("options")}
          />
        </SheetContent>
      </Sheet>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <header className={cn("relative z-50 shrink-0 border-b border-border bg-background pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)]", mobileApp ? "pt-[max(env(safe-area-inset-top),1.5rem)]" : "pt-[env(safe-area-inset-top)]")}>
          <h1 className="sr-only">Atrium dashboard</h1>
          <div className="flex h-14 items-center gap-2 px-3 md:gap-3 md:px-4">
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  className="inline-flex size-11 shrink-0 items-center justify-center rounded-md text-foreground hover:bg-muted lg:hidden"
                  aria-label="Open menu"
                  aria-expanded={menuOpen}
                  aria-haspopup="dialog"
                  onClick={() => setMenuOpen(true)}
                >
                  <Menu className="size-5" />
                </button>
              </TooltipTrigger>
              <TooltipContent>Menu</TooltipContent>
            </Tooltip>
            <p className="sr-only">{title}</p>
            <CommandBar floats={floats} go={go} />
            <DeskClock />
            {floats ? <span aria-hidden className="hidden h-5 w-px bg-border/60 lg:block" /> : null}
            <DeskMenu />
            <ThemeToggle />
          </div>
        </header>
        <main
          className="min-h-0 min-w-0 flex-1 overflow-y-auto scroll-auto bg-background p-3 pb-dock md:p-5 lg:p-6 lg:pb-6"
          onFocus={(e) => {
            if (!e.target.matches(":focus-visible")) {
              setFloatsUnder(false);
              return;
            }
            // O9 / 2.4.11: drop the layer only when a float fully covers the focused control —
            // not on every main focus, so floats stay visible while tabbing clear of them.
            const focusRect = (e.target as HTMLElement).getBoundingClientRect();
            const floats = document.querySelectorAll('[aria-label="Floating windows"] article');
            let covered = false;
            for (const el of floats) {
              const r = el.getBoundingClientRect();
              if (
                focusRect.width > 0 &&
                focusRect.height > 0 &&
                focusRect.top >= r.top - 1 &&
                focusRect.bottom <= r.bottom + 1 &&
                focusRect.left >= r.left - 1 &&
                focusRect.right <= r.right + 1
              ) {
                covered = true;
                break;
              }
            }
            setFloatsUnder(covered);
          }}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFloatsUnder(false);
          }}
        >
          <ViewCrash key={view} view={view}>
          {view === "dashboard" && (
            <Suspense fallback={<ViewFallback />}>
              <DashboardView headlines={widgetHeadlines} allHeadlines={allStories} newsLoading={newsLoading} newsError={news.isError} newsMissed={newsMissed} />
            </Suspense>
          )}
          {view === "calendar" && (
            <Suspense fallback={<ViewFallback />}>
              <CalendarView />
            </Suspense>
          )}
          {view === "weather" && modules.weather !== false && (
            <Suspense fallback={<ViewFallback />}>
              <WeatherView />
            </Suspense>
          )}
          {view === "clock" && modules.clock !== false && (
            <Suspense fallback={<ViewFallback />}>
              <ClockView />
            </Suspense>
          )}
          {view === "notes" && modules.notes && (
            <Suspense fallback={<ViewFallback />}>
              <NotesView />
            </Suspense>
          )}
          {view === "finance" && modules.finance && (
            <Suspense fallback={<ViewFallback />}>
              <FinanceView />
            </Suspense>
          )}
          {view === "quotes" && modules.quotes !== false && (
            <Suspense fallback={<ViewFallback />}>
              <QuotesView />
            </Suspense>
          )}
          {view === "news" && modules.news && (
            <Suspense fallback={<ViewFallback />}>
              <FeedView
              items={rawHeadlines}
              allItems={allStories}
              loading={news.isFetching}
              error={news.isError}
              errorMessage={newsErrorMessage}
              missed={newsMissed}
              onRefresh={() => {
                clearFeedCache();
                void queryClient.invalidateQueries({ queryKey: ["feeds"] });
              }}
            />
            </Suspense>
          )}
          {view === "options" && (
            <Suspense fallback={<ViewFallback />}>
              <OptionsView />
            </Suspense>
          )}
          {view === "system" && modules.system !== false && (
            <Suspense fallback={<ViewFallback />}>
              <SystemView />
            </Suspense>
          )}
          </ViewCrash>
        </main>
      </div>

      {floats ? (
        <div role="region" aria-label="Floating windows" className={cn("pointer-events-none fixed inset-0 hidden lg:block", floatsUnder ? "-z-10" : "z-40")}>
          <Suspense fallback={null}>
            <DesktopLayer headlines={widgetHeadlines} allHeadlines={allStories} newsLoading={newsLoading} newsError={news.isError} newsMissed={newsMissed} />
          </Suspense>
        </div>
      ) : null}
      <OverflowMenu
        hideTrigger
        label="App menu"
        menuClassName="w-56"
        open={Boolean(appCtx)}
        onOpenChange={(open) => {
          if (!open) setAppCtx(null);
        }}
        anchorPoint={appCtx?.point ?? null}
        items={appCtxItems}
      />
    </div>
  );
}
