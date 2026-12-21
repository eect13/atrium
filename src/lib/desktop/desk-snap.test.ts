import assert from "node:assert/strict";
import { test } from "node:test";
import { snapResizeBox, snapWithGuides } from "./desk-snap.ts";

const area = { x: 224, y: 56, w: 1048, h: 728 };

test("snapWithGuides respects off mode and produces no guides", () => {
  const hit = snapWithGuides({ x: 305, y: 123, w: 300, h: 200 }, area, "off");
  assert.deepEqual(hit, { x: 305, y: 123, guides: [] });
});

test("snapWithGuides aligns subtly to sibling widget edge and emits guide lines", () => {
  const sibling = { x: 300, y: 120, w: 280, h: 220 };
  const hit = snapWithGuides({ x: 307, y: 358, w: 280, h: 200 }, area, "edges", [sibling], 10);
  assert.equal(hit.x, 300);
  assert.equal(hit.y, 356); // sibling.y + sibling.h + 16
  assert.ok(hit.guides.some((g) => g.axis === "x" && g.pos === 300));
  assert.ok(hit.guides.some((g) => g.axis === "y" && g.pos === 348));
});

test("snapWithGuides snaps to 24px grid increments", () => {
  const hit = snapWithGuides({ x: 224 + 37, y: 56 + 11, w: 200, h: 160 }, area, "grid");
  assert.equal(hit.x, 224 + 48);
  assert.equal(hit.y, 56 + 0);
  assert.deepEqual(hit.guides, []);
});

test("snapResizeBox aligns right and bottom edges to sibling widget", () => {
  const sibling = { x: 300, y: 120, w: 320, h: 240 };
  const hit = snapResizeBox({ x: 300, y: 380, w: 314, h: 200 }, "e", area, "edges", [sibling], 10);
  assert.equal(hit.box.w, 320);
  assert.ok(hit.guides.some((g) => g.axis === "x" && g.pos === 620));

  const gridHit = snapResizeBox({ x: 224, y: 56, w: 310, h: 250 }, "se", area, "grid");
  assert.equal(gridHit.box.w, 312);
  assert.equal(gridHit.box.h, 240);
});
