import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DASH_CARDS,
  DASH_ROWS_N,
  cycleDashSpan,
  dashRowClass,
  dashSpanClass,
  moveDash,
  normalizeDash,
  normalizeDashRow,
  normalizeDashSpan,
  shiftDash,
  toggleDashRow,
} from "./dash.ts";

test("normalizeDash fills missing cards and drops junk (including removed agenda)", () => {
  assert.deepEqual(normalizeDash(["news", "bogus", "agenda", "weather"]), [
    "news",
    "weather",
    "calendar",
    "clock",
    "notes",
    "finance",
    "quote",
    "system",
  ]);
  assert.deepEqual(normalizeDash(undefined), [...DASH_CARDS]);
});

test("moveDash reorders by dropping on a target", () => {
  const next = moveDash(["weather", "clock", "quote"], "quote", "weather");
  assert.deepEqual(next, ["quote", "weather", "clock"]);
});

test("shiftDash steps one slot", () => {
  const order = ["weather", "clock", "quote"] as const;
  assert.deepEqual(shiftDash([...order], "weather", 1), ["clock", "weather", "quote"]);
  assert.deepEqual(shiftDash([...order], "weather", -1), [...order]);
});

test("cycleDashSpan walks the clean Bento scale (4, 6, 8, 12)", () => {
  assert.equal(cycleDashSpan(4), 6);
  assert.equal(cycleDashSpan(6), 8);
  assert.equal(cycleDashSpan(8), 12);
  assert.equal(cycleDashSpan(12), 4);
  assert.equal(cycleDashSpan(undefined), 4);
});

test("normalizeDashSpan keeps known spans and drops junk", () => {
  assert.deepEqual(normalizeDashSpan({ weather: 8, bogus: 4, news: 99, finance: "nope" }), { weather: 8 });
  assert.deepEqual(normalizeDashSpan(undefined), {});
});

test("dashSpanClass uses override then default", () => {
  assert.equal(dashSpanClass("quote"), "lg:col-span-4");
  assert.equal(dashSpanClass("quote", 8), "lg:col-span-8");
  assert.equal(dashSpanClass("quote", 99), "lg:col-span-4");
});

test("Bento row tiers: dashRowClass, toggleDashRow, and normalizeDashRow", () => {
  assert.equal(DASH_ROWS_N.weather, 2);
  assert.equal(DASH_ROWS_N.calendar, 1);
  assert.equal(DASH_ROWS_N.finance, 2);
  assert.equal(dashRowClass("weather"), "lg:row-span-2");
  assert.equal(dashRowClass("weather", 1), "lg:row-span-1");
  assert.equal(toggleDashRow(1), 2);
  assert.equal(toggleDashRow(2), 1);
  assert.deepEqual(normalizeDashRow({ weather: 1, clock: 2, bogus: 2, quote: 3 }), { weather: 1, clock: 2 });
});

test("Feed rename: dash + float labels say Feed, Quotes plural", async () => {
  const { DASH_LABEL } = await import("./dash.ts");
  const { WIDGET_LABEL } = await import("../core/types.ts");
  assert.equal(DASH_LABEL.news, "Feed");
  assert.equal(WIDGET_LABEL.news, "Feed");
  assert.equal(WIDGET_LABEL.quote, "Quotes");
});

test("registry: 8-widget Bento defaults preserve existing block proportions", async () => {
  const { DASH_LABEL, DASH_SPAN_N } = await import("./dash.ts");
  const { WIDGET_LABEL } = await import("../core/types.ts");
  const saved = ["weather", "quote", "finance", "notes", "news"];
  assert.deepEqual(normalizeDash(saved).slice(0, 5), saved);
  assert.deepEqual(normalizeDash(saved).slice(5), ["calendar", "clock", "system"]);
  assert.equal(DASH_LABEL.clock, WIDGET_LABEL.clock);
  assert.equal(DASH_LABEL.calendar, WIDGET_LABEL.calendar);
  assert.equal(DASH_LABEL.weather, WIDGET_LABEL.weather);
  assert.equal(DASH_LABEL.system, WIDGET_LABEL.system);
  assert.equal(DASH_SPAN_N.weather, 4);
  assert.equal(DASH_SPAN_N.finance, 8);
  assert.equal(DASH_SPAN_N.calendar + DASH_SPAN_N.clock, 12);
  assert.equal(DASH_SPAN_N.finance + DASH_SPAN_N.news, 12);
  assert.equal(DASH_SPAN_N.system, 12);
});

test("registry: removed cards drop out of saved orders", () => {
  assert.ok(!normalizeDash(["gone", "agenda", "clock"]).includes("gone" as never));
  assert.ok(!normalizeDash(["gone", "agenda", "clock"]).includes("agenda" as never));
});

test("dashVisible follows module toggles", async () => {
  const { dashVisible } = await import("./dash.ts");
  const all = normalizeDash(undefined);
  assert.deepEqual(dashVisible(all, { finance: false, notes: false, news: false, quotes: false, weather: false, clock: false, system: false }), [
    "calendar",
  ]);
  assert.ok(dashVisible(all, { finance: false, notes: false, news: false, quotes: false, weather: false }).includes("clock"));
  assert.deepEqual(dashVisible(all, { finance: true, notes: true, news: true }), all);
});

test("normalizeDashHidden keeps unique valid card ids and dashVisible respects hidden cards", async () => {
  const { dashVisible, normalizeDashHidden } = await import("./dash.ts");
  assert.deepEqual(normalizeDashHidden(["system", "bogus", "system", "quote"]), ["system", "quote"]);
  assert.deepEqual(normalizeDashHidden(null), []);
  const all = normalizeDash(undefined);
  const shown = dashVisible(all, { finance: true, notes: true, news: true }, ["system", "quote"]);
  assert.ok(!shown.includes("system"));
  assert.ok(!shown.includes("quote"));
  assert.ok(shown.includes("calendar"));
});
