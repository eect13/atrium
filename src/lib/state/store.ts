import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import {
  applyTx,
  booksTitle,
  demoBooks,
  emptyBooks,
  inferAccountKind,
  normalizeAccount,
  normalizeBooks,
  normalizeBudget,
  normalizeTx,
  toBooksFile,
  withoutCvc,
  writeBooksSnap,
} from "../finance/books";
import { arrangeNoteBox, cascadeBox, isNarrow, normalizeWinBox, packNoteSeat, placeWindow, restoreBox, type DeskBox } from "../desktop/desk";
import { defaultWidgetSize, widgetSizePresets } from "../desktop/desk-snap";
import { deskZone, fromManila, isAllDayEvent, manilaParts, NOTE_COLORS, setDeskZone, staleTagline, uid } from "../core/format";
import { isBirthdayCal, preferGoogleRules } from "../calendar/google-cal";
import { normalizeSort, normalizeTab } from "../finance/market-board";
import type {
  Account,
  Books,
  Budget,
  CalendarEvent,
  Feed,
  FloatWin,
  MarketPrefs,
  ModuleId,
  NotesLayout,
  Profile,
  QuoteCcy,
  StickyNote,
  Tx,
  CalMode,
  GCalDesk,
  ViewId,
  WatchItem,
  WidgetKind,
} from "../core/types";
import { applyDeskProfile, DEFAULT_REGION, normalizeMarkets, regionOf } from "../core/region";
import { readBigItem, removeBigItem, writeBigItem } from "./big-storage";
import { isTauri } from "../core/http";
import { normalizeScreen, normalizeScreenCap, normalizeScreenPe, normalizeScreenVol, normalizeScreenYld } from "../finance/screener";
import { DASH_CARDS, DASH_LAYOUT_VER, DEFAULT_DASH, DASH_ROWS_N, DASH_SPAN_N, dashEntry, isDashCardModuleOn, migrateDashLayout, normalizeDash, normalizeDashHidden, normalizeDashRow, normalizeDashSpan, type DashCard } from "./dash";
import { normalizeCalViews, type CalView } from "../calendar/cal-view";
import { asNewsTag, keepNewsChip } from "../feed/headline";
import { safeLaunchView } from "../core/view-crash";
import { DEFAULT_FEED_PREFS, HUB_TOPIC_KEEP_KEY, backfillHubTopics, hubTopicSnapshot, normalizeFeedPrefs, readHubTopicKeep, type FeedPrefs } from "../feed/feed";
import { DEFAULT_CLOCK_PREFS, normalizeClockPrefs, type ClockPrefs } from "../clock/clock";
import { realmRole, realmStorageWired } from "./realm-wire";
import { newDeskFlags } from "../desktop/desk-flags";
import { widgetLook, normalizeDashPrefs, type DashPrefs, type WidgetLook, type WidgetOpts } from "./widget-prefs";
import { FEED_PACKS, NEWS_CATALOG, replaceRetiredFeeds, starterFeedIds } from "../feed/feeds";
import type { FeedPane } from "../core/types";
import { DEFAULT_MARKET_PREFS, DEFAULT_TAGLINE, QUOTE_CCY, WATCH_CATALOG, landingFeedPane, toViewId, withFactoryGlobals, normalizeStockTape } from "../core/types";
import { rememberDigest as pushDigest, type DigestDay } from "../finance/digest";
import { resolveIndexPair } from "../finance/desk-market";
import { DEFAULT_EVENT_CATS, normalizeEventCats, normalizeEvents, remapCatId, type EventCategory } from "../calendar/event-cats";

export const STARTER_FEED_IDS = starterFeedIds("PH");

export const DEFAULT_FEEDS: Feed[] = NEWS_CATALOG.map((f) => ({
  ...f,
  enabled: STARTER_FEED_IDS.includes(f.id),
}));

function withDefaultFeeds(feeds: Feed[], gone: string[] = []) {
  feeds = replaceRetiredFeeds(feeds);
  const skip = new Set(gone);
  const have = new Set(feeds.map((f) => f.id));
  const extra = DEFAULT_FEEDS.filter((f) => !have.has(f.id) && !skip.has(f.id));
  const catalog = new Map(DEFAULT_FEEDS.map((f) => [f.id, f]));
  const next = (extra.length ? [...feeds, ...extra] : feeds).filter((f) => !skip.has(f.id));
  return next.map((f) => {
    const def = catalog.get(f.id);
    const region = def ? def.region : f.region;
    const row: Feed = {
      ...f,
      name: def?.name ?? f.name,
      url: def?.url ?? f.url,
      category: asNewsTag(def?.category ?? f.category),
    };
    if (region) row.region = region;
    else delete row.region;
    return row;
  });
}

function seedStarterFeeds(feeds: Feed[], marketId = "PH") {
  const next = withDefaultFeeds(feeds);
  if (next.some((f) => f.enabled)) return next;
  const ids = new Set(starterFeedIds(marketId));
  return next.map((f) => ({ ...f, enabled: ids.has(f.id) }));
}

function seedEvents(profile?: { region?: string; tz?: string; locale?: string }): CalendarEvent[] {
  const prev = deskZone();
  if (profile) applyDeskProfile(profile);
  try {
    const { year, month, day } = manilaParts();
    const at = (d: number, h: number, min = 0) => fromManila(year, month, d, h, min).toISOString();
    return [
      {
        id: uid(),
        title: "Weekly planning",
        start: at(day, 9),
        end: at(day, 10),
        cat: "work",
        loc: "",
        source: "local",
      },
      {
        id: uid(),
        title: "Focus block",
        start: at(day, 14),
        end: at(day, 16),
        cat: "work",
        loc: "",
        source: "local",
      },
      {
        id: uid(),
        title: "Deep work",
        start: at(day + 1, 14),
        end: at(day + 1, 17),
        cat: "work",
        loc: "",
        source: "local",
      },
      {
        id: uid(),
        title: "Gym",
        start: at(day + 2, 18),
        end: at(day + 2, 19),
        cat: "health",
        loc: "",
        source: "local",
      },
      {
        id: uid(),
        title: "Open day",
        start: fromManila(year, month, day + 3, 0).toISOString(),
        end: fromManila(year, month, day + 3, 23, 59).toISOString(),
        cat: "personal",
        loc: "",
        source: "local",
        allDay: true,
      },
    ];
  } finally {
    setDeskZone(prev);
  }
}

type Modules = Record<ModuleId, boolean>;

type Data = {
  profile: Profile;
  theme: "dark" | "light";
  view: ViewId;
  modules: Modules;
  events: CalendarEvent[];
  eventCats: EventCategory[];
  notes: StickyNote[];
  notesLayout: NotesLayout;
  windows: FloatWin[];
  winBox: Partial<Record<WidgetKind, DeskBox>>;
  winBoxSm: Partial<Record<WidgetKind, DeskBox>>;
  books: Books;
  accounts: Account[];
  budgets: Budget[];
  txs: Tx[];
  watch: WatchItem[];
  feeds: Feed[];
  feedGone: string[];
  quoteCcy: QuoteCcy;
  marketPrefs: MarketPrefs;
  dashOrder: DashCard[];
  dashHidden: DashCard[];
  dashLocked: boolean;
  dashSpan: Partial<Record<DashCard, number>>;
  dashRow: Partial<Record<DashCard, 1 | 2>>;
  dashLayoutVer: number;
  /** Per-widget options (Card 161): helper copy off by default. */
  dashPrefs: DashPrefs;
  /** @deprecated Pre-Card 128 peek mode; superseded by `calViews`. Kept for persisted back-compat. */
  calPeek: "auto" | "month" | "week";
  /** Calendar widget / float view (Today | Week | Month) per widget id. Missing = Month. */
  calViews: Record<string, CalView>;
  newsQuery: string;
  /** Legacy tag chip (pre-Feed). Kept for back-compat; Feed uses feedPrefs.interest. */
  newsTag: string;
  feedPrefs: FeedPrefs;
  clockPrefs: ClockPrefs;
  railCollapsed: boolean;
  boardQuery: string;
  boardFocus: string | null;
  calMode: CalMode;
  calCursor: string;
  gcalCals: GCalDesk[];
  gcalOff: string[];
  digests: DigestDay[];
};

