import assert from "node:assert/strict";
import { test } from "node:test";
import { extractNoteCheckItems, toggleNoteCheckItem } from "./note-checks.ts";

test("extracts and toggles html note-checks items", () => {
  const note = {
    html: '<p>Groceries</p><ul class="note-checks"><li data-done="false">Milk</li><li data-done="true">Eggs</li><li>Bread</li></ul>',
    text: "Groceries\nMilk\nEggs\nBread",
  };
  const items = extractNoteCheckItems(note);
  assert.deepEqual(items, [
    { index: 0, text: "Milk", done: false, source: "html" },
    { index: 1, text: "Eggs", done: true, source: "html" },
    { index: 2, text: "Bread", done: false, source: "html" },
  ]);

  const patch = toggleNoteCheckItem(note, 0);
  assert.ok(patch?.html?.includes('<li data-done="true">Milk</li>'));
  const patch2 = toggleNoteCheckItem({ ...note, ...patch }, 1);
  assert.ok(patch2?.html?.includes('<li data-done="false">Eggs</li>'));
  const patch3 = toggleNoteCheckItem({ ...note, ...patch2 }, 2);
  assert.ok(patch3?.html?.includes('data-done="true">Bread</li>'));
});

test("extracts and toggles structured checks array", () => {
  const note = {
    text: "Checklist",
    checks: [
      { id: "1", text: "Call bank", done: false },
      { id: "2", text: "Pay bill", done: true },
    ],
  };
  const items = extractNoteCheckItems(note);
  assert.equal(items.length, 2);
  assert.equal(items[0]?.done, false);
  assert.equal(items[1]?.done, true);

  const patch = toggleNoteCheckItem(note, 0);
  assert.equal(patch?.checks?.[0]?.done, true);
  assert.equal(patch?.checks?.[1]?.done, true);
});

test("extracts and toggles markdown checkbox lines", () => {
  const note = {
    text: "Errands\n- [ ] Buy rice\n[x] Drop parcel\n* [ ] Email Ana",
  };
  const items = extractNoteCheckItems(note);
  assert.deepEqual(items, [
    { index: 0, text: "Buy rice", done: false, source: "text" },
    { index: 1, text: "Drop parcel", done: true, source: "text" },
    { index: 2, text: "Email Ana", done: false, source: "text" },
  ]);

  const patch = toggleNoteCheckItem(note, 0);
  assert.equal(patch?.text, "Errands\n- [x] Buy rice\n[x] Drop parcel\n* [ ] Email Ana");
  const patch2 = toggleNoteCheckItem({ text: patch!.text! }, 1);
  assert.equal(patch2?.text, "Errands\n- [x] Buy rice\n[ ] Drop parcel\n* [ ] Email Ana");
});
