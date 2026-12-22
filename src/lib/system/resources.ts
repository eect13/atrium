/**
 * System resource telemetry client and pure format helpers.
 * Uses native OS metrics (`system_stats`) inside Tauri (Windows DXGI/NVML/PDH, Linux DRM, Android JNI/sysfs),
 * plus WebGL GPU identification and graceful browser telemetry in web preview / GitHub Pages.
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
  vendor: string | null;
  utilAvailable: boolean;
  utilPct: number;
  memoryKind: "dedicated" | "shared";
  vramUsedBytes: number;
  vramTotalBytes: number;
  vramPct: number;
  sharedUsedBytes: number;
  sharedTotalBytes: number;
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
  gpus: GpuStat[];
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

function inferVendor(text: string): string | null {
  const s = text.toLowerCase();
  if (s.includes("nvidia") || s.includes("geforce") || s.includes("quadro") || s.includes("rtx") || s.includes("gtx")) {
    return "NVIDIA";
  }
  if (s.includes("amd") || s.includes("radeon") || s.includes("ati")) {
    return "AMD";
  }
  if (s.includes("intel") || s.includes("iris") || s.includes("uhd graphics") || s.includes("arc ")) {
    return "Intel";
  }
  if (s.includes("qualcomm") || s.includes("adreno")) {
    return "Qualcomm";
  }
  if (s.includes("mali") || s.includes("arm ")) {
    return "ARM";
  }
  if (s.includes("apple")) {
    return "Apple";
  }
  return null;
}

/** Cleans verbose ANGLE / WebGL unmasked renderer strings into concise GPU model names. */
export function cleanGpuRenderer(raw: string): { name: string; vendor: string | null } {
  const trimmed = raw.trim();
  if (!trimmed) return { name: "", vendor: null };
  let candidate = trimmed;
  const angle = /^ANGLE\s*\((.+)\)$/i.exec(trimmed);
  if (angle?.[1]) {
    const parts = angle[1].split(",").map((p) => p.trim()).filter(Boolean);
    // Formats: "Vendor, Renderer, Backend" or "Renderer Direct3D11 ..."
    candidate = parts.length >= 2 ? parts[1]! : parts[0]!;
  }
  candidate = candidate
    .replace(/\s*\(0x[0-9a-f]+\)/gi, "")
    .replace(/\s*\(TM\)/gi, "")
    .replace(/\s*\(R\)/gi, "")
    .replace(/\s+Direct3D\d+.*$/i, "")
    .replace(/\s+vs_\d+_\d+.*$/i, "")
    .replace(/\s+OpenGL.*$/i, "")
    .replace(/\s+Vulkan.*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
  const vendor = inferVendor(trimmed) ?? inferVendor(candidate);
  return { name: candidate || trimmed, vendor };
}

let webglGpuChecked = false;
let webglGpuCache: { name: string; vendor: string | null } | null = null;

function detectWebGlGpu(): { name: string; vendor: string | null } | null {
  if (webglGpuChecked) return webglGpuCache;
  webglGpuChecked = true;
  if (typeof document === "undefined") return null;
  let gl: WebGLRenderingContext | null = null;
  try {
    const canvas = document.createElement("canvas");
    gl = (canvas.getContext("webgl") ?? canvas.getContext("experimental-webgl")) as WebGLRenderingContext | null;
    if (!gl) return null;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const raw = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? "") : String(gl.getParameter(gl.RENDERER) ?? "");
    const cleaned = cleanGpuRenderer(raw);
    webglGpuCache = cleaned.name && cleaned.name !== "WebKit WebGL" ? cleaned : null;
  } catch {
    webglGpuCache = null;
  } finally {
    try {
      gl?.getExtension("WEBGL_lose_context")?.loseContext();
    } catch {
      /* ignore */
    }
  }
  return webglGpuCache;
}

function webglGpuStat(info: { name: string; vendor: string | null }): GpuStat {
  return {
    name: info.name,
    vendor: info.vendor,
    utilAvailable: false,
    utilPct: 0,
    memoryKind: "shared",
    vramUsedBytes: 0,
    vramTotalBytes: 0,
    vramPct: 0,
    sharedUsedBytes: 0,
    sharedTotalBytes: 0,
    tempC: null,
    fanPct: null,
    powerWatts: null,
  };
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
  const gl = detectWebGlGpu();
  const gpu = gl ? webglGpuStat(gl) : null;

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
    gpu,
    gpus: gpu ? [gpu] : [],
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

export function enrichSystemStats(raw: SystemStats): SystemStats {
  const list = Array.isArray(raw.gpus) && raw.gpus.length ? raw.gpus : raw.gpu ? [raw.gpu] : [];
  const gl = detectWebGlGpu();
  if (!list.length && gl) {
    const g = webglGpuStat(gl);
    return { ...raw, gpu: g, gpus: [g] };
  }
  if (list.length && gl && list[0]!.name === "Android GPU") {
    const enriched = [{ ...list[0]!, name: gl.name, vendor: gl.vendor ?? list[0]!.vendor }, ...list.slice(1)];
    return { ...raw, gpu: enriched[0]!, gpus: enriched };
  }
  return { ...raw, gpu: list[0] ?? null, gpus: list };
}

/** Preserves the cached top-process list when a lightweight widget sample omits it. */
export function mergeSystemStats(prev: SystemStats | undefined, next: SystemStats): SystemStats {
  if (next.topProcesses.length === 0 && prev && prev.topProcesses.length > 0) {
    return { ...next, topProcesses: prev.topProcesses };
  }
  return next;
}

/** Skips a poll tick when a fresh broadcast already landed within 85% of the active interval. */
export function shouldSkipSystemPoll(
  nowMs: number,
  lastSampleMs: number,
  pollMs: number,
  needsProcs: boolean,
): boolean {
  return !needsProcs && lastSampleMs > 0 && nowMs - lastSampleMs < Math.floor(pollMs * 0.85);
}

export async function fetchSystemStats(
  opts?: { force?: boolean; includeProcesses?: boolean; minIntervalMs?: number } | boolean,
): Promise<SystemStats> {
  const force = typeof opts === "boolean" ? opts : Boolean(opts?.force);
  const includeProcesses = typeof opts === "object" ? Boolean(opts?.includeProcesses) : false;
  const minIntervalMs = typeof opts === "object" ? opts?.minIntervalMs : undefined;
  if (isTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    const raw = await invoke<SystemStats>("system_stats", { force, includeProcesses, minIntervalMs });
    return enrichSystemStats(raw);
  }
  return await readBrowserStats();
}
