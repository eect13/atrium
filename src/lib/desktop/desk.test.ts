import assert from "node:assert/strict";
import { test } from "node:test";
import { arrangeNoteBox, boxOffscreen, cascadeBox, keyBox, normalizeWinBox, noteBoardExtent, packNoteSeat, placePopover, resizeFrom, restoreBox, snapDesk } from "./desk.ts";

const box = { x: 100, y: 80, w: 200, h: 160 };

test("resizeFrom se grows without moving origin", () => {
  const next = resizeFrom("se", box, 40, 20, 180, 120);
  assert.deepEqual(next, { x: 100, y: 80, w: 240, h: 180 });
});

test("resizeFrom nw moves origin", () => {
  const next = resizeFrom("nw", box, -30, -20, 180, 120);
  assert.deepEqual(next, { x: 70, y: 60, w: 230, h: 180 });
});

test("resizeFrom respects min size from the west", () => {
  const next = resizeFrom("sw", box, 80, 0, 180, 120);
  assert.equal(next.w, 180);
  assert.equal(next.x, 120);
  assert.equal(next.y, 80);
});

test("resizeFrom e grows width only", () => {
  const box = { x: 100, y: 80, w: 200, h: 160 };
  const next = resizeFrom("e", box, 40, 99, 180, 120);
  assert.equal(next.x, 100);
  assert.equal(next.y, 80);
  assert.equal(next.w, 240);
  assert.equal(next.h, 160);
});

test("resizeFrom n moves top", () => {
  const box = { x: 100, y: 80, w: 200, h: 160 };
  const next = resizeFrom("n", box, 0, -20, 180, 120);
  assert.equal(next.y, 60);
  assert.equal(next.h, 180);
});

test("normalizeWinBox keeps finite boxes and drops junk", () => {
  const next = normalizeWinBox({
    weather: { x: 400, y: 120, w: 320, h: 360 },
    news: { x: "nope", y: 1, w: 2, h: 3 },
    bogus: { x: 1, y: 2, w: 3, h: 4 },
  });
  assert.deepEqual(next.weather, { x: 400, y: 120, w: 320, h: 360 });
  assert.equal(next.news, undefined);
  assert.equal(Object.keys(next).length, 1);
});

test("restoreBox reuses last box and cascades when missing", () => {
  const saved = { x: 512, y: 160, w: 340, h: 280 };
  assert.deepEqual(restoreBox(saved, { w: 300, h: 240 }), saved);
  const cascaded = restoreBox(undefined, { w: 320, h: 360 }, 0);
  assert.equal(cascaded.w, 320);
  assert.equal(cascaded.h, 360);
  assert.ok(cascaded.x >= 248);
});

test("boxOffscreen is false without a window (SSR)", () => {
  assert.equal(boxOffscreen(-4000, -4000, 320, 360), false);
});

test("snapDesk is a no-op without a window (SSR)", () => {
  assert.deepEqual(snapDesk(1084, 56, 320, 360), { x: 1084, y: 56 });
});

test("arrangeNoteBox cascades pads when there is no window", () => {
  const first = arrangeNoteBox({ w: 240, h: 220 }, 0);
  const seventh = arrangeNoteBox({ w: 240, h: 220 }, 6);
  assert.equal(first.w, 240);
  assert.equal(first.h, 220);
  assert.ok(seventh.x > first.x || seventh.y > first.y);
});

test("packNoteSeat tiles many pads without stacking on the first seat", () => {
  const seats: { x: number; y: number; w: number; h: number }[] = [];
  for (let i = 0; i < 12; i++) {
    seats.push(packNoteSeat(seats, { w: 240, h: 220 }, 760));
  }
  assert.equal(seats.length, 12);
  assert.ok(seats[0]!.x < seats[1]!.x || seats[0]!.y < seats[1]!.y);
  const last = seats[11]!;
  assert.ok(last.y > seats[0]!.y);
  const unique = new Set(seats.map((s) => `${s.x},${s.y}`));
  assert.equal(unique.size, 12);
});

test("noteBoardExtent grows with a large pad so the board keeps seating room", () => {
  const extent = noteBoardExtent([
    { x: 16, y: 16, w: 240, h: 220 },
    { x: 20, y: 40, w: 520, h: 480 },
  ]);
  assert.ok(extent.h >= 40 + 480);
  assert.ok(extent.w >= 20 + 520);
});

test("placePopover right-aligns and stays on-screen", () => {
  const box = placePopover({ left: 20, right: 56, top: 40, bottom: 76, width: 36, height: 36, x: 20, y: 40, toJSON() {} }, 160, 120);
  assert.equal(box.left, 8);
  assert.ok(box.top >= 8);
});

test("keyBox moves on arrows and resizes from the se corner on Shift+arrows", () => {
  const box = { x: 260, y: 88, w: 320, h: 360 };
  assert.deepEqual(keyBox(box, "ArrowRight", false), { x: 276, y: 88, w: 320, h: 360 });
  assert.deepEqual(keyBox(box, "ArrowUp", false), { x: 260, y: 72, w: 320, h: 360 });
  assert.deepEqual(keyBox(box, "ArrowLeft", true), { x: 260, y: 88, w: 304, h: 360 });
  assert.deepEqual(keyBox(box, "ArrowDown", true), { x: 260, y: 88, w: 320, h: 376 });
  assert.deepEqual(keyBox({ x: 0, y: 0, w: 220, h: 140 }, "ArrowLeft", true, 220, 140), { x: 0, y: 0, w: 220, h: 140 });
  assert.equal(keyBox(box, "Enter", false), null);
});

test("cascadeBox offsets colliding float origins without moving clear ones", () => {
  const start = { x: 260, y: 80, w: 320, h: 240 };
  assert.deepEqual(cascadeBox(start, []), start);
  const shifted = cascadeBox(start, [{ x: 260, y: 80 }]);
  assert.ok(shifted.x > start.x || shifted.y > start.y);
  const shiftedTwice = cascadeBox(start, [{ x: 260, y: 80 }, { x: shifted.x, y: shifted.y }]);
  assert.ok(Math.hypot(shiftedTwice.x - shifted.x, shiftedTwice.y - shifted.y) >= 20);
});