type State = Data & {
  setView: (v: ViewId) => void;
  /** Card 188: Feed sub-tab (not persisted; an old "topics" view opens Topics once). */
  feedPane: FeedPane;
  setFeedPane: (p: FeedPane) => void;
  setTheme: (t: "dark" | "light") => void;
  toggleModule: (id: ModuleId) => void;
  setProfile: (p: Partial<Profile>) => void;
  addEvent: (e: CalendarEvent) => void;
  updateEvent: (id: string, patch: Partial<CalendarEvent>) => void;
  removeEvent: (id: string) => void;
  setEventCats: (cats: EventCategory[]) => void;
  addEventCat: (cat: EventCategory) => void;
  updateEventCat: (id: string, patch: Partial<EventCategory>) => void;
  removeEventCat: (id: string, remapTo?: string) => void;
  importEvents: (e: CalendarEvent[]) => number;
  setGcalCals: (cals: GCalDesk[], off?: string[]) => void;
  toggleGcal: (id: string) => void;
  addNote: (n: StickyNote) => void;
  updateNote: (id: string, patch: Partial<StickyNote>) => void;
  reorderNotes: (ids: string[]) => void;
  removeNote: (id: string) => void;
  pinNote: (id: string) => void;
  unpinNote: (id: string) => void;
  pinAllNotes: () => void;
  unpinAllNotes: () => void;
  arrangeNotes: () => void;
  setNotesLayout: (v: NotesLayout) => void;
  openWindow: (kind: WidgetKind) => void;
  updateWindow: (id: string, patch: Partial<FloatWin>) => void;
  closeWindow: (id: string) => void;
  closeAllWindows: () => void;
  homeWindows: () => void;
  raise: (kind: "note" | "win", id: string) => void;
  addTx: (t: Tx) => void;
  updateTx: (id: string, patch: Partial<Tx>) => void;
  removeTx: (id: string) => void;
  setAccounts: (a: Account[]) => void;
  addAccount: (a: Account) => void;
  updateAccount: (id: string, patch: Partial<Account>) => void;
  removeAccount: (id: string, opts?: { unhook?: boolean }) => void;
  updateBudget: (id: string, patch: Partial<Budget>) => void;
  addBudget: (b: Budget) => void;
  removeBudget: (id: string) => void;
  setBooks: (p: Partial<Books>) => void;
  replaceBooks: (file: { books: Books; accounts: Account[]; budgets: Budget[]; txs: Tx[] }, opts?: { snapshot?: boolean }) => void;
  clearBooks: () => void;
  reloadSampleBooks: () => void;
  addWatch: (item: WatchItem) => void;
  removeWatch: (id: string) => void;
  updateWatch: (id: string, patch: Partial<WatchItem>) => void;
  setQuoteCcy: (ccy: QuoteCcy) => void;
  setMarketPrefs: (p: Partial<MarketPrefs>) => void;
  setDashOrder: (order: DashCard[]) => void;
  toggleDashCard: (id: DashCard) => void;
  showAllDashCards: () => void;
  setDashLocked: (v: boolean) => void;
  setDashSpan: (id: DashCard, n: number) => void;
  setDashRow: (id: DashCard, rows: 1 | 2) => void;
  resetDash: () => void;
  setCalPeek: (v: "auto" | "month" | "week") => void;
  setCalView: (widgetId: string, v: CalView) => void;
  setWidgetLook: (patch: Partial<WidgetLook>) => void;
  /** Card 212: tray / Ctrl+Shift+F12 / Options › Unlock all. */
  unlockAllWindows: () => void;
  setNewsQuery: (q: string) => void;
  setNewsTag: (t: string) => void;
  updateFeed: (fn: (p: FeedPrefs) => FeedPrefs) => void;
  updateClock: (fn: (p: ClockPrefs) => ClockPrefs) => void;
  setWidgetOpt: <K extends keyof WidgetOpts, P extends keyof WidgetOpts[K] & string>(id: K, key: P, val: WidgetOpts[K][P]) => void;
  toggleFeed: (id: string) => void;
  setFeedPack: (packId: string, on: boolean) => void;
  enableStarterFeeds: () => void;
  addFeed: (f: Feed) => void;
  removeFeed: (id: string) => void;
  setRailCollapsed: (v: boolean) => void;
  setBoardQuery: (q: string) => void;
  setBoardFocus: (id: string | null) => void;
  setCalMode: (v: CalMode) => void;
  setCalCursor: (iso: string) => void;
  rememberDigest: (day: DigestDay) => void;
  reset: () => void;
  wipeProfile: () => void;
};

const SPARK_RANGE_IDS = ["1d", "1w", "1m", "3m", "6m", "1y"] as const;

function asCoord(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function asProfile(raw?: Partial<Profile> | null, fallback?: Profile): Profile {
  const name = typeof raw?.name === "string" ? raw.name : (fallback?.name ?? "");
  const city = typeof raw?.city === "string" ? raw.city : (fallback?.city ?? "");
  const line = typeof raw?.tagline === "string" ? raw.tagline.trim() : (fallback?.tagline ?? "");
  const tagline = staleTagline(line) || (fallback?.tagline ? staleTagline(fallback.tagline) : "");
  const region = regionOf(raw?.region ?? fallback?.region).id;
  const r = regionOf(region);
  const backupDir =
    typeof raw?.backupDir === "string"
      ? raw.backupDir.trim()
      : typeof fallback?.backupDir === "string"
        ? fallback.backupDir.trim()
        : "";
  const backupPrompt = raw?.backupPrompt ?? fallback?.backupPrompt;
  return {
    name,
    city,
    lat: asCoord(raw?.lat ?? fallback?.lat),
    lon: asCoord(raw?.lon ?? fallback?.lon),
    tagline,
    region,
    tz: typeof raw?.tz === "string" && raw.tz.trim() ? raw.tz.trim() : (fallback?.tz || r.tz),
    locale: typeof raw?.locale === "string" && raw.locale.trim() ? raw.locale.trim() : (fallback?.locale || r.locale),
    markets: normalizeMarkets(raw?.markets ?? fallback?.markets, region),
    ...(backupDir ? { backupDir } : {}),
    ...(backupPrompt ? { backupPrompt: true } : {}),
  };
}

function asBooksName(books: Books | undefined, profileName: string): Books | undefined {
  if (!books) return books;
  if (books.name === "Eric — personal books" || books.name === "Eric - personal books") {
    return { ...books, name: booksTitle(profileName) };
  }
  return books;
}

function windowSize(kind: WidgetKind) {
  return defaultWidgetSize(kind);
}

function boxesNow(s: Pick<Data, "winBox" | "winBoxSm">) {
  return isNarrow() ? (s.winBoxSm ?? {}) : (s.winBox ?? {});
}

function withBox(s: Data, kind: WidgetKind, box: DeskBox): Pick<Data, "winBox" | "winBoxSm"> {
  if (isNarrow()) return { winBox: s.winBox, winBoxSm: { ...s.winBoxSm, [kind]: box } };
  return { winBox: { ...s.winBox, [kind]: box }, winBoxSm: s.winBoxSm };
}

function snapBooks(slice: Pick<Data, "books" | "accounts" | "budgets" | "txs">) {
  writeBooksSnap(toBooksFile(slice));
}

function demoDesk(): Data {
  const base = blankDesk();
  const demo = demoBooks();
  return {
    ...base,
    events: seedEvents(base.profile),
    notes: [
      {
        id: uid(),
        text: "Welcome to Atrium\nName the desk in Options.",
        color: NOTE_COLORS[0],
        x: 36,
        y: 36,
        z: 1,
        w: 208,
        h: 200,
        pinned: false,
      },
      {
        id: uid(),
        text: "Pin a city for weather",
        color: NOTE_COLORS[3],
        x: 248,
        y: 48,
        z: 2,
        w: 208,
        h: 176,
        pinned: false,
      },
    ],
    books: demo.books,
    accounts: demo.accounts,
    budgets: demo.budgets,
    txs: demo.txs,
    watch: WATCH_CATALOG.filter((w) => ["bdo", "sm", "jfc", "btc", "eth", "usdphp", "spx", "gold"].includes(w.id)),
  };
}

function initial(): Data { return blankDesk(); }

function blankDesk(): Data {
  const empty = emptyBooks("");
  return {
    profile: { name: "", city: "", lat: null, lon: null, tagline: DEFAULT_TAGLINE, region: DEFAULT_REGION, tz: regionOf(DEFAULT_REGION).tz, locale: regionOf(DEFAULT_REGION).locale, markets: [DEFAULT_REGION] },
    theme: "dark",
    view: "dashboard",
    modules: { calendar: true, weather: true, clock: true, notes: true, finance: true, news: true, quotes: true, system: true },
    events: [],
    eventCats: DEFAULT_EVENT_CATS.map((c) => ({ ...c })),
    notes: [],
    notesLayout: "board",
    windows: [],
    winBox: {},
    winBoxSm: {},
    books: empty.books,
    accounts: empty.accounts,
    budgets: empty.budgets,
    txs: empty.txs,
    watch: [],
    feeds: NEWS_CATALOG.map((f) => ({ ...f, enabled: false })),
    feedGone: [],
    quoteCcy: "PHP",
    marketPrefs: { ...DEFAULT_MARKET_PREFS },
    dashOrder: [...DEFAULT_DASH],
    dashHidden: [],
    dashLocked: true,
    dashSpan: {},
    dashRow: {},
    dashLayoutVer: DASH_LAYOUT_VER,
    dashPrefs: { widgets: {} },
    calPeek: "auto",
    calViews: {},
    newsQuery: "",
    newsTag: "All",
    feedPrefs: { ...DEFAULT_FEED_PREFS },
    clockPrefs: { ...DEFAULT_CLOCK_PREFS },
    railCollapsed: false,
    boardQuery: "",
    boardFocus: null,
    calMode: "month",
    calCursor: "",
    gcalCals: [],
    gcalOff: [],
    digests: [],
  };
}

function applyTheme(theme: "dark" | "light") {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const already =
    root.classList.contains("light") === (theme === "light") && root.style.colorScheme === theme;
  const paint = () => {
    const meta = document.querySelector('meta[name="theme-color"]');
    meta?.setAttribute("content", theme === "light" ? "#f3efe6" : "#0c0c0d");
  };
  if (already) {
    paint();
    return;
  }
  const go = () => {
    root.classList.toggle("light", theme === "light");
    root.style.colorScheme = theme;
    paint();
  };
  const reduce =
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!reduce && typeof document.startViewTransition === "function") {
    document.startViewTransition(go);
  } else {
    go();
  }
}

