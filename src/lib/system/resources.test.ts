import assert from "node:assert/strict";
import { test } from "node:test";
import { formatFreq, formatRate, formatTemp, formatUptime, loadTone, pushSample } from "./resources.ts";

test("formatUptime renders human-friendly uptime labels", () => {
  assert.equal(formatUptime(0), "<1m");
  assert.equal(formatUptime(45), "<1m");
  assert.equal(formatUptime(18 * 60), "18m");
  assert.equal(formatUptime(5 * 3600 + 12 * 60), "5h 12m");
  assert.equal(formatUptime(3 * 86400 + 4 * 3600 + 50 * 60), "3d 4h");
});

test("pushSample clamps percentages and keeps the newest max entries", () => {
  assert.deepEqual(pushSample([10, 20], 150, 3), [10, 20, 100]);
  assert.deepEqual(pushSample([10, 20, 30], -5, 3), [20, 30, 0]);
  assert.deepEqual(pushSample([1, 2], Number.NaN, 3), [1, 2, 0]);
});

test("loadTone maps utilization into ok, warn, and high thresholds", () => {
  assert.equal(loadTone(0), "ok");
  assert.equal(loadTone(69.9), "ok");
  assert.equal(loadTone(70), "warn");
  assert.equal(loadTone(87.9), "warn");
  assert.equal(loadTone(88), "high");
  assert.equal(loadTone(100), "high");
});

test("formatRate formats bytes per second cleanly", () => {
  assert.equal(formatRate(0), "0 B/s");
  assert.equal(formatRate(-5), "0 B/s");
  assert.equal(formatRate(Number.NaN), "0 B/s");
  assert.equal(formatRate(512), "512 B/s");
  assert.equal(formatRate(2560), "2.5 KB/s");
  assert.equal(formatRate(25 * 1024), "25 KB/s");
  assert.equal(formatRate(3.4 * 1024 * 1024), "3.4 MB/s");
  assert.equal(formatRate(1.25 * 1024 ** 3), "1.25 GB/s");
});

test("formatFreq and formatTemp format hardware readouts cleanly", () => {
  assert.equal(formatFreq(0), "—");
  assert.equal(formatFreq(Number.NaN), "—");
  assert.equal(formatFreq(800), "800 MHz");
  assert.equal(formatFreq(3850), "3.85 GHz");
  assert.equal(formatTemp(Number.NaN), "—");
  assert.equal(formatTemp(48.6), "49°C");
});
