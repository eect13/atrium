/** Card 216 §5: registry-driven ⋯ groups shared by dashboard cards and floats. */
import { mergeGroups, type MenuGroups, type MenuRow } from "../core/menu-groups";
import { dashEntry, dashLabel, FLOAT_VIEW, type DashCard, type MenuAction } from "./dash";
import { NOTE_COLORS, uid } from "../core/format";
import { useAtrium } from "./store";
import { WIDGET_LABEL, type WidgetKind } from "../core/types";
import { useFloatsAllowed } from "../core/use-platform";
import { WIDGET_OPTION_ROWS, hasWidgetOptions, widgetLook, widgetOpts, type FinanceWidgetMode, type NewsWidgetMode, type SystemWidgetMode, type WidgetAlign } from "./widget-prefs";
import { features } from "../core/features";
import { openInAtrium } from "../desktop/open-in-atrium";
import { requestQuickAdd } from "../calendar/quick-add";

export const OPEN_CAL_ACCOUNTS_EVENT = "atrium:open-cal-accounts";
let pendingCalAccounts = false;

export const OPTIONS_SECTION_EVENT = "atrium:options-section";
let pendingOptionsSection: string | null = null;

export type FeedHookKind = "curate" | "digest" | "sources";
export const FEED_HOOK_EVENT = "atrium:feed-hook";
let pendingFeedHook: FeedHookKind | null = null;

export type FinancePaneKind = "markets" | "books" | "options";
export const FINANCE_PANE_EVENT = "atrium:finance-pane";
let pendingFinancePane: FinancePaneKind | null = null;

export function requestFinancePane(pane: FinancePaneKind) {
  pendingFinancePane = pane;
  void openInAtrium("finance", (v) => useAtrium.getState().setView(v));
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent<FinancePaneKind>(FINANCE_PANE_EVENT, { detail: pane }));
}

export function takeFinancePane(): FinancePaneKind | null {
  const v = pendingFinancePane;
  pendingFinancePane = null;
  return v;
}

export function requestFeedHook(hook: FeedHookKind) {
  pendingFeedHook = hook;
  const st = useAtrium.getState();
  st.setFeedPane("latest");
  void openInAtrium("news", st.setView);
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent<FeedHookKind>(FEED_HOOK_EVENT, { detail: hook }));
}

export function takeFeedHook(): FeedHookKind | null {
  const v = pendingFeedHook;
  pendingFeedHook = null;
  return v;
}

export function requestOptionsSection(sectionId: string) {
  pendingOptionsSection = sectionId;
  void openInAtrium("options", (v) => useAtrium.getState().setView(v));
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(OPTIONS_SECTION_EVENT, { detail: sectionId }));
}

export function takeOptionsSection(): string | null {
  const v = pendingOptionsSection;
  pendingOptionsSection = null;
  return v;
}

const WIDGET_OPT_ANCHOR: Partial<Record<DashCard | WidgetKind, string>> = {
  clock: "opt-clock",
  calendar: "opt-calendar",
  agenda: "opt-calendar",
  weather: "opt-profile",
  finance: "opt-widgets",
  notes: "opt-notes",
  news: "opt-feed-widget",
  quote: "opt-widgets",
  system: "opt-system-widget",
};

export function requestOpenCalAccounts() {
  pendingCalAccounts = true;
  void openInAtrium("calendar", (v) => useAtrium.getState().setView(v));
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(OPEN_CAL_ACCOUNTS_EVENT));
}

export function takeOpenCalAccounts(): boolean {
  const v = pendingCalAccounts;
  pendingCalAccounts = false;
  return v;
}

export const SHELL_TITLE = "min-w-0 flex-1 truncate font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground";
/** Desk floats reveal chrome on hover/focus; touch (no hover) always shows it (§5.3, step 7). */
export const SHELL_REVEAL = "opacity-0 transition-opacity focus-within:opacity-100 group-hover/w:opacity-100 [@media(hover:none)]:opacity-100";

function newDeskNote() {
  const st = useAtrium.getState();
  st.addNote({
    id: uid(),
    text: "",
    color: NOTE_COLORS[0]!,
    x: 0,
    y: st.notes.reduce((m, n) => Math.min(m, n.y), 0) - 10,
    z: st.notes.reduce((m, n) => Math.max(m, n.z), 1) + 1,
    w: 280,
    h: 240,
    pinned: false,
  });
  st.setView("notes");
}

export const SHELL_ACTIONS: Record<MenuAction, () => void> = {
  "new-note": newDeskNote,
  "new-event": () => {
    requestQuickAdd(new Date().toISOString());
    useAtrium.getState().setView("calendar");
  },
  board: () => {
    const st = useAtrium.getState();
    st.setNotesLayout("board");
    st.setView("notes");
  },
  "float-all": () => useAtrium.getState().pinAllNotes(),
  "unfloat-all": () => useAtrium.getState().unpinAllNotes(),
};

