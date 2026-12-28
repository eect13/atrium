"use client";

import { useState } from "react";
import {
  Activity,
  ArrowDownUp,
  Battery,
  BatteryCharging,
  Cpu,
  HardDrive,
  MemoryStick,
  Monitor,
  RefreshCw,
  Thermometer,
} from "lucide-react";
import { FloatBtn } from "@/components/floats/desk-chrome";
import { Spark } from "@/components/finance/spark";
import { useSystemStats } from "@/components/system/use-system-stats";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatBytes } from "@/lib/finance/books";
import { formatFreq, formatRate, formatTemp, loadTone, type LoadTone } from "@/lib/system/resources";
import { requestOptionsSection } from "@/lib/state/widget-menu";
import { useAtrium } from "@/lib/state/store";
import { SYSTEM_POLL_OPTIONS, widgetOpts } from "@/lib/state/widget-prefs";
import { cn } from "@/lib/core/utils";

function barTone(tone: LoadTone) {
  if (tone === "high") return "bg-destructive";
  if (tone === "warn") return "bg-amber-500";
  return "bg-ok";
}

function textTone(tone: LoadTone) {
  if (tone === "high") return "text-destructive";
  if (tone === "warn") return "text-amber-500";
  return "text-ok";
}

function thermalToneClass(status: string) {
  if (status === "Critical" || status === "Emergency" || status === "Shutdown" || status === "Severe") {
    return "text-destructive";
  }
  if (status === "Moderate") return "text-amber-500";
  return "text-ok";
}

function platformLabel(platform: string, native: boolean) {
  if (!native) return "Browser telemetry";
  if (platform === "windows") return "Windows";
  if (platform === "linux") return "Linux";
  if (platform === "android") return "Android";
  if (platform === "macos") return "macOS";
  return platform;
}

