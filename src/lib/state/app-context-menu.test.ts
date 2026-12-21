import assert from "node:assert/strict";
import { test } from "node:test";
import { buildAppContextItems, viewToWidgetKind, type AppContextInput } from "./app-context-menu.ts";

function makeCtx(overrides: Partial<AppContextInput> = {}): { ctx: AppContextInput; calls: string[] } {
  const calls: string[] = [];
  const ctx: AppContextInput = {
    view: "dashboard",
    navTarget: null,
    floatsAllowed: true,
    theme: "dark",
    railCollapsed: false,
    dashLocked: true,
    notesLayout: "board",
    hour24: false,
    marketHome: "markets",
    modules: {
      calendar: true,
      weather: true,
      clock: true,
      notes: true,
      finance: true,
      news: true,
      quotes: true,
      system: true,
    },
    openFloatKinds: [],
    hasAnyFloats: false,
    actions: {
      go: (v) => calls.push(`go:${v}`),
      toggleModule: (m) => calls.push(`mod:${m}`),
      openFloat: (k) => calls.push(`float:${k}`),
      closeFloatKind: (k) => calls.push(`unfloat:${k}`),
      focusSearch: () => calls.push("search"),
      newNote: () => calls.push("newNote"),
      newEvent: () => calls.push("newEvent"),
      openCalAccounts: () => calls.push("calAccounts"),
      toggleDashLocked: () => calls.push("toggleDashLocked"),
      resetDash: () => calls.push("resetDash"),
      toggleNotesLayout: () => calls.push("toggleNotesLayout"),
      toggleHour24: () => calls.push("toggleHour24"),
      toggleMarketHome: () => calls.push("toggleMarketHome"),
      openFeedPane: (p) => calls.push(`feed:${p}`),
      openFeedCurate: () => calls.push("curate"),
      refreshView: () => calls.push("refresh"),
      toggleRail: () => calls.push("rail"),
      toggleTheme: () => calls.push("theme"),
      homeWindows: () => calls.push("home"),
      closeAllFloats: () => calls.push("closeAll"),
      backupProfile: () => calls.push("backup"),
    },
    ...overrides,
  };
  return { ctx, calls };
}

function labels(items: ReturnType<typeof buildAppContextItems>): string[] {
  return items.filter((it) => !it.separator).map((it) => String(it.label));
}

test("viewToWidgetKind maps floatable views and omits non-widgets", () => {
  assert.equal(viewToWidgetKind("calendar"), "calendar");
  assert.equal(viewToWidgetKind("weather"), "weather");
  assert.equal(viewToWidgetKind("clock"), "clock");
  assert.equal(viewToWidgetKind("finance"), "finance");
  assert.equal(viewToWidgetKind("quotes"), "quote");
  assert.equal(viewToWidgetKind("news"), "news");
  assert.equal(viewToWidgetKind("system"), "system");
  assert.equal(viewToWidgetKind("dashboard"), null);
  assert.equal(viewToWidgetKind("notes"), null);
  assert.equal(viewToWidgetKind("options"), null);
});

test("buildAppContextItems includes view-specific actions for Dashboard, Calendar, Notes, Finance, and Feed", () => {
  const dash = labels(buildAppContextItems(makeCtx({ view: "dashboard" }).ctx));
  assert.ok(dash.includes("Arrange dashboard"));
  assert.ok(dash.includes("Reset dashboard layout"));
  assert.ok(dash.includes("Command bar…"));
  assert.ok(dash.includes("Dark mode"));
  assert.ok(dash.includes("Options"));

  const cal = labels(buildAppContextItems(makeCtx({ view: "calendar" }).ctx));
  assert.ok(cal.includes("New event"));
  assert.ok(cal.includes("Calendar accounts…"));
  assert.ok(cal.includes("Float Calendar"));

  const notes = labels(buildAppContextItems(makeCtx({ view: "notes" }).ctx));
  assert.equal(notes.filter((l) => l === "New sticky note").length, 1);
  assert.ok(notes.includes("Switch to list view"));

  const fin = labels(buildAppContextItems(makeCtx({ view: "finance", marketHome: "markets" }).ctx));
  assert.ok(fin.includes("Switch to Books"));
  assert.ok(fin.includes("Refresh markets"));

  const feed = labels(buildAppContextItems(makeCtx({ view: "news", hasAnyFloats: true }).ctx));
  assert.ok(feed.includes("Open Topics"));
  assert.ok(feed.includes("Open Saved"));
  assert.ok(feed.includes("Curate feed…"));
  assert.ok(feed.includes("Bring windows home"));
  assert.ok(feed.includes("Close all floats"));

  const sys = labels(buildAppContextItems(makeCtx({ view: "system" }).ctx));
  assert.ok(sys.includes("Refresh stats"));
  assert.ok(sys.includes("Float System"));
});

test("nav item right-click offers Open, Float/Close float, and module toggle", () => {
  const { ctx, calls } = makeCtx({ view: "dashboard", navTarget: "weather", openFloatKinds: ["weather"] });
  const items = buildAppContextItems(ctx);
  const rowLabels = labels(items);
  assert.ok(rowLabels.includes("Open Weather"));
  assert.ok(rowLabels.includes("Close Weather float"));
  assert.ok(rowLabels.includes("Turn off Weather"));

  for (const it of items) {
    if (!it.separator && it.label === "Close Weather float") it.onSelect();
    if (!it.separator && it.label === "Turn off Weather") it.onSelect();
  }
  assert.deepEqual(calls, ["mod:weather", "unfloat:weather"]);
});

test("dashboard right-click offers Show all widgets when widgets are hidden", () => {
  const hiddenDash = labels(buildAppContextItems(makeCtx({ view: "dashboard", hiddenDashCount: 2, actions: { ...makeCtx().ctx.actions, showAllDashCards: () => {} } }).ctx));
  assert.ok(hiddenDash.includes("Show all widgets"));
  const allShown = labels(buildAppContextItems(makeCtx({ view: "dashboard", hiddenDashCount: 0, actions: { ...makeCtx().ctx.actions, showAllDashCards: () => {} } }).ctx));
  assert.ok(!allShown.includes("Show all widgets"));
});