/** Group 2: every widget's own view switches shared by dashboard ⋯, floats, and right-click menus. */
export function useViewRows(id: string): MenuRow[] {
  const prefs = useAtrium((s) => s.dashPrefs);
  const setOpt = useAtrium((s) => s.setWidgetOpt);
  const setLook = useAtrium((s) => s.setWidgetLook);
  const hour24 = useAtrium((s) => s.clockPrefs.hour24);
  const updateClock = useAtrium((s) => s.updateClock);
  const booksMask = useAtrium((s) => Boolean(s.books.mask));
  const setBooks = useAtrium((s) => s.setBooks);
  const showBooks = useAtrium((s) => s.marketPrefs.showBooks !== false);
  const showMarkets = useAtrium((s) => s.marketPrefs.showMarkets !== false);
  const setMarketPrefs = useAtrium((s) => s.setMarketPrefs);

  const kind = id === "agenda" ? "calendar" : id;
  if (!hasWidgetOptions(kind)) return [];
  const opts = widgetOpts(prefs, kind) as Record<string, unknown>;
  const rows = WIDGET_OPTION_ROWS[kind] as { key: string; label: string }[];
  const boolRows: MenuRow[] = rows.map((r) => ({
    label: r.label,
    checked: opts[r.key] === true,
    onSelect: () => setOpt(kind, r.key as never, (!opts[r.key]) as never),
  }));
  const curAlign = ((opts.align as WidgetAlign) || "auto") as WidgetAlign;
  const alignRows: MenuRow[] = (
    [
      ["auto", "Align: Smart"],
      ["left", "Align: Left"],
      ["center", "Align: Center"],
    ] as const
  ).map(([align, label]) => ({
    label,
    checked: curAlign === align,
    radio: true,
    onSelect: () => setOpt(kind, "align" as never, align as never),
  }));
  if (kind === "calendar") {
    const cur = (opts.mode as string) || "auto";
    const modeRows: MenuRow[] = (
      [
        ["auto", "View: Auto"],
        ["day", "View: Day"],
        ["week", "View: Week"],
        ["month", "View: Month"],
      ] as const
    ).map(([mode, label]) => ({
      label,
      checked: cur === mode,
      radio: true,
      onSelect: () => setOpt("calendar", "mode", mode),
    }));
    return [...modeRows, ...boolRows, ...alignRows];
  }
  if (kind === "clock") {
    const analog = widgetLook(prefs).clockStyle === "analog";
    return [
      {
        label: "Analog face",
        checked: analog,
        onSelect: () => setLook({ clockStyle: analog ? "digital" : "analog" }),
      },
      {
        label: "24-hour clock",
        checked: hour24,
        onSelect: () => updateClock((p) => ({ ...p, hour24: !p.hour24 })),
      },
      ...boolRows,
      ...alignRows,
    ];
  }
  if (kind === "weather") {
    const isF = opts.tempUnit === "f";
    return [
      {
        label: "Use °F",
        checked: isF,
        onSelect: () => setOpt("weather", "tempUnit", isF ? "c" : "f"),
      },
      ...boolRows,
      ...alignRows,
    ];
  }
  if (kind === "system") {
    const curMode = ((opts.mode as SystemWidgetMode) || "overview") as SystemWidgetMode;
    const modeRows: MenuRow[] = (
      [
        ["overview", "View: Overview"],
        ["gauges", "View: Rings"],
        ["compact", "View: Compact"],
      ] as const
    ).map(([mode, label]) => ({
      label,
      checked: curMode === mode,
      radio: true,
      onSelect: () => setOpt("system", "mode", mode),
    }));
    return [...modeRows, ...boolRows, ...alignRows];
  }
  if (kind === "finance") {
    const curMode = ((opts.mode as FinanceWidgetMode) || (opts.watchNews ? "both" : "overview")) as FinanceWidgetMode;
    const modeRows: MenuRow[] = (
      [
        ["overview", "View: Overview"],
        ["both", "View: Prices + News"],
        ["news", "View: News only"],
      ] as const
    ).map(([mode, label]) => ({
      label,
      checked: curMode === mode,
      radio: true,
      onSelect: () => {
        setOpt("finance", "mode", mode);
        setOpt("finance", "watchNews", mode !== "overview");
      },
    }));
    return [
      ...modeRows,
      { label: "Hide balances", checked: booksMask, onSelect: () => setBooks({ mask: !booksMask }) },
      { label: "Show books", checked: showBooks, onSelect: () => setMarketPrefs({ showBooks: !showBooks }) },
      { label: "Show markets", checked: showMarkets, onSelect: () => setMarketPrefs({ showMarkets: !showMarkets }) },
      ...alignRows,
    ];
  }
  if (kind === "news") {
    const curMode = ((opts.mode as NewsWidgetMode) || "latest") as NewsWidgetMode;
    const modeRows: MenuRow[] = (
      [
        ["latest", "View: Latest"],
        ["topics", "View: Topics"],
        ["saved", "View: Saved"],
        ["digest", "View: Digest"],
      ] as const
    ).map(([mode, label]) => ({
      label,
      checked: curMode === mode,
      radio: true,
      onSelect: () => setOpt("news", "mode", mode),
    }));
    return [...modeRows, ...boolRows, ...alignRows];
  }
  if (id === "quote") {
    return [
      ...boolRows,
      {
        label: "Next quote",
        onSelect: () => {
          if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("atrium:quote-shuffle"));
        },
      },
      ...alignRows,
    ];
  }
  return [...boolRows, ...alignRows];
}

