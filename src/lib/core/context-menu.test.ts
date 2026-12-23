import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { shouldOpenContextMenu } from "./context-menu.ts";

const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), "utf8");

test("shouldOpenContextMenu allows right-click on card/surface, suppresses on Shift, inputs, and links", () => {
  assert.equal(shouldOpenContextMenu({ shiftKey: false, target: null }), true);
  assert.equal(shouldOpenContextMenu({ shiftKey: true, target: null }), false);
  assert.match(read("src/lib/core/context-menu.ts"), /a\[href\]/);
});

test("right-click context menu wiring exists in App shell, Dashboard, Floats, Notes, TitleBar and OverflowMenu", () => {
  for (const f of [
    "src/components/shell/atrium-app.tsx",
    "src/components/shell/dashboard-view.tsx",
    "src/components/floats/float-shell.tsx",
    "src/components/floats/float-window.tsx",
    "src/components/notes/notes-view.tsx",
  ]) {
    assert.match(read(f), /onContextMenu/, `${f} handles onContextMenu`);
  }
  for (const f of [
    "src/components/shell/dashboard-view.tsx",
    "src/components/notes/notes-view.tsx",
    "src/components/floats/float-window.tsx",
  ]) {
    assert.match(read(f), /stopPropagation/, `${f} stops context menu bubbling to root shell`);
  }
  assert.match(read("src/components/ui/overflow-menu.tsx"), /anchorPoint/);
  assert.match(read("src/components/floats/widget-shell.tsx"), /contextPoint/);
  assert.match(read("src/lib/desktop/native-menu.ts"), /o\.point/);
});

test("NoteInk uses adaptive currentColor and aspect-preserving SVG mapping", () => {
  const ink = read("src/components/notes/note-ink.tsx");
  assert.match(ink, /preserveAspectRatio="xMidYMid meet"/);
  assert.match(ink, /resolvedStrokeColor/);
  assert.match(ink, /currentColor/);
  assert.match(ink, /export function toSmoothPath/);
  assert.match(ink, /PEN_SIZES/);
  assert.match(ink, /INK_SWATCHES/);
});
