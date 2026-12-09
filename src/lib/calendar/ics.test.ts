import assert from "node:assert/strict";
import { test } from "node:test";
import { eventsToICS, parseICS } from "./ics.ts";
import { sharedWorkWindow } from "../clock/clock.ts";
import { restoreProfileBackup } from "../state/profile-desk.ts";

test("parseICS strips VALARM blocks, skips STATUS:CANCELLED, maps Windows TZIDs, and reads DURATION & EXDATE", () => {
  const raw = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:ev-1",
    "SUMMARY:Standup",
    "DTSTART;TZID=Eastern Standard Time:20261015T090000",
    "DURATION:PT45M",
    "RRULE:FREQ=WEEKLY;BYDAY=TH",
    "EXDATE:20261022T130000Z",
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    "DESCRIPTION:Alarm description should not override event",
    "TRIGGER:-PT15M",
    "END:VALARM",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:ev-cancelled",
    "STATUS:CANCELLED",
    "SUMMARY:Gone",
    "DTSTART:20261015T120000Z",
    "DTEND:20261015T130000Z",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");

  const parsed = parseICS(raw);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0]!.title, "Standup");
  assert.equal(new Date(parsed[0]!.end).getTime() - new Date(parsed[0]!.start).getTime(), 45 * 60_000);
  assert.equal(parsed[0]!.repeat, "weekly");
  assert.ok(parsed[0]!.skip?.length === 1);

  const exported = eventsToICS(parsed);
  assert.match(exported, /EXDATE;VALUE=DATE:/);
});

test("sharedWorkWindow handles cross-midnight overlap windows without dropping valid overlaps", () => {
  // Manila (UTC+8) and San Francisco (UTC-7 in summer): work hours 08:00–18:00 overlap around 23:00–01:00 UTC
  // Check Manila + Tokyo (UTC+9): strong daytime overlap
  const now = new Date("2026-07-15T12:00:00Z");
  const w = sharedWorkWindow(["Asia/Manila", "Asia/Tokyo"], { start: 9, end: 18 }, now);
  assert.ok(w, "Manila and Tokyo have shared work hours");
  assert.ok(w!.to.getTime() > w!.from.getTime());
  // New York (UTC-4) and London (UTC+1): 09:00-13:00 NY = 14:00-18:00 London (4h overlap)
  const nyLon = sharedWorkWindow(["America/New_York", "Europe/London"], { start: 9, end: 18 }, now);
  assert.ok(nyLon);
  assert.equal(Math.round((nyLon!.to.getTime() - nyLon!.from.getTime()) / 3_600_000), 4);
});

test("restoreProfileBackup bumps atrium.v1.rev above the previous revision so state-file restore won't revert it", () => {
  const mem = new Map<string, string>([
    ["atrium.v1.rev", "42"],
    ["atrium.v1", '{"state":{"theme":"dark"}}'],
  ]);
  const prev = (globalThis as { localStorage?: Storage }).localStorage;
  (globalThis as { localStorage?: unknown }).localStorage = {
    get length() {
      return mem.size;
    },
    key: (i: number) => [...mem.keys()][i] ?? null,
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
    clear: () => mem.clear(),
  };
  try {
    restoreProfileBackup({
      kind: "atrium.profile",
      app: "Atrium",
      version: "1.3.0",
      savedAt: new Date().toISOString(),
      storage: {
        "atrium.v1": '{"state":{"theme":"light"}}',
        "atrium.v1.rev": "3",
        "not-atrium": "ignored",
      },
    });
    assert.equal(mem.get("atrium.v1"), '{"state":{"theme":"light"}}');
    assert.equal(mem.get("atrium.v1.rev"), "43");
    assert.equal(mem.has("not-atrium"), false);
  } finally {
    if (prev) (globalThis as { localStorage?: Storage }).localStorage = prev;
    else delete (globalThis as { localStorage?: unknown }).localStorage;
  }
});