/** Shared create/go menu groups for floating widgets (strict parity with Dashboard cards). */
export function floatWidgetActionGroups(kind: WidgetKind): MenuGroups {
  const normKind = kind === "agenda" ? "calendar" : kind;
  const label = WIDGET_LABEL[normKind];
  return {
    create:
      normKind === "calendar"
        ? [
            {
              label: "New event",
              onSelect: () => {
                requestQuickAdd(new Date().toISOString());
                void openInAtrium("calendar", (v) => useAtrium.getState().setView(v));
              },
            },
          ]
        : normKind === "news"
          ? [
              { label: "Curate…", onSelect: () => requestFeedHook("curate") },
              { label: "Digest settings…", onSelect: () => requestFeedHook("digest") },
            ]
          : [],
    go: [
      ...(normKind === "calendar" && features.googleCalendar ? [{ label: "Google Calendar…", onSelect: requestOpenCalAccounts }] : []),
      ...(normKind === "news"
        ? [
            {
              label: "Open Topics",
              onSelect: () => {
                const st = useAtrium.getState();
                st.setFeedPane("topics");
                void openInAtrium("news", st.setView);
              },
            },
            {
              label: "Open Saved",
              onSelect: () => {
                const st = useAtrium.getState();
                st.setFeedPane("saved");
                void openInAtrium("news", st.setView);
              },
            },
          ]
        : []),
      { label: "Open in Atrium", onSelect: () => void openInAtrium(FLOAT_VIEW[normKind], (v) => useAtrium.getState().setView(v)) },
      { label: `${label} options…`, onSelect: () => requestOptionsSection(WIDGET_OPT_ANCHOR[normKind] ?? "opt-widgets") },
    ],
  };
}

/** Shared create/view/go menu groups for floating widgets (strict parity with Dashboard cards). */
export function useFloatWidgetGroups(kind: WidgetKind): MenuGroups {
  const normKind = kind === "agenda" ? "calendar" : kind;
  const view = useViewRows(normKind);
  return mergeGroups({ view }, floatWidgetActionGroups(kind));
}

/** The dashboard card ⋯, built from the registry (§5 order). */
export function useCardMenu(id: DashCard, extra?: MenuGroups) {
  const e = dashEntry(id);
  const label = dashLabel(id);
  const floats = useFloatsAllowed();
  const manyOn = useAtrium((s) => s.notes.some((n) => n.pinned));
  const floatOn = useAtrium((s) => (e.float ? s.windows.some((w) => w.kind === e.float) : false));
  const openWindow = useAtrium((s) => s.openWindow);
  const setView = useAtrium((s) => s.setView);
  const view = useViewRows(id);
  const groups = mergeGroups(
    e.menu?.({ floats, manyOn, act: (a) => SHELL_ACTIONS[a] }),
    {
      create:
        id === "calendar"
          ? [{ label: "New event", onSelect: SHELL_ACTIONS["new-event"] }]
          : id === "news"
            ? [
                { label: "Curate…", onSelect: () => requestFeedHook("curate") },
                { label: "Digest settings…", onSelect: () => requestFeedHook("digest") },
              ]
            : [],
      view,
      go: [
        ...(id === "calendar" && features.googleCalendar ? [{ label: "Google Calendar…", onSelect: requestOpenCalAccounts }] : []),
        ...(id === "news"
          ? [
              {
                label: "Open Topics",
                onSelect: () => {
                  const st = useAtrium.getState();
                  st.setFeedPane("topics");
                  setView("news");
                },
              },
              {
                label: "Open Saved",
                onSelect: () => {
                  const st = useAtrium.getState();
                  st.setFeedPane("saved");
                  setView("news");
                },
              },
            ]
          : []),
        { label: `Open ${label}`, onSelect: () => setView(e.view) },
        { label: `${label} options…`, onSelect: () => requestOptionsSection(WIDGET_OPT_ANCHOR[id] ?? "opt-widgets") },
      ],
    },
    extra,
  );
  // Float row for the title bar (inline at md+, else ⋯ window group). Card 218 F3: floatMany (Notes)
  // floats one note at a time — Float all / Back to board live only in the registry Notes ⋯.
  const floatRow: MenuRow | null = floats && e.float && !e.floatMany ? { label: floatOn ? "On desk" : "Float", onSelect: () => openWindow(e.float as WidgetKind) } : null;
  const primaryRow: MenuRow | null = e.primary ? { label: e.primary === "new-note" ? "New note" : "New event", onSelect: SHELL_ACTIONS[e.primary] } : null;
  return { label, groups, floatRow, primaryRow, menuLabel: `${label} menu` };
}

