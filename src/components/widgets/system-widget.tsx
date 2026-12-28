"use client";

import { formatBytes } from "@/lib/finance/books";
import { useSystemStats } from "@/components/system/use-system-stats";
import { formatRate, formatTemp, loadTone, type LoadTone } from "@/lib/system/resources";
import { useAtrium } from "@/lib/state/store";
import { widgetLook, widgetOpts } from "@/lib/state/widget-prefs";
import { cn } from "@/lib/core/utils";
import { Spark } from "@/components/finance/spark";
import { Skeleton } from "@/components/ui/skeleton";

function sysBarClass(tone: LoadTone) {
  if (tone === "high") return "bg-destructive";
  if (tone === "warn") return "bg-amber-500";
  return "bg-ok";
}

function sysStrokeClass(tone: LoadTone) {
  if (tone === "high") return "stroke-destructive";
  if (tone === "warn") return "stroke-amber-500";
  return "stroke-ok";
}

function ResourceRing({
  label,
  pct,
  sub,
  tone,
}: {
  label: string;
  pct: number | null;
  sub?: string;
  tone: LoadTone;
}) {
  const clamped = pct == null ? 0 : Math.min(100, Math.max(0, pct));
  const r = 24;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - clamped / 100);
  return (
    <div className="flex flex-col items-center gap-1 text-center">
      <div className="relative flex size-16 items-center justify-center">
        <svg viewBox="0 0 60 60" className="-rotate-90 size-full" aria-hidden>
          <circle cx="30" cy="30" r={r} fill="none" strokeWidth="4.5" className="stroke-muted" />
          <circle
            cx="30"
            cy="30"
            r={r}
            fill="none"
            strokeWidth="4.5"
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={offset}
            className={cn("transition-[stroke-dashoffset] duration-300", sysStrokeClass(tone))}
          />
        </svg>
        <span className="absolute font-mono text-xs font-semibold tabular-nums text-foreground">
          {pct == null ? "—" : `${Math.round(clamped)}%`}
        </span>
      </div>
      <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">{label}</span>
      <span className="min-h-3.5 font-mono text-[10px] tabular-nums text-muted-foreground/75">{sub ?? ""}</span>
    </div>
  );
}

