/**
 * Pure builder for Atrium's app-wide right-click context menu.
 * Shared across the shell (sidebar nav items, header, empty surfaces, and feature pages).
 */
import { groupItems, type MenuItem, type MenuRow } from "../core/menu-groups.ts";
import type { ModuleId, ViewId, WidgetKind } from "../core/types.ts";

export type AppContextInput = {
  view: ViewId;
  navTarget?: ViewId | null;
  floatsAllowed: boolean;
  theme: "dark" | "light";
  railCollapsed: boolean;
  dashLocked: boolean;
  notesLayout: "board" | "list";
  hour24: boolean;
  marketHome: "markets" | "books";
  hiddenDashCount?: number;
  modules: Record<ModuleId, boolean>;
  openFloatKinds: WidgetKind[];
  hasAnyFloats: boolean;
  actions: {
    go: (v: ViewId) => void;
    toggleModule: (m: ModuleId) => void;
    openFloat: (kind: WidgetKind) => void;
    closeFloatKind: (kind: WidgetKind) => void;
    focusSearch: () => void;
    newNote: () => void;
    newEvent: () => void;
    openCalAccounts: () => void;
    toggleDashLocked: () => void;
    resetDash: () => void;
    showAllDashCards?: () => void;
    toggleNotesLayout: () => void;
    toggleHour24: () => void;
    toggleMarketHome: () => void;
    openFeedPane: (pane: "latest" | "topics" | "saved") => void;
    openFeedCurate: () => void;
    refreshView: () => void;
    toggleRail: () => void;
    toggleTheme: () => void;
    homeWindows: () => void;
    closeAllFloats: () => void;
    backupProfile: () => void;
  };
};

const VIEW_LABELS: Record<ViewId, string> = {
  dashboard: "Dashboard",
  calendar: "Calendar",
  weather: "Weather",
  clock: "Clock",
  notes: "Notes",
  finance: "Finance",
  quotes: "Quotes",
  news: "Feed",
  system: "System",
  options: "Options",
};

const OPTIONAL_MODULES = new Set<ViewId>(["weather", "clock", "notes", "finance", "quotes", "news", "system"]);

export function viewToWidgetKind(v: ViewId): WidgetKind | null {
  switch (v) {
    case "calendar":
      return "calendar";
    case "weather":
      return "weather";
    case "clock":
      return "clock";
    case "finance":
      return "finance";
    case "quotes":
      return "quote";
    case "news":
      return "news";
    case "system":
      return "system";
    default:
      return null;
  }
}

