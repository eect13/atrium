import assert from "node:assert/strict";
import { test } from "node:test";
import { sanitizeNoteHtml } from "./note-sanitize.ts";
import { NOTE_COLORS, NOTE_COLOR_NAMES, noteContrastRatio, isDarkPaper } from "../core/format.ts";

test("all 8 default sticky-note presets clear WCAG AAA contrast (>= 10:1)", () => {
  assert.equal(NOTE_COLORS.length, 8);
  assert.equal(NOTE_COLOR_NAMES.length, 8);
  for (const hex of NOTE_COLORS) {
    assert.ok(noteContrastRatio(hex) >= 10, `${hex} contrast was ${noteContrastRatio(hex)}`);
  }
  assert.equal(isDarkPaper("#222428"), true);
  assert.equal(isDarkPaper("#fef3c7"), false);
});

test("sanitizeNoteHtml strips scripts, event handlers, javascript: links, and iframes", () => {
  const dirty =
    '<p onclick="alert(1)">Hello <b>world</b><script>alert(2)</script><img src=x onerror=alert(3)><a href="javascript:alert(4)">bad</a><iframe src="https://evil.example"></iframe></p>';
  const clean = sanitizeNoteHtml(dirty);
  assert.doesNotMatch(clean, /<script|onerror|onclick|javascript:|<iframe|<img/i);
  assert.match(clean, /Hello <b>world<\/b>/);
  assert.match(clean, /bad/);
});

test("sanitizeNoteHtml preserves checklists and done state", () => {
  const html = '<ul class="note-checks evil"><li data-done="1" onclick="x()">Done</li><li data-done="0">Todo</li></ul>';
  const clean = sanitizeNoteHtml(html);
  assert.match(clean, /<ul class="note-checks">/);
  assert.match(clean, /<li data-done="1">Done<\/li>/);
  assert.doesNotMatch(clean, /evil|onclick/);
});

test("sanitizeNoteHtml strips anchor tags completely so no javascript: or data: links survive", () => {
  const clean = sanitizeNoteHtml('<a href="https://example.com/a">ok</a> <a href="data:text/html,hi">no</a>');
  assert.equal(clean, "ok no");
  assert.doesNotMatch(clean, /<a|href=|data:/i);
});
