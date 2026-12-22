import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanGpuRenderer, formatFreq, formatRate, formatTemp, formatUptime, loadTone, mergeSystemStats, pushSample, shouldSkipSystemPoll, type SystemStats } from "./resources.ts";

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

test("cleanGpuRenderer normalizes ANGLE strings across vendors", () => {
  assert.deepEqual(
    cleanGpuRenderer("ANGLE (NVIDIA, NVIDIA GeForce GTX 1070 (0x00001B81) Direct3D11 vs_5_0 ps_5_0, D3D11)"),
    { name: "NVIDIA GeForce GTX 1070", vendor: "NVIDIA" },
  );
  assert.deepEqual(
    cleanGpuRenderer("ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)"),
    { name: "Intel Iris Xe Graphics", vendor: "Intel" },
  );
  assert.deepEqual(
    cleanGpuRenderer("ANGLE (Qualcomm, Adreno (TM) 740, OpenGL ES 3.2)"),
    { name: "Adreno 740", vendor: "Qualcomm" },
  );
  assert.deepEqual(cleanGpuRenderer("AMD Radeon RX 7800 XT"), {
    name: "AMD Radeon RX 7800 XT",
    vendor: "AMD",
  });
  assert.deepEqual(cleanGpuRenderer("Mali-G715"), {
    name: "Mali-G715",
    vendor: "ARM",
  });
});

test("mergeSystemStats preserves topProcesses when lightweight sample omits them", () => {
  const base = {
    native: true,
    platform: "windows",
    cpuAvailable: true,
    cpuPct: 12,
    cpuCores: 8,
    cpuName: null,
    cpuFreqMhz: null,
    memUsedBytes: 100,
    memTotalBytes: 200,
    memPct: 50,
    commitUsedBytes: 0,
    commitTotalBytes: 0,
    diskLabel: "C:",
    diskUsedBytes: 0,
    diskTotalBytes: 0,
    diskPct: 0,
    disks: [],
    diskReadBps: null,
    diskWriteBps: null,
    gpu: null,
    gpus: [],
    uptimeSecs: 10,
    batteryPct: null,
    batteryCharging: null,
    batteryTempC: null,
    thermalStatus: null,
    netRxBps: null,
    netTxBps: null,
    processCount: null,
    threadCount: null,
    handleCount: null,
    topProcesses: [{ name: "chrome.exe", count: 2, memBytes: 1024 }],
  } satisfies SystemStats;

  const light = { ...base, cpuPct: 24, topProcesses: [] };
  const merged = mergeSystemStats(base, light);
  assert.equal(merged.cpuPct, 24);
  assert.deepEqual(merged.topProcesses, base.topProcesses);

  const fresh = { ...base, topProcesses: [{ name: "code.exe", count: 1, memBytes: 2048 }] };
  assert.deepEqual(mergeSystemStats(base, fresh).topProcesses, fresh.topProcesses);
  assert.deepEqual(mergeSystemStats(undefined, light).topProcesses, []);
});

test("shouldSkipSystemPoll honors 85% interval guard and needsProcs override", () => {
  assert.equal(shouldSkipSystemPoll(1000, 0, 2000, false), false);
  assert.equal(shouldSkipSystemPoll(2000, 1000, 2000, false), true);
  assert.equal(shouldSkipSystemPoll(2699, 1000, 2000, false), true);
  assert.equal(shouldSkipSystemPoll(2700, 1000, 2000, false), false);
  assert.equal(shouldSkipSystemPoll(2000, 1000, 2000, true), false);
});
