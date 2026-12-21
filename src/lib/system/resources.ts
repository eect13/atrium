/**
 * System resource telemetry client and pure format helpers.
 * Uses native OS metrics (`system_stats`) inside Tauri, and graceful browser
 * telemetry in web preview / GitHub Pages.
 */
import { isTauri } from "../core/http.ts";

export type DiskStat = {
  label: string;
  usedBytes: number;
  totalBytes: number;
  pct: number;
};

export type GpuStat = {
  name: string;
  utilPct: number;
  vramUsedBytes: number;
  vramTotalBytes: number;
  vramPct: number;
  tempC: number | null;
  fanPct: number | null;
  powerWatts: number | null;
};

export type ProcessStat = {
  name: string;
  count: number;
  memBytes: number;
};

export type SystemStats = {
  native: boolean;
  platform: string;
  cpuAvailable: boolean;
  cpuPct: number;
  cpuCores: number;
  cpuName: string | null;
  cpuFreqMhz: number | null;
  memUsedBytes: number;
  memTotalBytes: number;
  memPct: number;
  commitUsedBytes: number;
  commitTotalBytes: number;
  diskLabel: string;
  diskUsedBytes: number;
  diskTotalBytes: number;
  diskPct: number;
  disks: DiskStat[];
  diskReadBps: number | null;
  diskWriteBps: number | null;
  gpu: GpuStat | null;
  uptimeSecs: number;
  batteryPct: number | null;
  batteryCharging: boolean | null;
  batteryTempC: number | null;
  thermalStatus: string | null;
  netRxBps: number | null;
  netTxBps: number | null;
  processCount: number | null;
  threadCount: number | null;
  handleCount: number | null;
  topProcesses: ProcessStat[];
};

export type LoadTone = "ok" | "warn" | "high";

export function loadTone(pct: number): LoadTone {
  if (pct >= 88) return "high";
  if (pct >= 70) return "warn";
  return "ok";
}

export function formatUptime(secs: number): string {
  if (!Number.isFinite(secs) || secs < 60) return "<1m";
  const totalMin = Math.floor(secs / 60);
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

export function formatRate(bps: number): string {
  if (!Number.isFinite(bps) || bps <= 0) return "0 B/s";
  if (bps < 1024) return `${Math.round(bps)} B/s`;
  if (bps < 1024 * 1024) return `${(bps / 1024).toFixed(bps < 10 * 1024 ? 1 : 0)} KB/s`;
  if (bps < 1024 ** 3) return `${(bps / (1024 * 1024)).toFixed(1)} MB/s`;
  return `${(bps / 1024 ** 3).toFixed(2)} GB/s`;
}

export function formatFreq(mhz: number): string {
  if (!Number.isFinite(mhz) || mhz <= 0) return "—";
  if (mhz >= 1000) return `${(mhz / 1000).toFixed(2)} GHz`;
  return `${Math.round(mhz)} MHz`;
}

export function formatTemp(c: number): string {
  if (!Number.isFinite(c)) return "—";
  return `${Math.round(c)}°C`;
}

export function pushSample(history: readonly number[], value: number, max = 30): number[] {
  const safe = Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0;
  const next = [...history, safe];
  return next.length > max ? next.slice(next.length - max) : next;
}

type PerfMemory = { usedJSHeapSize: number; totalJSHeapSize: number; jsHeapSizeLimit: number };
type BatteryLike = { level: number; charging: boolean };

async function readBrowserStats(): Promise<SystemStats> {
  const nav = typeof navigator !== "undefined" ? navigator : undefined;
  const cpuCores = Math.max(1, nav?.hardwareConcurrency || 1);

  const memInfo =
    typeof performance !== "undefined"
      ? ((performance as unknown as { memory?: PerfMemory }).memory ?? null)
      : null;
  const deviceMemGb =
    nav && typeof (nav as unknown as { deviceMemory?: unknown }).deviceMemory === "number"
      ? ((nav as unknown as { deviceMemory: number }).deviceMemory)
      : 0;
  const memUsedBytes = memInfo ? memInfo.usedJSHeapSize : 0;
  const memTotalBytes = memInfo ? memInfo.jsHeapSizeLimit : deviceMemGb > 0 ? deviceMemGb * 1024 * 1024 * 1024 : 0;
  const memPct =
    memInfo && memInfo.jsHeapSizeLimit > 0
      ? Math.round((memInfo.usedJSHeapSize / memInfo.jsHeapSizeLimit) * 1000) / 10
      : 0;

  let diskUsedBytes = 0;
  let diskTotalBytes = 0;
  let diskPct = 0;
  try {
    const est = await nav?.storage?.estimate?.();
    if (est && typeof est.usage === "number" && typeof est.quota === "number" && est.quota > 0) {
      diskUsedBytes = est.usage;
      diskTotalBytes = est.quota;
      diskPct = Math.round((est.usage / est.quota) * 1000) / 10;
    }
  } catch {
    /* unavailable */
  }

  let batteryPct: number | null = null;
  let batteryCharging: boolean | null = null;
  try {
    const getBat = nav && (nav as unknown as { getBattery?: () => Promise<BatteryLike> }).getBattery;
    if (typeof getBat === "function") {
      const bat = await getBat.call(nav);
      if (bat && Number.isFinite(bat.level)) {
        batteryPct = Math.round(bat.level * 100);
        batteryCharging = Boolean(bat.charging);
      }
    }
  } catch {
    /* unavailable */
  }

  const uptimeSecs = typeof performance !== "undefined" ? Math.max(0, Math.floor(performance.now() / 1000)) : 0;
  const disks: DiskStat[] =
    diskTotalBytes > 0 ? [{ label: "Browser", usedBytes: diskUsedBytes, totalBytes: diskTotalBytes, pct: diskPct }] : [];

  return {
    native: false,
    platform: "web",
    cpuAvailable: false,
    cpuPct: 0,
    cpuCores,
    cpuName: null,
    cpuFreqMhz: null,
    memUsedBytes,
    memTotalBytes,
    memPct,
    commitUsedBytes: 0,
    commitTotalBytes: 0,
    diskLabel: "Browser",
    diskUsedBytes,
    diskTotalBytes,
    diskPct,
    disks,
    diskReadBps: null,
    diskWriteBps: null,
    gpu: null,
    uptimeSecs,
    batteryPct,
    batteryCharging,
    batteryTempC: null,
    thermalStatus: null,
    netRxBps: null,
    netTxBps: null,
    processCount: null,
    threadCount: null,
    handleCount: null,
    topProcesses: [],
  };
}

export async function fetchSystemStats(): Promise<SystemStats> {
  if (isTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<SystemStats>("system_stats");
  }
  return await readBrowserStats();
}