export function SystemBody() {
  const dashPrefs = useAtrium((s) => s.dashPrefs);
  const opts = widgetOpts(dashPrefs, "system");
  const compact = widgetLook(dashPrefs).compact;
  const mode = opts.mode ?? "overview";
  const { data: stats, isPending, cpuHistory, memHistory, gpuHistory } = useSystemStats();
  const centered = opts.align === "center";

  if (isPending && !stats) {
    return (
      <div className="space-y-3" aria-busy>
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="space-y-1.5">
            <div className="flex justify-between">
              <Skeleton className="h-3 w-12" />
              <Skeleton className="h-3 w-10" />
            </div>
            <Skeleton className="h-1.5 w-full rounded-full" />
          </div>
        ))}
      </div>
    );
  }
  if (!stats) {
    return (
      <div className={cn("flex h-full min-h-20 items-center", opts.align === "left" ? "justify-start text-left" : "justify-center text-center")}>
        <p className="text-sm text-muted-foreground">System metrics unavailable.</p>
      </div>
    );
  }

  const cpuVal = stats.cpuAvailable ? stats.cpuPct : null;
  const memVal = stats.memTotalBytes > 0 && (stats.native || stats.memUsedBytes > 0) ? stats.memPct : null;
  const diskVal = stats.diskTotalBytes > 0 ? stats.diskPct : null;

  const cpuTone = loadTone(cpuVal ?? 0);
  const memTone = loadTone(memVal ?? 0);
  const diskTone = loadTone(diskVal ?? 0);
  const showGpu = opts.showGpu && stats.gpu != null && stats.gpu.utilAvailable;
  const gpuVal = stats.gpu?.utilPct ?? null;
  const gpuTone = loadTone(gpuVal ?? 0);
  const gpuMemLabel = stats.gpu?.memoryKind === "shared" ? "Shared" : "";
  const hasNet = stats.netRxBps != null && stats.netTxBps != null;
  const diskShortLabel = stats.platform === "android" ? "Storage" : stats.native ? stats.diskLabel : "Store";
  const diskRowLabel = stats.platform === "android" ? "Storage" : stats.native ? `Disk ${stats.diskLabel}` : "Storage";

  const rightMeta = [
    hasNet ? `${stats.cpuCores}c` : "",
    stats.batteryPct != null
      ? `${stats.batteryPct}%${stats.batteryCharging ? "⚡" : ""}${stats.batteryTempC != null ? ` ${formatTemp(stats.batteryTempC)}` : ""}`
      : "",
    !stats.native ? "Web" : "",
  ]
    .filter(Boolean)
    .join(" · ");

  const footerMeta = opts.showUptime ? (
    <div
      className={cn(
        "mt-auto flex flex-wrap items-center gap-x-2 gap-y-0.5 border-t border-border/45 font-mono text-[10px] tabular-nums text-muted-foreground",
        compact ? "pt-1" : "pt-1.5",
        centered ? "justify-center" : "justify-between",
      )}
    >
      <span className="truncate">
        {hasNet
          ? `↓ ${formatRate(stats.netRxBps!)} · ↑ ${formatRate(stats.netTxBps!)}`
          : `${stats.cpuCores} ${stats.cpuCores === 1 ? "core" : "cores"}`}
      </span>
      {rightMeta ? <span className="shrink-0">{rightMeta}</span> : null}
    </div>
  ) : null;

  if (mode === "gauges") {
    return (
      <div className="@container flex h-full min-h-0 flex-col justify-between gap-2">
        <div
          className={cn(
            "my-auto flex flex-wrap items-start",
            compact ? "gap-2.5" : "gap-4",
            opts.align === "left" ? "justify-start" : "justify-around",
          )}
        >
          {stats.cpuAvailable ? (
            <ResourceRing label="CPU" pct={cpuVal} sub={`${stats.cpuCores}c`} tone={cpuTone} />
          ) : null}
          {showGpu && stats.gpu ? (
            <ResourceRing
              label="GPU"
              pct={gpuVal}
              sub={
                stats.gpu.tempC != null
                  ? formatTemp(stats.gpu.tempC)
                  : stats.gpu.vramTotalBytes > 0
                    ? formatBytes(stats.gpu.vramUsedBytes)
                    : undefined
              }
              tone={gpuTone}
            />
          ) : null}
          <ResourceRing
            label={stats.native ? "RAM" : "Heap"}
            pct={memVal}
            sub={stats.memTotalBytes > 0 ? formatBytes(stats.memTotalBytes) : undefined}
            tone={memTone}
          />
          {opts.showDisk ? (
            <ResourceRing
              label={diskShortLabel}
              pct={diskVal}
              sub={stats.diskTotalBytes > 0 ? formatBytes(stats.diskUsedBytes) : undefined}
              tone={diskTone}
            />
          ) : null}
        </div>
        {footerMeta}
      </div>
    );
  }

  if (mode === "compact") {
    const rows = [
      ...(stats.cpuAvailable ? [{ label: "CPU", val: cpuVal, tone: cpuTone }] : []),
      ...(showGpu ? [{ label: "GPU", val: gpuVal, tone: gpuTone }] : []),
      { label: stats.native ? "RAM" : "Heap", val: memVal, tone: memTone },
      ...(opts.showDisk ? [{ label: diskShortLabel, val: diskVal, tone: diskTone }] : []),
    ];
    return (
      <div className={cn("@container flex h-full min-h-0 flex-col justify-between", compact ? "gap-1.5" : "gap-2", centered && "text-center")}>
        <div
          className={cn(
            "my-auto grid grid-cols-1",
            compact ? "gap-1.5" : "gap-2",
            rows.length >= 4
              ? "@[520px]:grid-cols-2 @[840px]:grid-cols-4"
              : rows.length === 3
                ? "@[520px]:grid-cols-3"
                : rows.length === 2
                  ? "@[460px]:grid-cols-2"
                  : "",
          )}
        >
          {rows.map((r) => (
            <div
              key={r.label}
              className={cn(
                "flex items-center gap-2.5 rounded-lg border border-border/30 bg-foreground/[0.03] font-mono text-[11px] tabular-nums",
                compact ? "px-2 py-1" : "px-2.5 py-1.5",
              )}
            >
              <span className="w-12 shrink-0 text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
                {r.label}
              </span>
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                <div
                  className={cn("h-full rounded-full transition-[width] duration-300", sysBarClass(r.tone))}
                  style={{ width: `${r.val == null ? 0 : Math.min(100, r.val)}%` }}
                />
              </div>
              <span className="w-9 shrink-0 text-right font-medium text-foreground">
                {r.val == null ? "—" : `${Math.round(r.val)}%`}
              </span>
            </div>
          ))}
        </div>
        {footerMeta}
      </div>
    );
  }

  const rows = [
    ...(stats.cpuAvailable
      ? [
          {
            label: "CPU",
            val: cpuVal,
            tone: cpuTone,
            detail: `${stats.cpuCores} threads`,
            spark: opts.showSparks && cpuHistory.length >= 2 ? cpuHistory : undefined,
          },
        ]
      : []),
    ...(showGpu && stats.gpu
      ? [
          {
            label: "GPU",
            val: gpuVal,
            tone: gpuTone,
            detail: [
              stats.gpu.vramTotalBytes > 0
                ? `${gpuMemLabel ? `${gpuMemLabel} ` : ""}${formatBytes(stats.gpu.vramUsedBytes)} / ${formatBytes(stats.gpu.vramTotalBytes)}`
                : "",
              stats.gpu.tempC != null ? formatTemp(stats.gpu.tempC) : "",
            ]
              .filter(Boolean)
              .join(" · "),
            spark: opts.showSparks && gpuHistory.length >= 2 ? gpuHistory : undefined,
          },
        ]
      : []),
    {
      label: stats.native ? "Memory" : "JS Heap",
      val: memVal,
      tone: memTone,
      detail:
        stats.memUsedBytes > 0 && stats.memTotalBytes > 0
          ? `${formatBytes(stats.memUsedBytes)} / ${formatBytes(stats.memTotalBytes)}`
          : stats.memTotalBytes > 0
            ? `~${formatBytes(stats.memTotalBytes)}`
            : "—",
      spark: opts.showSparks && stats.memUsedBytes > 0 && memHistory.length >= 2 ? memHistory : undefined,
    },
    ...(opts.showDisk
      ? [
          {
            label: diskRowLabel,
            val: diskVal,
            tone: diskTone,
            detail:
              stats.diskTotalBytes > 0
                ? `${formatBytes(stats.diskUsedBytes)} / ${formatBytes(stats.diskTotalBytes)}`
                : "—",
            spark: undefined,
          },
        ]
      : []),
  ];

  return (
    <div className={cn("@container flex h-full min-h-0 flex-col justify-between", compact ? "gap-1.5" : "gap-2", centered && "text-center")}>
      <div
        className={cn(
          "my-auto grid grid-cols-1",
          compact ? "gap-2.5" : "gap-3",
          rows.length >= 4
            ? "@[520px]:grid-cols-2 @[840px]:grid-cols-4"
            : rows.length === 3
              ? "@[520px]:grid-cols-3"
              : rows.length === 2
                ? "@[460px]:grid-cols-2"
                : "",
        )}
      >
        {rows.map((r) => (
          <div
            key={r.label}
            className={cn(
              "min-w-0 rounded-xl border border-border/30 bg-foreground/[0.035]",
              compact ? "space-y-1.5 px-2.5 py-2" : "space-y-2 px-3.5 py-3",
            )}
          >
            <div className={cn("flex items-baseline gap-2", centered ? "justify-center" : "justify-between")}>
              <span className="font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
                {r.label}
              </span>
              <span className="flex min-w-0 items-center gap-2 font-mono text-xs tabular-nums">
                <span className="hidden truncate text-[10px] text-muted-foreground @[200px]:inline">{r.detail}</span>
                <span className="shrink-0 font-semibold text-foreground">
                  {r.val == null ? "—" : `${Math.round(r.val)}%`}
                </span>
              </span>
            </div>
            <div className={cn("flex items-center gap-2.5", compact ? "h-4" : "h-5")}>
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                <div
                  className={cn("h-full rounded-full transition-[width] duration-300", sysBarClass(r.tone))}
                  style={{ width: `${r.val == null ? 0 : Math.min(100, r.val)}%` }}
                />
              </div>
              {r.spark ? <Spark values={r.spark} up={r.tone === "ok"} className={cn("hidden shrink-0 @[240px]:block", compact ? "h-4 w-12" : "h-5 w-14")} /> : null}
            </div>
          </div>
        ))}
      </div>
      {footerMeta}
    </div>
  );
}