export function buildAppContextItems(ctx: AppContextInput): MenuItem[] {
  const { actions, view, navTarget, floatsAllowed, openFloatKinds } = ctx;
  const create: MenuRow[] = [];
  const viewRows: MenuRow[] = [];
  const windowRows: MenuRow[] = [];
  const goRows: MenuRow[] = [];

  if (navTarget) {
    const label = VIEW_LABELS[navTarget];
    const kind = viewToWidgetKind(navTarget);
    const isOpt = OPTIONAL_MODULES.has(navTarget);
    const modEnabled = isOpt ? ctx.modules[navTarget as ModuleId] !== false : true;

    if (navTarget !== view) {
      create.push({ label: `Open ${label}`, onSelect: () => actions.go(navTarget) });
    }
    if (floatsAllowed && kind && modEnabled) {
      const isOpen = openFloatKinds.includes(kind);
      windowRows.push({
        label: isOpen ? `Close ${label} float` : `Float ${label} widget`,
        onSelect: () => (isOpen ? actions.closeFloatKind(kind) : actions.openFloat(kind)),
      });
    }
    if (isOpt) {
      viewRows.push({
        label: modEnabled ? `Turn off ${label}` : `Turn on ${label}`,
        onSelect: () => actions.toggleModule(navTarget as ModuleId),
      });
    }
  } else {
    switch (view) {
      case "dashboard":
        if ((ctx.hiddenDashCount ?? 0) > 0 && actions.showAllDashCards) {
          create.push({ label: "Show all widgets", onSelect: actions.showAllDashCards });
        }
        viewRows.push(
          { label: "Arrange dashboard", checked: !ctx.dashLocked, onSelect: actions.toggleDashLocked },
          { label: "Refresh dashboard", onSelect: actions.refreshView },
          { label: "Reset dashboard layout", onSelect: actions.resetDash },
        );
        break;
      case "calendar":
        create.push({ label: "New event", onSelect: actions.newEvent });
        viewRows.push({ label: "Calendar accounts…", onSelect: actions.openCalAccounts });
        if (floatsAllowed) {
          const isOpen = openFloatKinds.includes("calendar");
          windowRows.push({
            label: isOpen ? "Close Calendar float" : "Float Calendar",
            onSelect: () => (isOpen ? actions.closeFloatKind("calendar") : actions.openFloat("calendar")),
          });
        }
        break;
      case "weather":
        viewRows.push({ label: "Refresh weather", onSelect: actions.refreshView });
        if (floatsAllowed) {
          const isOpen = openFloatKinds.includes("weather");
          windowRows.push({
            label: isOpen ? "Close Weather float" : "Float Weather",
            onSelect: () => (isOpen ? actions.closeFloatKind("weather") : actions.openFloat("weather")),
          });
        }
        break;
      case "clock":
        viewRows.push({ label: "24-hour clock", checked: ctx.hour24, onSelect: actions.toggleHour24 });
        if (floatsAllowed) {
          const isOpen = openFloatKinds.includes("clock");
          windowRows.push({
            label: isOpen ? "Close Clock float" : "Float Clock",
            onSelect: () => (isOpen ? actions.closeFloatKind("clock") : actions.openFloat("clock")),
          });
        }
        break;
      case "notes":
        create.push({ label: "New sticky note", onSelect: actions.newNote });
        viewRows.push({
          label: ctx.notesLayout === "board" ? "Switch to list view" : "Switch to board view",
          onSelect: actions.toggleNotesLayout,
        });
        break;
      case "finance":
        viewRows.push(
          {
            label: ctx.marketHome === "markets" ? "Switch to Books" : "Switch to Markets",
            onSelect: actions.toggleMarketHome,
          },
          { label: "Refresh markets", onSelect: actions.refreshView },
        );
        if (floatsAllowed) {
          const isOpen = openFloatKinds.includes("finance");
          windowRows.push({
            label: isOpen ? "Close Finance float" : "Float Finance",
            onSelect: () => (isOpen ? actions.closeFloatKind("finance") : actions.openFloat("finance")),
          });
        }
        break;
      case "news":
        viewRows.push(
          { label: "Refresh feed", onSelect: actions.refreshView },
          { label: "Open Topics", onSelect: () => actions.openFeedPane("topics") },
          { label: "Open Saved", onSelect: () => actions.openFeedPane("saved") },
          { label: "Curate feed…", onSelect: actions.openFeedCurate },
        );
        if (floatsAllowed) {
          const isOpen = openFloatKinds.includes("news");
          windowRows.push({
            label: isOpen ? "Close Feed float" : "Float Feed",
            onSelect: () => (isOpen ? actions.closeFloatKind("news") : actions.openFloat("news")),
          });
        }
        break;
      case "quotes":
        viewRows.push({ label: "Refresh quotes", onSelect: actions.refreshView });
        if (floatsAllowed) {
          const isOpen = openFloatKinds.includes("quote");
          windowRows.push({
            label: isOpen ? "Close Quotes float" : "Float Quotes",
            onSelect: () => (isOpen ? actions.closeFloatKind("quote") : actions.openFloat("quote")),
          });
        }
        break;
      case "system":
        viewRows.push({ label: "Refresh stats", onSelect: actions.refreshView });
        if (floatsAllowed) {
          const isOpen = openFloatKinds.includes("system");
          windowRows.push({
            label: isOpen ? "Close System float" : "Float System",
            onSelect: () => (isOpen ? actions.closeFloatKind("system") : actions.openFloat("system")),
          });
        }
        break;
      case "options":
        create.push({ label: "Backup profile", onSelect: actions.backupProfile });
        goRows.push({ label: "Open Dashboard", onSelect: () => actions.go("dashboard") });
        break;
    }
  }

  // Quick actions
  create.push({ label: "Command bar…", onSelect: actions.focusSearch });
  if (!(view === "notes" && !navTarget)) {
    create.push({ label: "New sticky note", onSelect: actions.newNote });
  }

  // App / window controls
  windowRows.push(
    { label: ctx.railCollapsed ? "Expand sidebar" : "Collapse sidebar", onSelect: actions.toggleRail },
    { label: "Dark mode", checked: ctx.theme === "dark", onSelect: actions.toggleTheme },
  );
  if (floatsAllowed && ctx.hasAnyFloats) {
    windowRows.push(
      { label: "Bring windows home", onSelect: actions.homeWindows },
      { label: "Close all floats", onSelect: actions.closeAllFloats },
    );
  }
  if (view !== "options" && navTarget !== "options") {
    goRows.push({ label: "Options", onSelect: () => actions.go("options") });
  }

  return groupItems({
    create,
    view: viewRows,
    window: windowRows,
    go: goRows,
  });
}