function unhookTx(t: Tx, accountId: string): Tx {
  const hit = t.accountId === accountId || t.transferToId === accountId;
  if (!hit) return t;
  const next: Tx = { ...t };
  if (t.kind === "transfer" || t.transferToId) {
    next.kind = "expense";
    delete next.transferToId;
    if (next.amount > 0) next.amount = -Math.abs(next.amount);
  }
  if (t.accountId === accountId) delete next.accountId;
  return next;
}

let launchViewDone = false;

export const useAtrium = create<State>()(
  persist(
    (set) => ({
      ...initial(),
      setView: (view) => set({ view }),
      feedPane: "latest",
      setFeedPane: (feedPane) => set({ feedPane }),
      setTheme: (theme) => {
        applyTheme(theme);
        set({ theme });
      },
      toggleModule: (id) =>
        set((s) => {
          if (id === "calendar") return s;
          const next = { ...s.modules, [id]: !s.modules[id] };
          const view = s.view === id && !next[id] ? "dashboard" : s.view;
          let windows = s.windows;
          if (id === "finance" && !next.finance) {
            windows = windows.filter((w) => w.kind !== "finance");
          }
          if (id === "news" && !next.news) {
            windows = windows.filter((w) => w.kind !== "news");
          }
          if (id === "quotes" && !next.quotes) {
            windows = windows.filter((w) => w.kind !== "quote");
          }
          if (id === "weather" && !next.weather) {
            windows = windows.filter((w) => w.kind !== "weather");
          }
          if (id === "clock" && !next.clock) {
            windows = windows.filter((w) => w.kind !== "clock");
          }
          if (id === "system" && !next.system) {
            windows = windows.filter((w) => w.kind !== "system");
          }
          return { modules: next, view, windows };
        }),
      setProfile: (p) =>
        set((s) => {
          const next = asProfile({ ...s.profile, ...p }, s.profile);
          applyDeskProfile(next);
          const touchedMarkets = p.markets != null || (p.region != null && p.region !== s.profile.region);
          const pair = touchedMarkets
            ? resolveIndexPair(next.markets ?? [next.region], s.marketPrefs.baseIndex, s.marketPrefs.compareIndex)
            : null;
          return {
            profile: next,
            marketPrefs: pair ? { ...s.marketPrefs, baseIndex: pair.base, compareIndex: pair.peer } : s.marketPrefs,
          };
        }),
      addEvent: (e) => set((s) => ({ events: [...s.events, e] })),
      updateEvent: (id, patch) =>
        set((s) => ({
          events: s.events.map((e) => (e.id === id ? { ...e, ...patch } : e)),
        })),
      removeEvent: (id) => set((s) => ({ events: s.events.filter((e) => e.id !== id) })),
      setEventCats: (cats) => set({ eventCats: normalizeEventCats(cats) }),
      addEventCat: (cat) =>
        set((s) => {
          if (s.eventCats.some((c) => c.id === cat.id)) return s;
          return { eventCats: [...s.eventCats, cat] };
        }),
      updateEventCat: (id, patch) =>
        set((s) => ({
          eventCats: s.eventCats.map((c) => (c.id === id ? { ...c, ...patch, id: c.id } : c)),
        })),
      removeEventCat: (id, remapTo) =>
        set((s) => {
          if (s.eventCats.length <= 1) return s;
          const fallback = remapCatId(s.eventCats, id, remapTo);
          return {
            eventCats: s.eventCats.filter((c) => c.id !== id),
            events: s.events.map((e) => (e.cat === id ? { ...e, cat: fallback } : e)),
          };
        }),
      importEvents: (incoming) => {
        let added = 0;
        set((s) => {
          const events = preferGoogleRules(s.events, incoming).slice();
          const indexById = new Map(events.map((e, i) => [e.id, i]));
          const extra: typeof incoming = [];
          let changed = false;
          const stampOf = (e: { start: string; title: string }) => `${e.start}|${e.title}`;
          for (const e of incoming) {
            let idx = indexById.get(e.id);
            if (idx == null && e.source === "google" && e.calId) {
              const prefix = `g-${e.calId}-`;
              if (e.id.startsWith(prefix)) idx = indexById.get(`g-${e.id.slice(prefix.length)}`);
            }
            if (idx == null && e.source === "google") {
              idx = events.findIndex((x) => x.source === "google" && !x.calId && stampOf(x) === stampOf(e));
              if (idx < 0) idx = undefined;
            }
            if (idx != null && e.source === "google") {
              const prev = events[idx]!;
              if (prev.id !== e.id) indexById.delete(prev.id);
              events[idx] = {
                ...prev,
                id: e.id,
                title: e.title,
                start: e.start,
                end: e.end,
                loc: e.loc,
                cat: e.cat,
                allDay: e.allDay,
                calId: e.calId ?? prev.calId,
                source: "google",
                repeat: e.repeat ?? prev.repeat,
                repeatInterval: e.repeatInterval ?? prev.repeatInterval,
                repeatUntil: e.repeatUntil ?? prev.repeatUntil,
                repeatCount: e.repeatCount ?? prev.repeatCount,
                skip: [...new Set([...(prev.skip ?? []), ...(e.skip ?? [])])],
                color: prev.color ?? e.color,
                reminder: prev.reminder ?? e.reminder,
                guests: e.guests ?? prev.guests,
                meet: e.meet ?? prev.meet,
              };
              indexById.set(e.id, idx);
              changed = true;
              continue;
            }
            if (idx != null) continue;
            const stamp = stampOf(e);
            if (events.some((x) => stampOf(x) === stamp) || extra.some((x) => stampOf(x) === stamp)) continue;
            extra.push(e);
            added += 1;
          }
          if (!changed && !extra.length) return s;
          return { events: extra.length ? [...events, ...extra] : events };
        });
        return added;
      },
      setGcalCals: (cals, off) =>
        set((s) => {
          if (off) return { gcalCals: cals, gcalOff: off };
          const known = new Set(s.gcalCals.map((c) => c.id));
          const still = s.gcalOff.filter((id) => cals.some((c) => c.id === id));
          const fresh = (s.gcalCals.length ? cals.filter((c) => !known.has(c.id)) : cals)
            .filter((c) => c.lane !== "mine" && !isBirthdayCal(c))
            .map((c) => c.id);
          return { gcalCals: cals, gcalOff: [...new Set([...still, ...fresh])] };
        }),
      toggleGcal: (id) =>
        set((s) => ({
          gcalOff: s.gcalOff.includes(id) ? s.gcalOff.filter((x) => x !== id) : [...s.gcalOff, id],
        })),
      addNote: (n) => set((s) => ({ notes: [...s.notes, n] })),
      updateNote: (id, patch) =>
        set((s) => ({
          notes: s.notes.map((n) => {
            if (n.id !== id) return n;
            const next = { ...n, ...patch };
            if (n.pinned && (patch.x != null || patch.y != null || patch.w != null || patch.h != null)) {
              next.fx = next.x;
              next.fy = next.y;
              next.fw = next.w;
              next.fh = next.h;
            }
            return next;
          }),
        })),
      reorderNotes: (ids) =>
        set((s) => {
          const rank = new Map(ids.map((id, i) => [id, i]));
          let changed = false;
          const notes = s.notes.map((n) => {
            const idx = rank.get(n.id);
            if (idx == null || (n.y === idx * 10 && n.x === 0)) return n;
            changed = true;
            return { ...n, y: idx * 10, x: 0 };
          });
          return changed ? { notes } : s;
        }),
      removeNote: (id) => set((s) => ({ notes: s.notes.filter((n) => n.id !== id) })),
      pinNote: (id) =>
        set((s) => {
          const note = s.notes.find((n) => n.id === id);
          if (!note || note.pinned) return s;
          const pinnedN = s.notes.filter((n) => n.pinned).length;
          const z = nextZ(s);
          return {
            notes: s.notes.map((n) => {
              if (n.id !== id) return n;
              const saved =
                n.fx != null
                  ? { x: n.fx, y: n.fy ?? n.y, w: n.fw ?? n.w, h: n.fh ?? n.h }
                  : undefined;
              const box = saved
                ? restoreBox(saved, { w: n.w, h: n.h }, pinnedN)
                : arrangeNoteBox({ w: n.w, h: n.h }, pinnedN, pinnedN + 1);
              return { ...n, pinned: true, z, ...box };
            }),
          };
        }),
      unpinNote: (id) =>
        set((s) => {
          const note = s.notes.find((n) => n.id === id);
          if (!note?.pinned) return s;
          const parked = s.notes.filter((n) => n.id !== id && !n.pinned);
          const seat = packNoteSeat(
            parked.map((n) => ({ x: n.x, y: n.y, w: n.w, h: n.h })),
            { w: note.w, h: note.h },
          );
          return {
            notes: s.notes.map((n) =>
              n.id === id
                ? { ...n, pinned: false, fx: n.x, fy: n.y, fw: n.w, fh: n.h, x: seat.x, y: seat.y, w: seat.w, h: seat.h }
                : n,
            ),
          };
        }),
      pinAllNotes: () =>
        set((s) => {
          if (!s.notes.length) return s;
          let z = nextZ(s);
          const opening = s.notes.filter((n) => !n.pinned);
          let i = 0;
          return {
            notes: s.notes.map((n) => {
              if (n.pinned) return n;
              const zz = z;
              z += 1;
              const saved =
                n.fx != null ? { x: n.fx, y: n.fy ?? n.y, w: n.fw ?? n.w, h: n.fh ?? n.h } : undefined;
              const box = saved
                ? restoreBox(saved, { w: n.w, h: n.h }, i)
                : arrangeNoteBox({ w: n.w, h: n.h }, i, opening.length);
              i += 1;
              return { ...n, pinned: true, z: zz, ...box, fx: box.x, fy: box.y, fw: box.w, fh: box.h };
            }),
          };
        }),
      unpinAllNotes: () =>
        set((s) => {
          const parked = s.notes.filter((n) => !n.pinned).map((n) => ({ x: n.x, y: n.y, w: n.w, h: n.h }));
          return {
            notes: s.notes.map((n) => {
              if (!n.pinned) return n;
              const seat = packNoteSeat(parked, { w: n.w, h: n.h });
              parked.push(seat);
              return { ...n, pinned: false, fx: n.x, fy: n.y, fw: n.w, fh: n.h, x: seat.x, y: seat.y, w: seat.w, h: seat.h };
            }),
          };
        }),
      arrangeNotes: () =>
        set((s) => {
          const live = s.notes.filter((n) => n.pinned).length;
          let i = 0;
          return {
            notes: s.notes.map((n) => {
              if (!n.pinned) return n;
              const box = arrangeNoteBox({ w: n.w, h: n.h }, i, live);
              i += 1;
              return { ...n, ...box, fx: box.x, fy: box.y, fw: box.w, fh: box.h };
            }),
          };
        }),
      setNotesLayout: (notesLayout) => set({ notesLayout }),
      openWindow: (kind) =>
        set((s) => {
          const existing = s.windows.find((w) => w.kind === kind);
          if (existing) {
            const z = nextZ(s);
            return { windows: s.windows.map((w) => (w.id === existing.id ? { ...w, z } : w)) };
          }
          const n = s.windows.length;
          const baseSize = widgetLook(s.dashPrefs).compact
            ? (() => {
                const p = widgetSizePresets(kind)[0];
                return p ? { w: p.w, h: p.h } : windowSize(kind);
              })()
            : windowSize(kind);
          return {
            windows: [
              ...s.windows,
              {
                id: uid(),
                kind,
                z: nextZ(s),
                ...cascadeBox(restoreBox(boxesNow(s)[kind], baseSize, n), s.windows),
                ...newDeskFlags(widgetLook(s.dashPrefs).deskNew),
              },
            ],
          };
        }),
      updateWindow: (id, patch) =>
        set((s) => {
          const hit = s.windows.find((w) => w.id === id);
          const next = s.windows.map((w) => (w.id === id ? { ...w, ...patch } : w));
          const moved = hit && (patch.x != null || patch.y != null || patch.w != null || patch.h != null);
          if (!moved || !hit) return { windows: next };
          const w = next.find((x) => x.id === id)!;
          return { windows: next, ...withBox(s, hit.kind, { x: w.x, y: w.y, w: w.w, h: w.h }) };
        }),
      closeWindow: (id) =>
        set((s) => {
          const w = s.windows.find((x) => x.id === id);
          return {
            windows: s.windows.filter((x) => x.id !== id),
            ...(w ? withBox(s, w.kind, { x: w.x, y: w.y, w: w.w, h: w.h }) : {}),
          };
        }),
      closeAllWindows: () =>
        set((s) => {
          let winBox = { ...s.winBox };
          let winBoxSm = { ...s.winBoxSm };
          const target = isNarrow() ? winBoxSm : winBox;
          for (const w of s.windows) target[w.kind] = { x: w.x, y: w.y, w: w.w, h: w.h };
          if (isNarrow()) winBoxSm = target;
          else winBox = target;
          return { windows: [], winBox, winBoxSm };
        }),
      homeWindows: () =>
        set((s) => {
          const windows = s.windows.map((w, i) => ({ ...w, ...placeWindow({ w: w.w, h: w.h }, i) }));
          let pinned = 0;
          const live = s.notes.filter((n) => n.pinned).length;
          const notes = s.notes.map((n) => {
            if (!n.pinned) return n;
            const box = arrangeNoteBox({ w: n.w, h: n.h }, pinned, live);
            pinned += 1;
            return { ...n, ...box, fx: box.x, fy: box.y, fw: box.w, fh: box.h };
          });
          let winBox = { ...s.winBox };
          let winBoxSm = { ...s.winBoxSm };
          const target = isNarrow() ? winBoxSm : winBox;
          for (const w of windows) target[w.kind] = { x: w.x, y: w.y, w: w.w, h: w.h };
          if (isNarrow()) winBoxSm = target;
          else winBox = target;
          return { windows, notes, winBox, winBoxSm };
        }),
      raise: (kind, id) =>
        set((s) => {
          const top = Math.max(0, ...s.notes.map((n) => n.z), ...s.windows.map((w) => w.z));
          const current =
            kind === "note"
              ? s.notes.find((n) => n.id === id)?.z
              : s.windows.find((w) => w.id === id)?.z;
          if (current === top) return s;
          const z = top + 1;
          if (kind === "note") {
            return { notes: s.notes.map((n) => (n.id === id ? { ...n, z } : n)) };
          }
          return { windows: s.windows.map((w) => (w.id === id ? { ...w, z } : w)) };
        }),
      addTx: (t) =>
        set((s) => {
          const accountId = t.accountId ?? s.accounts[0]?.id;
          const tx = { ...t, accountId };
          const accounts = applyTx(s.accounts, tx, 1);
          const next = { txs: [tx, ...s.txs], accounts };
          snapBooks({ books: s.books, budgets: s.budgets, ...next });
          return next;
        }),
      updateTx: (id, patch) =>
        set((s) => {
          const prev = s.txs.find((x) => x.id === id);
          if (!prev) return s;
          const nextTx = { ...prev, ...patch };
          const accounts = applyTx(applyTx(s.accounts, prev, -1), nextTx, 1);
          const txs = s.txs.map((x) => (x.id === id ? nextTx : x));
          snapBooks({ books: s.books, budgets: s.budgets, accounts, txs });
          return { txs, accounts };
        }),
      removeTx: (id) =>
        set((s) => {
          const t = s.txs.find((x) => x.id === id);
          const txs = s.txs.filter((x) => x.id !== id);
          const accounts = t ? applyTx(s.accounts, t, -1) : s.accounts;
          snapBooks({ books: s.books, budgets: s.budgets, accounts, txs });
          return { txs, accounts };
        }),
      setAccounts: (accounts) =>
        set((s) => {
          snapBooks({ books: s.books, accounts, budgets: s.budgets, txs: s.txs });
          return { accounts };
        }),
      addAccount: (a) =>
        set((s) => {
          const accounts = [...s.accounts, a];
          snapBooks({ books: s.books, accounts, budgets: s.budgets, txs: s.txs });
          return { accounts };
        }),
      updateAccount: (id, patch) =>
        set((s) => {
          const accounts = s.accounts.map((a) => {
            if (a.id !== id) return a;
            return (
              normalizeAccount({ ...a, ...patch, id }, 0) ?? {
                ...a,
                ...patch,
                id,
                kind: inferAccountKind({ ...a, ...patch, id }),
              }
            );
          });
          snapBooks({ books: s.books, accounts, budgets: s.budgets, txs: s.txs });
          return { accounts };
        }),
      removeAccount: (id, opts) =>
        set((s) => {
          if (s.accounts.length <= 1) return s;
          const accounts = s.accounts.filter((a) => a.id !== id);
          const txs = opts?.unhook ? s.txs.map((t) => unhookTx(t, id)) : s.txs.filter((t) => t.accountId !== id && t.transferToId !== id);
          snapBooks({ books: s.books, accounts, budgets: s.budgets, txs });
          return { accounts, txs };
        }),
      updateBudget: (id, patch) =>
        set((s) => {
          const budgets = s.budgets.map((b) => (b.id === id ? { ...b, ...patch } : b));
          snapBooks({ books: s.books, accounts: s.accounts, budgets, txs: s.txs });
          return { budgets };
        }),
      addBudget: (b) =>
        set((s) => {
          if (s.budgets.some((x) => x.id === b.id)) return s;
          const budgets = [...s.budgets, b];
          snapBooks({ books: s.books, accounts: s.accounts, budgets, txs: s.txs });
          return { budgets };
        }),
      removeBudget: (id) =>
        set((s) => {
          const budgets = s.budgets.filter((b) => b.id !== id);
          snapBooks({ books: s.books, accounts: s.accounts, budgets, txs: s.txs });
          return { budgets };
        }),
      setBooks: (p) =>
        set((s) => {
          const books = { ...s.books, ...p };
          snapBooks({ books, accounts: s.accounts, budgets: s.budgets, txs: s.txs });
          return { books };
        }),
      replaceBooks: (file, opts) =>
        set(() => {
          const next = {
            books: normalizeBooks(file.books),
            accounts: file.accounts.map((a, i) => normalizeAccount(a, i)).filter((a): a is Account => Boolean(a)),
            budgets: file.budgets.map((b, i) => normalizeBudget(b, i)).filter((b): b is Budget => Boolean(b)),
            txs: file.txs.map((t, i) => normalizeTx(t, i)).filter((t): t is Tx => Boolean(t)),
          };
          if (opts?.snapshot !== false) snapBooks(next);
          return next;
        }),
      clearBooks: () =>
        set((s) => {
          const next = emptyBooks(s.books.name);
          snapBooks(next);
          return next;
        }),
      reloadSampleBooks: () =>
        set((s) => {
          const next = demoBooks(s.profile.name);
          snapBooks(next);
          return next;
        }),
      addWatch: (item) =>
        set((s) => {
          if (s.watch.some((w) => w.id === item.id || w.symbol === item.symbol)) return s;
          return { watch: [...s.watch, item] };
        }),
      removeWatch: (id) => set((s) => ({ watch: s.watch.filter((w) => w.id !== id) })),
      updateWatch: (id, patch) =>
        set((s) => ({
          watch: s.watch.map((w) => (w.id === id ? { ...w, ...patch } : w)),
        })),
      setQuoteCcy: (quoteCcy) => set({ quoteCcy }),
      setMarketPrefs: (p) =>
        set((s) => {
          const marketPrefs = { ...s.marketPrefs, ...p };
          marketPrefs.tab = normalizeTab(marketPrefs.tab);
          if (p.baseIndex != null || p.compareIndex != null) {
            const ids = normalizeMarkets(s.profile.markets, s.profile.region);
            const pair = resolveIndexPair(ids, marketPrefs.baseIndex, marketPrefs.compareIndex);
            marketPrefs.baseIndex = pair.base;
            marketPrefs.compareIndex = pair.peer;
          }
          return { marketPrefs };
        }),
      setDashOrder: (order) => set({ dashOrder: normalizeDash(order) }),
      toggleDashCard: (id) =>
        set((s) => {
          const entry = dashEntry(id);
          if (entry.need && !isDashCardModuleOn(id, s.modules)) {
            return {
              modules: { ...s.modules, [entry.need]: true },
              dashHidden: s.dashHidden.filter((c) => c !== id),
            };
          }
          const isHidden = s.dashHidden.includes(id);
          return {
            dashHidden: isHidden ? s.dashHidden.filter((c) => c !== id) : [...s.dashHidden, id],
          };
        }),
      showAllDashCards: () =>
        set((s) => {
          const nextMods = { ...s.modules };
          for (const id of DASH_CARDS) {
            const need = dashEntry(id).need;
            if (need) nextMods[need] = true;
          }
          return { modules: nextMods, dashHidden: [] };
        }),
      setDashLocked: (dashLocked) => set({ dashLocked }),
      setDashSpan: (id, n) =>
        set((s) => {
          const next = { ...s.dashSpan };
          if (n === DASH_SPAN_N[id]) delete next[id];
          else next[id] = n;
          return { dashSpan: next };
        }),
      setDashRow: (id, rows) =>
        set((s) => {
          const next = { ...s.dashRow };
          if (rows === DASH_ROWS_N[id]) delete next[id];
          else next[id] = rows;
          return { dashRow: next };
        }),
      resetDash: () => set({ dashOrder: [...DEFAULT_DASH], dashHidden: [], dashSpan: {}, dashRow: {} }),
      setWidgetOpt: (id, key, on) =>
        set((s) => ({ dashPrefs: { ...s.dashPrefs, widgets: { ...s.dashPrefs.widgets, [id]: { ...(s.dashPrefs.widgets[id] ?? {}), [key]: on } } } })),
      unlockAllWindows: () => set((s) => ({ windows: s.windows.map((w) => (w.locked ? { ...w, locked: false } : w)) })),
      setWidgetLook: (patch) => set((s) => ({ dashPrefs: normalizeDashPrefs({ ...s.dashPrefs, look: { ...(s.dashPrefs.look ?? {}), ...patch } }) })),
      setCalPeek: (calPeek) => set({ calPeek }),
      setCalView: (widgetId, v) => set((s) => ({ calViews: normalizeCalViews({ ...s.calViews, [widgetId]: v }) })),
      setNewsQuery: (newsQuery) => set({ newsQuery }),
      setNewsTag: (newsTag) => set({ newsTag }),
      updateFeed: (fn) => set((s) => ({ feedPrefs: normalizeFeedPrefs(fn(s.feedPrefs)) })),
      updateClock: (fn) => set((s) => ({ clockPrefs: normalizeClockPrefs(fn(s.clockPrefs)) })),
      toggleFeed: (id) =>
        set((s) => ({
          feeds: s.feeds.map((f) => (f.id === id ? { ...f, enabled: !f.enabled } : f)),
        })),
      setFeedPack: (packId, on) =>
        set((s) => {
          const pack = FEED_PACKS.find((p) => p.id === packId);
          if (!pack) return s;
          const ids = new Set(pack.ids);
          const feedGone = on ? s.feedGone.filter((id) => !ids.has(id)) : s.feedGone;
          const feeds = withDefaultFeeds(s.feeds, feedGone).map((f) => (ids.has(f.id) ? { ...f, enabled: on } : f));
          return { feeds, feedGone };
        }),
      enableStarterFeeds: () =>
        set((s) => {
          const ids = new Set(starterFeedIds(normalizeMarkets(s.profile.markets, s.profile.region)[0]));
          const feedGone = s.feedGone.filter((id) => !ids.has(id));
          const feeds = withDefaultFeeds(s.feeds, feedGone).map((f) => (ids.has(f.id) ? { ...f, enabled: true } : f));
          return { feeds, feedGone };
        }),
      addFeed: (f) =>
        set((s) => {
          if (s.feeds.some((x) => x.url === f.url || x.id === f.id)) return s;
          return { feeds: [...s.feeds, f], feedGone: s.feedGone.filter((id) => id !== f.id) };
        }),
      removeFeed: (id) =>
        set((s) => ({
          feeds: s.feeds.filter((f) => f.id !== id),
          feedGone: s.feedGone.includes(id) ? s.feedGone : [...s.feedGone, id],
        })),
      setRailCollapsed: (railCollapsed) => set({ railCollapsed }),
      setBoardQuery: (boardQuery) => set({ boardQuery }),
      setBoardFocus: (boardFocus) => set({ boardFocus }),
      setCalMode: (calMode) => set({ calMode }),
      setCalCursor: (calCursor) => set({ calCursor }),
      rememberDigest: (day) => set((s) => ({ digests: pushDigest(s.digests, day) })),
      reset: () => {
        const next = demoDesk();
        applyTheme(next.theme);
        set(next);
      },
      wipeProfile: () => {
        const next = blankDesk();
        applyTheme(next.theme);
        set(next);
      },
    }),
    {
      name: "atrium.v1",
      version: 35,
      storage: createJSONStorage(() => realmStorageWired({
        getItem: (key) => readBigItem(key),
        setItem: (key, value) => {
          writeBigItem(key, value, { mirrorIdb: !isTauri() });
        },
        removeItem: (key) => {
          removeBigItem(key);
        },
      })),
      migrate: (persisted, version) => {
        let p = (persisted ?? {}) as Partial<Data>;
        if (version < 2) {
          const watch = [...(p.watch ?? [])];
          if (!watch.some((w) => w.id === "usdphp")) {
            const fx = WATCH_CATALOG.find((w) => w.id === "usdphp");
            if (fx) watch.push(fx);
          }
          p = {
            ...p,
            notes: (p.notes ?? []).map((n) => ({ ...n, pinned: false })),
            windows: [],
            watch,
          };
        }
        if (version < 3) {
          p = {
            ...p,
            feeds: withDefaultFeeds(p.feeds ?? []),
            windows: (p.windows ?? []).filter((w) => w.kind !== "agenda"),
          };
        }
        if (version < 4) {
          const watch = [...(p.watch ?? [])];
          for (const id of ["bdo", "sm", "jfc"] as const) {
            if (!watch.some((w) => w.id === id)) {
              const item = WATCH_CATALOG.find((w) => w.id === id);
              if (item) watch.push(item);
            }
          }
          p = { ...p, watch };
        }
        if (version < 5) {
          p = {
            ...p,
            feeds: withDefaultFeeds(p.feeds ?? []),
            quoteCcy: p.quoteCcy ?? "PHP",
          };
        }
        if (version < 6) {
          p = {
            ...p,
            events: (p.events ?? []).map((e) => ({
              ...e,
              allDay: e.allDay ?? (isAllDayEvent(e) || undefined),
            })),
          };
        }
        if (version < 14) {
          const demo = demoBooks(p.profile?.name ?? "");
          const accounts = (p.accounts ?? demo.accounts)
            .map((a, i) => normalizeAccount(a, i))
            .filter((a): a is Account => Boolean(a));
          const txs = (p.txs ?? demo.txs)
            .map((t, i) => normalizeTx(t, i))
            .filter((t): t is Tx => Boolean(t));
          const budgets = (p.budgets ?? demo.budgets)
            .map((b, i) => normalizeBudget(b, i))
            .filter((b): b is Budget => Boolean(b));
          p = {
            ...p,
            books: normalizeBooks(p.books ?? demo.books),
            accounts: accounts.length ? accounts : demo.accounts,
            txs,
            budgets: budgets.length ? budgets : demo.budgets,
            marketPrefs: {
              ...DEFAULT_MARKET_PREFS,
              ...(p.marketPrefs ?? {}),
            },
          };
        }
        if (version < 16) {
          const prev = p.profile;
          const line = typeof prev?.tagline === "string" ? prev.tagline.trim() : "";
          p = {
            ...p,
            profile: {
              name: prev?.name ?? "",
              city: prev?.city ?? "",
              lat: asCoord(prev?.lat),
              lon: asCoord(prev?.lon),
              tagline: (line || DEFAULT_TAGLINE).slice(0, 48),
              region: DEFAULT_REGION,
            },
          };
        }
        if (version < 17) {
          const prev = p.profile;
          const demoSeed = prev?.name === "Eric" && prev?.city === "Las Piñas";
          const rawLine = typeof prev?.tagline === "string" ? prev.tagline.trim() : "";
          const tagline =
            !rawLine || rawLine === "Local-first · Asia/Manila" ? DEFAULT_TAGLINE : rawLine.slice(0, 48);
          p = {
            ...p,
            feeds: withDefaultFeeds(p.feeds ?? []),
            profile: demoSeed
              ? { name: "", city: "", lat: null, lon: null, tagline, region: DEFAULT_REGION }
              : {
                  name: prev?.name ?? "",
                  city: prev?.city ?? "",
                  lat: asCoord(prev?.lat),
                  lon: asCoord(prev?.lon),
                  tagline,
                  region: DEFAULT_REGION,
                },
            books:
              p.books?.name === "Eric — personal books"
                ? { ...p.books, name: booksTitle() }
                : p.books,
          };
        }
        if (version < 18) {
          p = {
            ...p,
            feeds: withDefaultFeeds(p.feeds ?? []),
            profile: asProfile(p.profile),
            books: asBooksName(p.books, p.profile?.name ?? "") ?? p.books,
          };
        }
        if (version < 19) {
          p = {
            ...p,
            feeds: withDefaultFeeds(p.feeds ?? []).map((f) => ({ ...f, enabled: false })),
          };
        }
        if (version < 20) {
          p = {
            ...p,
            notesLayout: p.notesLayout === "list" ? "list" : "board",
            accounts: (p.accounts ?? []).map((a) => (a ? withoutCvc(a) : a)),
            books: p.books ? normalizeBooks(p.books) : p.books,
          };
        }
        if (version < 21) {
          p = { ...p, watch: withFactoryGlobals(p.watch ?? []) };
        }
        if (version < 22) {
          p = {
            ...p,
            modules: {
              calendar: true,
              weather: true,
              clock: true,
              notes: true,
              finance: true,
              news: true,
              quotes: true,
              system: true,
              ...(p.modules ?? {}),
            },
          };
        }
        if (version < 23) {
          p = {
            ...p,
            dashOrder: normalizeDash(p.dashOrder),
            marketPrefs: {
              ...DEFAULT_MARKET_PREFS,
              ...(p.marketPrefs ?? {}),
              stockTape: normalizeStockTape((p.marketPrefs as { stockTape?: string } | undefined)?.stockTape),
            },
          };
        }
        if (version < 24) {
          const prev = p.profile;
          p = {
            ...p,
            dashLocked: p.dashLocked !== false,
            dashSpan: normalizeDashSpan(p.dashSpan),
            dashRow: normalizeDashRow((p as { dashRow?: unknown }).dashRow),
            calPeek: p.calPeek === "month" || p.calPeek === "week" || p.calPeek === "auto" ? p.calPeek : "auto",
            newsQuery: typeof p.newsQuery === "string" ? p.newsQuery : "",
            newsTag: keepNewsChip(typeof p.newsTag === "string" ? p.newsTag : "All"),
            profile: prev
              ? { ...prev, tagline: staleTagline(prev.tagline) }
              : prev,
          };
        }
        if (version < 25) {
          const peek = p.calPeek;
          p = {
            ...p,
            calPeek: peek === "month" || peek === "week" || peek === "auto" ? peek : "auto",
          };
        }
        if (version < 26) {
          p = {
            ...p,
            boardQuery: typeof p.boardQuery === "string" ? p.boardQuery : "",
            boardFocus: typeof p.boardFocus === "string" ? p.boardFocus : null,
            calMode: p.calMode === "week" || p.calMode === "day" || p.calMode === "agenda" || p.calMode === "month" ? p.calMode : "month",
            calCursor: typeof p.calCursor === "string" ? p.calCursor : "",
          };
        }
        if (version < 27) {
          p = { ...p, feeds: seedStarterFeeds(p.feeds ?? []) };
        }
        if (version < 28) {
          const boxes = normalizeWinBox(p.winBox);
          for (const w of p.windows ?? []) {
            if (!boxes[w.kind] && Number.isFinite(w.x) && Number.isFinite(w.y)) {
              boxes[w.kind] = { x: w.x, y: w.y, w: w.w ?? 300, h: w.h ?? 240 };
            }
          }
          p = { ...p, winBox: boxes };
        }
        if (version < 29) {
          p = { ...p, winBoxSm: normalizeWinBox(p.winBoxSm) };
        }
        if (version < 30) {
          const mods = { ...(p.modules ?? {}) } as Data["modules"];
          mods.weather = mods.weather !== false;
          p = { ...p, modules: mods };
        }
        if (version < 31) {
          p = { ...p, digests: Array.isArray((p as { digests?: unknown }).digests) ? ((p as { digests: DigestDay[] }).digests ?? []).slice(0, 10) : [] };
        }
        if (version < 32) {
          const raw = p as { gcalCals?: unknown; gcalOff?: unknown };
          p = {
            ...p,
            gcalCals: Array.isArray(raw.gcalCals) ? raw.gcalCals : [],
            gcalOff: Array.isArray(raw.gcalOff) ? raw.gcalOff : [],
          };
        }
        if (version < 33) {
          p = { ...p, eventCats: normalizeEventCats((p as { eventCats?: unknown }).eventCats) };
        }
        
        if (version < 34) {
          p = {
            ...p,
            modules: {
              calendar: true,
              weather: true,
              clock: true,
              notes: true,
              finance: true,
              news: true,
              quotes: true,
              system: true,
              ...(p.modules ?? {}),
            },
          };
        }
        if (version < 35) {
          // Card 190 (Form 185 B4): file existing saved items under a followed topic (else "Other").
          const fp = (p as { feedPrefs?: unknown }).feedPrefs;
          const keep = typeof localStorage !== "undefined" ? readHubTopicKeep(localStorage.getItem(HUB_TOPIC_KEEP_KEY)) : undefined;
          if (fp) p = { ...p, feedPrefs: backfillHubTopics(normalizeFeedPrefs(fp), undefined, keep) };
        }
        return p as Data;
      },
      partialize: (s) => ({
        profile: s.profile,
        theme: s.theme,
        view: s.view,
        modules: s.modules,
        events: s.events,
        eventCats: s.eventCats,
        notes: s.notes,
        notesLayout: s.notesLayout,
        windows: s.windows,
        winBox: s.winBox,
        winBoxSm: s.winBoxSm,
        books: s.books,
        accounts: s.accounts.map(withoutCvc),
        budgets: s.budgets,
        txs: s.txs,
        watch: s.watch,
        feeds: s.feeds,
        feedGone: s.feedGone,
        quoteCcy: s.quoteCcy,
        marketPrefs: s.marketPrefs,
        dashOrder: s.dashOrder,
        dashHidden: s.dashHidden,
        dashLocked: s.dashLocked,
        dashSpan: s.dashSpan,
        dashRow: s.dashRow,
        dashLayoutVer: s.dashLayoutVer,
        dashPrefs: s.dashPrefs,
        calPeek: s.calPeek,
        calViews: s.calViews,
        newsQuery: s.newsQuery,
        newsTag: s.newsTag,
        feedPrefs: s.feedPrefs,
        clockPrefs: s.clockPrefs,
        railCollapsed: s.railCollapsed,
        boardQuery: s.boardQuery,
        boardFocus: s.boardFocus,
        calMode: s.calMode,
        calCursor: s.calCursor,
        gcalCals: s.gcalCals,
        gcalOff: s.gcalOff,
        digests: s.digests,
      }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<Data>;
        // Card 206 (Card 205 R3): only main's first load may consume the crash mark; a float's or a
        // later storage-event rehydrate keeps it for the next launch.
        const pv = (persisted as { view?: unknown } | null)?.view;
        const view = realmRole() === "main" && !launchViewDone ? safeLaunchView(toViewId(pv, current.view), "dashboard", "options") : toViewId(pv, current.view);
        launchViewDone = true;
        const demo = demoBooks(p.profile?.name ?? current.profile.name);
        const accounts = (p.accounts ?? current.accounts)
          .map((a, i) => normalizeAccount(a, i))
          .filter((a): a is Account => Boolean(a));
        const prefs = p.marketPrefs ?? current.marketPrefs;
        const sparkRaw = (prefs as { sparkRange?: string } | undefined)?.sparkRange ?? "";
        const profile = asProfile(p.profile, current.profile);
        const booksRaw = asBooksName(p.books ?? current.books, profile.name);
        const dashLayout = migrateDashLayout(
          p.dashOrder ?? current.dashOrder,
          p.dashSpan ?? current.dashSpan,
          (p as { dashRow?: unknown }).dashRow ?? (current as Data).dashRow,
          (p as { dashLayoutVer?: unknown }).dashLayoutVer,
        );
        return {
          ...current,
          ...(landingFeedPane((persisted as { view?: unknown } | null)?.view) ? { feedPane: "topics" as const } : {}),
          ...p,
          view,
          boardQuery: typeof p.boardQuery === "string" ? p.boardQuery : current.boardQuery,
          boardFocus: typeof p.boardFocus === "string" || p.boardFocus === null ? p.boardFocus : current.boardFocus,
          calMode: p.calMode === "week" || p.calMode === "day" || p.calMode === "agenda" || p.calMode === "month" ? p.calMode : (current as Data).calMode ?? "month",
          calCursor: typeof p.calCursor === "string" ? p.calCursor : (current as Data).calCursor ?? "",
          gcalCals: Array.isArray(p.gcalCals) ? p.gcalCals : (current as Data).gcalCals ?? [],
          gcalOff: Array.isArray(p.gcalOff) ? p.gcalOff : (current as Data).gcalOff ?? [],
          digests: Array.isArray(p.digests) ? p.digests.slice(0, 10) : (current as Data).digests ?? [],
          eventCats: normalizeEventCats(p.eventCats ?? (current as Data).eventCats),
          events: normalizeEvents(p.events, current.events),
          profile,
          windows: (p.windows ?? current.windows)
            .filter((w) => w.kind !== "agenda")
            .map((w) => ({
              ...w,
              w: w.w ?? 300,
              h: w.h ?? 240,
            })),
          winBox: normalizeWinBox(p.winBox ?? current.winBox),
          winBoxSm: normalizeWinBox(p.winBoxSm ?? current.winBoxSm),
          notes: (p.notes ?? current.notes).map((n) => ({
            ...n,
            w: n.w ?? 208,
            h: n.h ?? 176,
            pinned: n.pinned ?? false,
          })),
          notesLayout: p.notesLayout === "list" ? "list" : "board",
          books: normalizeBooks(booksRaw ?? current.books ?? demo.books),
          accounts: (p.accounts !== undefined ? accounts : current.accounts).map(withoutCvc),
          budgets: p.budgets ?? current.budgets,
          txs: p.txs ?? current.txs,
          watch: p.watch ?? current.watch,
          feeds: withDefaultFeeds(p.feeds ?? current.feeds, Array.isArray((p as { feedGone?: unknown }).feedGone) ? ((p as { feedGone: string[] }).feedGone) : current.feedGone),
          feedGone: Array.isArray((p as { feedGone?: unknown }).feedGone) ? ((p as { feedGone: string[] }).feedGone) : current.feedGone,
          quoteCcy: QUOTE_CCY.includes((p.quoteCcy as QuoteCcy) ?? "PHP")
            ? ((p.quoteCcy as QuoteCcy) ?? "PHP")
            : current.quoteCcy,
          railCollapsed: Boolean(p.railCollapsed ?? current.railCollapsed),
          dashOrder: dashLayout.order,
          dashHidden: normalizeDashHidden((p as { dashHidden?: unknown }).dashHidden ?? (current as Data).dashHidden),
          dashLocked: (p.dashLocked ?? current.dashLocked) !== false,
          dashSpan: dashLayout.span,
          dashRow: dashLayout.row,
          dashLayoutVer: dashLayout.ver,
          dashPrefs: normalizeDashPrefs((p as { dashPrefs?: unknown }).dashPrefs ?? (current as Data).dashPrefs),
          calPeek: ((p.calPeek ?? current.calPeek) === "month" || (p.calPeek ?? current.calPeek) === "week" || (p.calPeek ?? current.calPeek) === "auto") ? (p.calPeek ?? current.calPeek) as "auto" | "month" | "week" : "auto",
          calViews: normalizeCalViews((p as { calViews?: unknown }).calViews ?? (current as Data).calViews),
          newsQuery: typeof p.newsQuery === "string" ? p.newsQuery : current.newsQuery,
          newsTag: keepNewsChip(typeof p.newsTag === "string" ? p.newsTag : current.newsTag),
          feedPrefs: normalizeFeedPrefs((p as { feedPrefs?: unknown }).feedPrefs ?? (current as Data).feedPrefs),
          clockPrefs: normalizeClockPrefs((p as { clockPrefs?: unknown }).clockPrefs ?? (current as Data).clockPrefs),
          modules: {
            calendar: true,
            weather: (p.modules as { weather?: boolean } | undefined)?.weather !== false,
            clock: (p.modules as { clock?: boolean } | undefined)?.clock !== false,
            notes: (p.modules?.notes ?? current.modules.notes) !== false,
            finance: (p.modules?.finance ?? current.modules.finance) !== false,
            news: (p.modules?.news ?? current.modules.news) !== false,
            quotes: (p.modules?.quotes ?? current.modules.quotes) !== false,
            system: (p.modules as { system?: boolean } | undefined)?.system !== false,
          },
          marketPrefs: {
            ...DEFAULT_MARKET_PREFS,
            ...current.marketPrefs,
            ...prefs,
            tab: normalizeTab(prefs?.tab),
            sort: (() => {
              const t = normalizeTab(prefs?.tab);
              const s = normalizeSort(prefs?.sort);
              const marketsOn = normalizeMarkets(profile.markets, profile.region);
              const pseHome = marketsOn.includes("PH");
              if (!pseHome && s === "wt") return "chg";
              if (s === "chg" && pseHome && (t === "all" || t === "blue" || t === "reit" || t === "div")) return "wt";
              return s;
            })(),
            sortDir: prefs?.sortDir === 1 ? 1 : -1,
            sparkRange: SPARK_RANGE_IDS.includes(sparkRaw as (typeof SPARK_RANGE_IDS)[number])
              ? (sparkRaw as MarketPrefs["sparkRange"])
              : "3m",
            showMarkets: prefs?.showMarkets !== false,
            showBooks: prefs?.showBooks === true,
            cmdtyPhp: prefs?.cmdtyPhp === true,
            stockTape: normalizeStockTape((prefs as { stockTape?: string } | undefined)?.stockTape),
            screen: normalizeScreen((prefs as { screen?: string } | undefined)?.screen),
            screenPe: normalizeScreenPe((prefs as { screenPe?: string } | undefined)?.screenPe),
            screenCap: normalizeScreenCap((prefs as { screenCap?: string } | undefined)?.screenCap),
            screenVol: normalizeScreenVol((prefs as { screenVol?: string } | undefined)?.screenVol),
            screenYld: normalizeScreenYld((prefs as { screenYld?: string } | undefined)?.screenYld),
            ...(() => {
              const pair = resolveIndexPair(
                normalizeMarkets(profile.markets, profile.region),
                (prefs as { baseIndex?: string } | undefined)?.baseIndex,
                (prefs as { compareIndex?: string } | undefined)?.compareIndex,
              );
              return { baseIndex: pair.base, compareIndex: pair.peer };
            })(),
          },
        };
      },
      onRehydrateStorage: () => (state) => {
        if (state?.theme) applyTheme(state.theme);
        applyDeskProfile(state?.profile ?? { region: DEFAULT_REGION });
      },
    },
  ),
);

// Card 195 G5 (Card 206 R5: main realm only, floats never write it): keep a side copy of saved-item topics outside the versioned blob, so an older build
// that drops them (data-version downgrade) can't lose them; the v<35 backfill prefers this copy.
if (typeof window !== "undefined" && typeof localStorage !== "undefined" && realmRole() === "main") {
  let last = "";
  const write = (s: State) => {
    const next = JSON.stringify(hubTopicSnapshot(s.feedPrefs));
    if (next === last) return;
    last = next;
    try {
      localStorage.setItem(HUB_TOPIC_KEEP_KEY, next);
    } catch {
      /* quota / private mode: labels just fall back to re-matching */
    }
  };
  useAtrium.subscribe(write);
  write(useAtrium.getState());
}

function nextZ(s: { notes: StickyNote[]; windows: FloatWin[] }) {
  return Math.max(1, ...s.notes.map((n) => n.z), ...s.windows.map((w) => w.z)) + 1;
}
