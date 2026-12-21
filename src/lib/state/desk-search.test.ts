import assert from "node:assert/strict";
import { test } from "node:test";
import { getQuickActions, resolveCommand, suggestCommands } from "./desk-search.ts";
import { WATCH_CATALOG } from "../core/types.ts";

test("BDO opens the ticker instead of creating an event", () => {
  const cmd = resolveCommand("BDO");
  assert.equal(cmd.type, "ticker");
  if (cmd.type === "ticker") {
    assert.equal(cmd.item.label, "BDO");
    assert.equal(cmd.tab, "all");
  }
});

test("go finance and bitcoin jump the desk", () => {
  assert.equal(resolveCommand("finance").type, "view");
  const btc = resolveCommand("bitcoin");
  assert.equal(btc.type, "ticker");
  if (btc.type === "ticker") assert.equal(btc.item.label, "BTC");
  const go = resolveCommand("go jollibee");
  assert.equal(go.type, "ticker");
  if (go.type === "ticker") assert.equal(go.item.label, "JFC");
  const gold = resolveCommand("gold");
  assert.equal(gold.type, "ticker");
  if (gold.type === "ticker") {
    assert.equal(gold.item.kind, "cmdty");
    assert.equal(gold.tab, "cmdty");
  }
  const aapl = resolveCommand("AAPL");
  assert.equal(aapl.type, "ticker");
  if (aapl.type === "ticker") assert.equal(aapl.tab, "global");
});

test("Lunch Friday stays an event", () => {
  const cmd = resolveCommand("Lunch Friday 1pm");
  assert.equal(cmd.type, "event");
});

test("unknown text is not an event", () => {
  assert.equal(resolveCommand("xyzzy").type, "search");
  assert.equal(WATCH_CATALOG.some((w) => w.label === "BDO"), true);
});

test("ambiguous names search the board instead of failing", () => {
  const cmd = resolveCommand("ayala");
  assert.equal(cmd.type, "search");
  if (cmd.type === "search") assert.equal(cmd.query.toLowerCase(), "ayala");
  const finance = resolveCommand("finance ayala");
  assert.equal(finance.type, "search");
});

test("prose does not become a market search", () => {
  assert.equal(resolveCommand("hello there").type, "unknown");
});

test("suggestCommands ranks tickers and views", () => {
  const hits = suggestCommands("bdo");
  assert.ok(hits.some((h) => h.label === "BDO"));
  const views = suggestCommands("fin");
  assert.ok(views.some((h) => h.fill === "finance"));
  const wx = suggestCommands("weather");
  assert.ok(wx.some((h) => h.fill === "weather"));
  assert.equal(suggestCommands("sys")[0]?.fill, "system");
  assert.equal(resolveCommand("zip").type, "view");
});
test("feed opens the Feed view (old news / headlines keys still alias)", () => {
  for (const word of ["feed", "news", "headlines", "briefing"]) {
    const cmd = resolveCommand(word);
    assert.deepEqual(cmd, { type: "view", view: "news" }, word);
  }
  const hit = suggestCommands("feed").find((h) => h.id === "view-news");
  assert.equal(hit?.label, "Feed");
});

test("getQuickActions respects floats flag", () => {
  const desktop = getQuickActions(true);
  assert.ok(desktop.some((a) => a.id === "qa-float"));
  assert.ok(desktop.some((a) => a.id === "qa-note"));
  assert.ok(desktop.some((a) => a.id === "qa-event"));
  assert.ok(desktop.some((a) => a.id === "qa-backup"));
  assert.ok(desktop.some((a) => a.id === "qa-theme"));

  const mobile = getQuickActions(false);
  assert.ok(!mobile.some((a) => a.id === "qa-float"));
});

test("personal search finds notes, events, saved stories, and options sections", () => {
  const ctx = {
    floats: true,
    notes: [
      { id: "n1", title: "Grocery Run", text: "Milk and eggs", html: "" },
      { id: "n2", text: "Trip itinerary\nBook train", html: "" },
    ],
    events: [
      { id: "e1", title: "Dentist Appointment", start: "2026-12-25T10:00:00Z", loc: "Makati" },
    ],
    saved: [
      { id: "s1", title: "TypeScript 6 Notes", url: "https://example.com/ts", src: "DevBlog" },
    ],
  };

  const noteHit = suggestCommands("grocery", WATCH_CATALOG, ctx).find((h) => h.id === "note-n1");
  assert.equal(noteHit?.hint, "Note");
  assert.deepEqual(noteHit?.action, { kind: "open-note", id: "n1" });

  const evHit = suggestCommands("dentist", WATCH_CATALOG, ctx).find((h) => h.id.startsWith("ev-e1"));
  assert.equal(evHit?.label, "Dentist Appointment");
  assert.deepEqual(evHit?.action, { kind: "open-event", day: "2026-12-25" });

  const savedHit = suggestCommands("typescript", WATCH_CATALOG, ctx).find((h) => h.id === "saved-s1");
  assert.equal(savedHit?.hint, "Saved · DevBlog");
  assert.deepEqual(savedHit?.action, { kind: "open-saved", url: "https://example.com/ts" });

  const optHit = suggestCommands("backup", WATCH_CATALOG, ctx).find((h) => h.id === "opt-backup");
  assert.equal(optHit?.label, "Options › Backup & restore");
  assert.deepEqual(optHit?.action, { kind: "open-options", section: "opt-backup" });

  // No-floats hides Floating desk option hit
  const noFloatOpt = suggestCommands("float", WATCH_CATALOG, { ...ctx, floats: false }).find((h) => h.id === "opt-desk");
  assert.equal(noFloatOpt, undefined);
});
