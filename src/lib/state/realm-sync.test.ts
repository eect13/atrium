import assert from "node:assert/strict";
import { test } from "node:test";
import { applyRealmPatch, topLevelDiff } from "./realm-sync.ts";

test("new events and notes created in a float append to main without resurrecting closed windows", () => {
  const prev = {
    events: [{ id: "e1", title: "Standup" }],
    notes: [{ id: "n1", text: "Existing" }],
    windows: [{ id: "w1", x: 10 }],
  };
  const next = {
    events: [{ id: "e1", title: "Standup" }, { id: "e2", title: "Quick lunch" }],
    notes: [{ id: "n1", text: "Existing" }, { id: "n2", text: "New sticky" }],
    windows: [{ id: "w1", x: 10 }, { id: "w2", x: 50 }],
  };
  const patch = topLevelDiff(prev, next);
  const mainAfterClose = {
    events: [{ id: "e1", title: "Standup" }],
    notes: [{ id: "n1", text: "Existing" }],
    windows: [{ id: "w1", x: 10 }],
  };
  const merged = applyRealmPatch(mainAfterClose, patch);
  assert.deepEqual(merged.events, [{ id: "e1", title: "Standup" }, { id: "e2", title: "Quick lunch" }]);
  assert.deepEqual(merged.notes, [{ id: "n1", text: "Existing" }, { id: "n2", text: "New sticky" }]);
  // Windows are never created by float patches.
  assert.deepEqual(merged.windows, [{ id: "w1", x: 10 }]);
});

test("stale put for a deleted note or event never resurrects it", () => {
  const prev = { notes: [{ id: "n1", text: "Old" }] };
  const next = { notes: [{ id: "n1", text: "Edited" }] };
  const patch = topLevelDiff(prev, next);
  const merged = applyRealmPatch({ notes: [] }, patch);
  assert.deepEqual(merged.notes, []);
});

test("concurrent dashPrefs updates merge per widget and per look key without clobbering", () => {
  const base = { dashPrefs: { widgets: { weather: { tempUnit: "c" }, system: { pollMs: 2000 } }, look: { deskOpacity: 86, compact: false } } };
  const patchWeather = topLevelDiff(base, {
    dashPrefs: { widgets: { weather: { tempUnit: "f" }, system: { pollMs: 2000 } }, look: { deskOpacity: 86, compact: false } },
  });
  const patchSystem = topLevelDiff(base, {
    dashPrefs: { widgets: { weather: { tempUnit: "c" }, system: { pollMs: 1000 } }, look: { deskOpacity: 72, compact: false } },
  });

  const afterWeather = applyRealmPatch(base, patchWeather);
  const afterBoth = applyRealmPatch({ ...base, ...afterWeather }, patchSystem);
  assert.deepEqual(afterBoth.dashPrefs, {
    widgets: { weather: { tempUnit: "f" }, system: { pollMs: 1000 } },
    look: { deskOpacity: 72, compact: false },
  });
});
