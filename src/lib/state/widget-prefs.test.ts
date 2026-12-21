import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeDashPrefs, WIDGET_DEFAULTS, widgetOpts } from "./widget-prefs.ts";
import { busyBlocks, countdownLabel, freeBusyText, longestFree, minutesUntil, nextHalfHour, upNext } from "../calendar/day-summary.ts";

test("widget options: helper text is off by default; stored picks win; junk is dropped", () => {
  assert.equal(WIDGET_DEFAULTS.clock.helper, false);
  assert.equal(WIDGET_DEFAULTS.calendar.helper, false);
  assert.equal(WIDGET_DEFAULTS.clock.shared, false);
  assert.equal(widgetOpts(undefined, "calendar").upNext, true);
  assert.equal(widgetOpts({ widgets: { clock: { helper: true } } }, "clock").helper, true);
  assert.deepEqual(normalizeDashPrefs({ widgets: { clock: { helper: "yes", seconds: false }, calendar: { mode: "week" }, finance: { mode: "both", watchNews: true }, bogus: { a: true } } }), {
    widgets: { clock: { seconds: false }, calendar: { mode: "week" }, finance: { mode: "both", watchNews: true } },
  });
  assert.deepEqual(normalizeDashPrefs({ widgets: { calendar: { mode: "year" }, finance: { mode: "bad" } } }), { widgets: {} });
  assert.equal(widgetOpts(undefined, "calendar").mode, "auto");
  assert.equal(widgetOpts(undefined, "calendar").showSchedule, true);
  assert.equal(widgetOpts(undefined, "clock").clockOnly, false);
  assert.equal(widgetOpts(undefined, "clock").align, "auto");
  assert.deepEqual(
    normalizeDashPrefs({ widgets: { clock: { align: "center", clockOnly: true }, calendar: { showSchedule: false }, news: { align: "nope" } } }),
    { widgets: { clock: { align: "center", clockOnly: true }, calendar: { showSchedule: false } } },
  );
  assert.equal(widgetOpts(undefined, "finance").mode, "overview");
  assert.equal(widgetOpts({ widgets: { finance: { watchNews: true } } }, "finance").mode, "both");
  assert.equal(widgetOpts(undefined, "finance").watchNews, false);
  assert.equal(widgetOpts(undefined, "weather").hourly, true);
  assert.equal(widgetOpts(undefined, "weather").tempUnit, "c");
  assert.deepEqual(normalizeDashPrefs({ widgets: { weather: { tempUnit: "f" } } }), { widgets: { weather: { tempUnit: "f" } } });
  assert.equal(widgetOpts(undefined, "notes").snippets, true);
  assert.equal(widgetOpts(undefined, "quote").attribution, true);
  assert.equal(widgetOpts(undefined, "news").categories, true);
  assert.equal(widgetOpts(undefined, "news").mode, "latest");
  assert.equal(widgetOpts(undefined, "news").showActions, true);
  assert.deepEqual(
    normalizeDashPrefs({ widgets: { news: { mode: "topics", showActions: false } } }),
    { widgets: { news: { mode: "topics", showActions: false } } },
  );
  assert.deepEqual(
    normalizeDashPrefs({ widgets: { news: { mode: "bogus" } } }),
    { widgets: {} },
  );
  assert.deepEqual(
    normalizeDashPrefs({ widgets: { weather: { hourly: false, forecast: "no" }, quote: { attribution: false } } }),
    { widgets: { weather: { hourly: false }, quote: { attribution: false } } },
  );
  assert.deepEqual(normalizeDashPrefs(null), { widgets: {} });
});

const at = (hhmm: string) => new Date(`2026-10-13T${hhmm}:00+08:00`).toISOString();
const e = (id: string, a: string, b: string, allDay = false) => ({ id, title: id, start: at(a), end: at(b), allDay });

test("Calendar A: up next, countdown, free/busy text", () => {
  const evs = [e("standup", "09:00", "09:30"), e("review", "14:00", "15:30"), e("1on1", "17:00", "17:30"), e("trip", "00:00", "23:59", true)];
  const now = new Date(at("13:35"));
  assert.equal(upNext(evs, "2026-10-13", now)?.id, "review");
  assert.equal(minutesUntil(at("14:00"), now), 25);
  assert.equal(countdownLabel(25), "25 min");
  assert.equal(countdownLabel(65), "1 h 5 min");
  assert.equal(upNext(evs, "2026-10-13", new Date(at("17:10"))), null);
  const { merged } = busyBlocks(evs, "2026-10-13");
  assert.deepEqual(merged, [{ from: 9, to: 9.5 }, { from: 14, to: 15.5 }, { from: 17, to: 17.5 }]);
  assert.deepEqual(longestFree(merged, 15.5), { from: 17.5, to: 20 });
  assert.equal(freeBusyText(3, longestFree(merged, 13 + 35 / 60)), "3 events · free 17:30–20:00");
  assert.equal(freeBusyText(0, null), "Free");
  assert.equal(nextHalfHour(new Date(at("13:35"))).toISOString(), at("14:00"));
  assert.equal(nextHalfHour(new Date(at("13:05"))).toISOString(), at("13:30"));
});

test("Card 170 (b): events outside 08–20 are counted, clipped blocks flagged", async () => {
  const { busyBlocks, outsideBand } = await import("../calendar/day-summary.ts");
  const at = (h: number, m = 0) => new Date(Date.UTC(2026, 9, 13, h - 8, m)).toISOString(); // Manila hours
  const evs = [
    { id: "gym", title: "Gym", start: at(6, 30), end: at(7, 30) },
    { id: "early", title: "Early", start: at(7), end: at(9) },
    { id: "call", title: "Call home", start: at(21), end: at(21, 30) },
    { id: "mid", title: "Mid", start: at(12), end: at(13) },
  ];
  const o = outsideBand(evs, "2026-10-13");
  assert.deepEqual(o.before.map((e) => e.id), ["gym"]);
  assert.deepEqual(o.after.map((e) => e.id), ["call"]);
  const b = busyBlocks(evs, "2026-10-13").blocks.find((x) => x.id === "early")!;
  assert.equal(b.from, 8);
  assert.equal(b.clipFrom, true);
  assert.equal(b.clipTo, false);
});