export function SystemView() {
  const pollMs = useAtrium((s) => widgetOpts(s.dashPrefs, "system").pollMs);
  const setWidgetOpt = useAtrium((s) => s.setWidgetOpt);
  const { data: stats, isPending, refreshNow, cpuHistory, memHistory, gpuHistory } = useSystemStats(pollMs, { includeProcesses: true });
  const [manualRefreshing, setManualRefreshing] = useState(false);

  const cpuTone = loadTone(stats?.cpuPct ?? 0);
  const gpuTone = loadTone(stats?.gpu?.utilPct ?? 0);
  const memTone = loadTone(stats?.memPct ?? 0);
  const diskTone = loadTone(stats?.diskPct ?? 0);

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 data-focus-home="" tabIndex={-1} className="font-display text-2xl font-medium tracking-tight">
            System
          </h2>
          <p className="mt-0.5 font-mono text-xs text-muted-foreground tabular-nums">
            {stats
              ? `${platformLabel(stats.platform, stats.native)} · ${stats.cpuCores} logical ${stats.cpuCores === 1 ? "core" : "cores"}`
              : "Reading live system resources…"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="radiogroup" aria-label="Refresh interval" className="inline-flex rounded-full bg-muted p-0.5">
            {SYSTEM_POLL_OPTIONS.map((o) => (
              <button
                key={o.ms}
                type="button"
                role="radio"
                aria-checked={pollMs === o.ms}
                className={cn(
                  "rounded-full px-2.5 py-1 font-mono text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  pollMs === o.ms ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                )}
                onClick={() => setWidgetOpt("system", "pollMs", o.ms)}
              >
                {o.label}
              </button>
            ))}
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={manualRefreshing}
            onClick={() => {
              setManualRefreshing(true);
              void refreshNow().finally(() => setManualRefreshing(false));
            }}
            aria-label="Refresh system stats"
          >
            <RefreshCw className={cn("size-3.5", manualRefreshing && "animate-spin")} aria-hidden />
            Refresh
          </Button>
          <FloatBtn kind="system" />
        </div>
      </div>

      {isPending && !stats ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="widget-glass rounded-[18px] p-5 space-y-3">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-10 w-28" />
              <Skeleton className="h-14 w-full" />
            </div>
          ))}
        </div>
      ) : stats ? (
        <>
          <div className={cn("grid gap-4 md:grid-cols-2", stats.native ? (stats.gpu ? "xl:grid-cols-4" : "lg:grid-cols-3") : "")}>
            {/* CPU (native OS only — skip dead browser placeholder cards) */}
            {stats.native ? (
            <section className="widget-glass flex flex-col justify-between rounded-[18px] p-5">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                    <Cpu className="size-3.5" aria-hidden />
                    CPU
                  </span>
                  <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    {stats.cpuFreqMhz != null ? `${formatFreq(stats.cpuFreqMhz)} · ` : ""}
                    {stats.cpuCores}t
                  </span>
                </div>
                <p className={cn("mt-2 font-display text-4xl font-medium tracking-tight tabular-nums", stats.cpuAvailable ? textTone(cpuTone) : "text-foreground")}>
                  {stats.cpuAvailable ? `${Math.round(stats.cpuPct)}%` : "—"}
                </p>
                <p className="mt-0.5 truncate text-xs text-muted-foreground" title={stats.cpuName ?? undefined}>
                  {stats.cpuAvailable
                    ? (stats.cpuName ?? "Total processor load")
                    : stats.platform === "android"
                      ? "Restricted by Android OS"
                      : "Not exposed by browsers"}
                </p>
              </div>
              <div className="mt-4 space-y-2.5">
                {stats.cpuAvailable && cpuHistory.length >= 2 ? (
                  <Spark values={cpuHistory} up={cpuTone === "ok"} className="h-12 w-full" />
                ) : (
                  <div className="h-12 rounded-lg bg-muted/40" />
                )}
                <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                  <div
                    className={cn("h-full rounded-full transition-[width] duration-300", barTone(cpuTone))}
                    style={{ width: `${stats.cpuAvailable ? Math.min(100, stats.cpuPct) : 0}%` }}
                  />
                </div>
              </div>
            </section>
            ) : null}

            {/* GPU (native OS only — WebGL adapter name is shown cleanly in the summary bar below) */}
            {stats.native && stats.gpu ? (
              <section className="widget-glass flex flex-col justify-between rounded-[18px] p-5">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                      <Monitor className="size-3.5" aria-hidden />
                      GPU{stats.gpu.vendor ? ` · ${stats.gpu.vendor}` : ""}
                    </span>
                    <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                      {stats.gpu.tempC != null
                        ? formatTemp(stats.gpu.tempC)
                        : stats.gpu.vramTotalBytes > 0
                          ? formatBytes(stats.gpu.vramTotalBytes)
                          : "—"}
                    </span>
                  </div>
                  <p className={cn("mt-2 font-display text-4xl font-medium tracking-tight tabular-nums", stats.gpu.utilAvailable ? textTone(gpuTone) : "text-foreground")}>
                    {stats.gpu.utilAvailable ? `${Math.round(stats.gpu.utilPct)}%` : "—"}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground" title={stats.gpu.name}>
                    {stats.gpu.name}
                  </p>
                  {!stats.gpu.utilAvailable ? (
                    <p className="mt-0.5 text-[11px] text-muted-foreground/80">
                      {stats.platform === "android"
                        ? "GPU load restricted by Android OS"
                        : "GPU load not exposed by browsers"}
                    </p>
                  ) : null}
                </div>
                <div className="mt-4 space-y-2.5">
                  {stats.gpu.utilAvailable && gpuHistory.length >= 2 ? (
                    <Spark values={gpuHistory} up={gpuTone === "ok"} className="h-12 w-full" />
                  ) : (
                    <div className="h-12 rounded-lg bg-muted/40" />
                  )}
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <div
                      className={cn("h-full rounded-full transition-[width] duration-300", barTone(gpuTone))}
                      style={{ width: `${stats.gpu.utilAvailable ? Math.min(100, stats.gpu.utilPct) : 0}%` }}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 font-mono text-[10px] tabular-nums text-muted-foreground">
                    <span>
                      {stats.gpu.vramTotalBytes > 0
                        ? `${stats.gpu.memoryKind === "shared" ? "Shared" : "VRAM"} ${formatBytes(stats.gpu.vramUsedBytes)} / ${formatBytes(stats.gpu.vramTotalBytes)}`
                        : stats.gpu.utilAvailable
                          ? "Memory —"
                          : "Adapter detected via WebGL"}
                    </span>
                    <span>
                      {[
                        stats.gpu.fanPct != null ? `Fan ${stats.gpu.fanPct}%` : "",
                        stats.gpu.powerWatts != null ? `${Math.round(stats.gpu.powerWatts)}W` : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </div>
                  {stats.gpus.length > 1 ? (
                    <div className="space-y-1 border-t border-border/40 pt-1.5">
                      {stats.gpus.slice(1, 3).map((g, idx) => (
                        <div key={`${g.name}-${idx}`} className="flex items-center justify-between gap-2 font-mono text-[10px] tabular-nums text-muted-foreground">
                          <span className="truncate" title={g.name}>
                            {g.vendor ? `${g.vendor} · ` : ""}{g.name}
                          </span>
                          <span className="shrink-0">
                            {g.utilAvailable ? `${Math.round(g.utilPct)}%` : "—"}
                            {g.vramTotalBytes > 0 ? ` · ${formatBytes(g.vramUsedBytes)}` : ""}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              </section>
            ) : null}

            {/* Memory */}
            <section className="widget-glass flex flex-col justify-between rounded-[18px] p-5">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                    <MemoryStick className="size-3.5" aria-hidden />
                    {stats.native ? "Memory" : "JS Heap"}
                  </span>
                  <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    {stats.memTotalBytes > 0 ? formatBytes(stats.memTotalBytes) : "—"}
                  </span>
                </div>
                <p className={cn("mt-2 font-display text-4xl font-medium tracking-tight tabular-nums", stats.memTotalBytes > 0 ? textTone(memTone) : "text-foreground")}>
                  {stats.memTotalBytes > 0 && (stats.native || stats.memUsedBytes > 0) ? `${Math.round(stats.memPct)}%` : "—"}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                  {stats.memUsedBytes > 0 && stats.memTotalBytes > 0
                    ? `${formatBytes(stats.memUsedBytes)} / ${formatBytes(stats.memTotalBytes)}`
                    : stats.memTotalBytes > 0
                      ? `~${formatBytes(stats.memTotalBytes)} device RAM`
                      : "Unavailable"}
                </p>
              </div>
              <div className="mt-4 space-y-2.5">
                {memHistory.length >= 2 && stats.memUsedBytes > 0 ? (
                  <Spark values={memHistory} up={memTone === "ok"} className="h-12 w-full" />
                ) : (
                  <div className="h-12 rounded-lg bg-muted/40" />
                )}
                <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                  <div
                    className={cn("h-full rounded-full transition-[width] duration-300", barTone(memTone))}
                    style={{ width: `${Math.min(100, stats.memPct)}%` }}
                  />
                </div>
                {stats.commitTotalBytes > 0 ? (
                  <p className="font-mono text-[10px] tabular-nums text-muted-foreground">
                    {stats.platform === "windows" ? "Commit" : "Swap"} {formatBytes(stats.commitUsedBytes)} / {formatBytes(stats.commitTotalBytes)}
                  </p>
                ) : null}
              </div>
            </section>

            {/* Primary Storage */}
            <section className="widget-glass flex flex-col justify-between rounded-[18px] p-5">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                    <HardDrive className="size-3.5" aria-hidden />
                    {stats.platform === "android"
                      ? "Internal storage"
                      : stats.native
                        ? `Disk (${stats.diskLabel})`
                        : "Site storage"}
                  </span>
                  <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    {stats.diskTotalBytes > 0 ? formatBytes(stats.diskTotalBytes) : "—"}
                  </span>
                </div>
                <p className={cn("mt-2 font-display text-4xl font-medium tracking-tight tabular-nums", stats.diskTotalBytes > 0 ? textTone(diskTone) : "text-foreground")}>
                  {stats.diskTotalBytes > 0 ? `${Math.round(stats.diskPct)}%` : "—"}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                  {stats.diskTotalBytes > 0
                    ? `${formatBytes(stats.diskUsedBytes)} used · ${formatBytes(Math.max(0, stats.diskTotalBytes - stats.diskUsedBytes))} free`
                    : "No drive telemetry"}
                </p>
              </div>
              <div className="mt-4 space-y-2.5">
                {stats.disks.length > 1 ? (
                  <div className="space-y-1.5">
                    {stats.disks.slice(0, 4).map((d) => (
                      <div key={d.label} className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                        <span className="w-6 shrink-0 text-muted-foreground">{d.label}</span>
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                          <div
                            className={cn("h-full rounded-full", barTone(loadTone(d.pct)))}
                            style={{ width: `${Math.min(100, d.pct)}%` }}
                          />
                        </div>
                        <span className="w-9 text-right text-foreground">{Math.round(d.pct)}%</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <div
                      className={cn("h-full rounded-full transition-[width] duration-300", barTone(diskTone))}
                      style={{ width: `${Math.min(100, stats.diskPct)}%` }}
                    />
                  </div>
                )}
                {stats.diskReadBps != null && stats.diskWriteBps != null ? (
                  <p className="font-mono text-[10px] tabular-nums text-muted-foreground">
                    R {formatRate(stats.diskReadBps)} · W {formatRate(stats.diskWriteBps)}
                  </p>
                ) : null}
              </div>
            </section>
          </div>

          <section className="widget-glass flex flex-wrap items-center justify-between gap-4 rounded-[18px] p-5">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
              {stats.netRxBps != null && stats.netTxBps != null ? (
                <div>
                  <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">Network</p>
                  <p className="mt-0.5 inline-flex items-center gap-1.5 font-mono text-sm font-medium tabular-nums">
                    <ArrowDownUp className="size-3.5 text-muted-foreground" aria-hidden />
                    ↓ {formatRate(stats.netRxBps)} · ↑ {formatRate(stats.netTxBps)}
                  </p>
                </div>
              ) : null}
              {stats.batteryPct != null ? (
                <div>
                  <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">Battery</p>
                  <p className="mt-0.5 inline-flex items-center gap-1.5 font-mono text-sm font-medium tabular-nums">
                    {stats.batteryCharging ? (
                      <BatteryCharging className="size-4 text-ok" aria-hidden />
                    ) : (
                      <Battery className="size-4 text-muted-foreground" aria-hidden />
                    )}
                    {stats.batteryPct}%
                    {stats.batteryCharging ? " · Charging" : ""}
                    {stats.batteryTempC != null ? ` · ${formatTemp(stats.batteryTempC)}` : ""}
                  </p>
                </div>
              ) : null}
              {stats.thermalStatus ? (
                <div>
                  <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">Thermal</p>
                  <p className={cn("mt-0.5 inline-flex items-center gap-1.5 font-mono text-sm font-medium", thermalToneClass(stats.thermalStatus))}>
                    <Thermometer className="size-3.5" aria-hidden />
                    {stats.thermalStatus}
                  </p>
                </div>
              ) : null}
              {stats.processCount != null ? (
                <div>
                  <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">Activity</p>
                  <p className="mt-0.5 inline-flex items-center gap-1.5 font-mono text-sm font-medium tabular-nums">
                    <Activity className="size-3.5 text-muted-foreground" aria-hidden />
                    {stats.processCount} procs
                    {stats.threadCount != null ? ` · ${stats.threadCount} thr` : ""}
                    {stats.handleCount != null ? ` · ${stats.handleCount.toLocaleString()} hdl` : ""}
                  </p>
                </div>
              ) : null}
              {!stats.native && stats.gpu ? (
                <div>
                  <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">Graphics</p>
                  <p className="mt-0.5 text-sm font-medium">{stats.gpu.name}</p>
                </div>
              ) : null}
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">Source</p>
                <p className="mt-0.5 text-sm font-medium">
                  {stats.platform === "windows" && stats.native
                    ? "Native Windows telemetry"
                    : stats.platform === "android" && stats.native
                      ? "Native Android telemetry"
                      : stats.native
                        ? "Native OS telemetry"
                        : `Browser preview · ${stats.cpuCores} cores`}
                </p>
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={() => requestOptionsSection("opt-storage")}>
              Atrium storage
            </Button>
          </section>

          {stats.topProcesses.length > 0 ? (
            <section className="widget-glass rounded-[18px] p-5">
              <div className="mb-3 flex items-baseline justify-between gap-2">
                <h3 className="font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                  Top processes
                </h3>
                <span className="font-mono text-[10px] text-muted-foreground">By memory (working set)</span>
              </div>
              <div className="grid gap-x-6 gap-y-2.5 sm:grid-cols-2">
                {stats.topProcesses.map((p) => {
                  const share = stats.memTotalBytes > 0 ? Math.min(100, (p.memBytes / stats.memTotalBytes) * 100) : 0;
                  return (
                    <div key={p.name} className="space-y-1">
                      <div className="flex items-baseline justify-between gap-2 font-mono text-xs tabular-nums">
                        <span className="truncate font-medium text-foreground">
                          {p.name}
                          {p.count > 1 ? <span className="ml-1 text-[10px] text-muted-foreground">×{p.count}</span> : null}
                        </span>
                        <span className="shrink-0 text-muted-foreground">{formatBytes(p.memBytes)}</span>
                      </div>
                      <div className="h-1 overflow-hidden rounded-full bg-muted">
                        <div className="h-full rounded-full bg-foreground/60 transition-[width] duration-300" style={{ width: `${share}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
