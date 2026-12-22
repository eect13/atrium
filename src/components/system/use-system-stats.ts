"use client";

import { useCallback, useEffect, useState } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { isTauri } from "@/lib/core/http";
import { useAtrium } from "@/lib/state/store";
import { widgetOpts } from "@/lib/state/widget-prefs";
import {
  enrichSystemStats,
  fetchSystemStats,
  mergeSystemStats,
  pushSample,
  shouldSkipSystemPoll,
  type SystemStats,
} from "@/lib/system/resources";

type HistorySnap = { cpu: number[]; mem: number[]; gpu: number[] };

const DEDUPE_MS = 400;
const CHANNEL_NAME = "atrium.system-stats";

let sharedHistory: HistorySnap = { cpu: [], mem: [], gpu: [] };
let lastSampleAt = 0;
let lastBroadcastAt = 0;
let eventWired = false;
let channel: BroadcastChannel | null = null;
const subscribers = new Set<(snap: HistorySnap) => void>();
const queryClients = new Set<QueryClient>();

function notifyAll() {
  for (const fn of subscribers) fn(sharedHistory);
}

function recordAndSync(
  raw: SystemStats,
  at = Date.now(),
  broadcast = false,
  forceHistory = false,
  minDedupeMs = DEDUPE_MS,
) {
  const stats = enrichSystemStats(raw);
  lastBroadcastAt = Math.max(lastBroadcastAt, at);
  const dedupeMs = Math.max(DEDUPE_MS, minDedupeMs);
  if (forceHistory || at - lastSampleAt >= dedupeMs) {
    lastSampleAt = at;
    sharedHistory = {
      cpu: stats.cpuAvailable ? pushSample(sharedHistory.cpu, stats.cpuPct, 30) : sharedHistory.cpu,
      mem: pushSample(sharedHistory.mem, stats.memPct, 30),
      gpu: stats.gpu?.utilAvailable ? pushSample(sharedHistory.gpu, stats.gpu.utilPct, 30) : sharedHistory.gpu,
    };
  }
  for (const qc of queryClients) {
    qc.setQueryData<SystemStats>(["system-stats"], (prev) => mergeSystemStats(prev, stats));
  }
  notifyAll();
  if (broadcast && !isTauri() && channel) {
    try {
      channel.postMessage({ stats, at });
    } catch {
      /* ignore */
    }
  }
}

function ensureSyncWiring() {
  if (eventWired || typeof window === "undefined") return;
  eventWired = true;
  if (isTauri()) {
    void import("@tauri-apps/api/event")
      .then(({ listen }) =>
        listen<SystemStats>("atrium:system-stats", (ev) => {
          if (ev.payload) {
            const now = Date.now();
            const pollMs = widgetOpts(useAtrium.getState().dashPrefs, "system").pollMs;
            recordAndSync(ev.payload, now, false, false, Math.floor(pollMs * 0.75));
          }
        }),
      )
      .catch(() => {
        /* ignore if event API unavailable */
      });
  } else if (typeof BroadcastChannel !== "undefined") {
    try {
      channel = new BroadcastChannel(CHANNEL_NAME);
      channel.onmessage = (ev: MessageEvent<{ stats?: SystemStats; at?: number }>) => {
        const payload = ev.data;
        if (payload?.stats) {
          const at = payload.at ?? Date.now();
          const pollMs = widgetOpts(useAtrium.getState().dashPrefs, "system").pollMs;
          recordAndSync(payload.stats, at, false, false, Math.floor(pollMs * 0.75));
        }
      };
    } catch {
      channel = null;
    }
  }
}

function usePageVisible(): boolean {
  const [visible, setVisible] = useState(() =>
    typeof document === "undefined" ? true : document.visibilityState !== "hidden",
  );
  useEffect(() => {
    if (typeof document === "undefined") return;
    const onChange = () => setVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);
  return visible;
}

/**
 * Polls live system resource telemetry via TanStack Query and keeps Dashboard, System tab,
 * and floating System widgets locked to the exact same sample & rolling 30-sample sparklines
 * via Tauri event broadcast (native) or BroadcastChannel (web). Honors the shared `pollMs`
 * strictly across all windows, preserves `topProcesses` across lightweight broadcasts, and
 * pauses polling when hidden/minimized if no floating System widget is open.
 */
export function useSystemStats(pollOverride?: number, opts?: { includeProcesses?: boolean }) {
  const queryClient = useQueryClient();
  const prefPollMs = useAtrium((s) => widgetOpts(s.dashPrefs, "system").pollMs);
  const hasSystemFloat = useAtrium((s) => s.windows.some((w) => w.kind === "system"));
  const isFloatWindow =
    typeof window !== "undefined" && new URLSearchParams(window.location.search).has("float");
  const pageVisible = usePageVisible();
  const activePollMs = pollOverride ?? prefPollMs;
  const shouldPoll = pageVisible || hasSystemFloat || isFloatWindow;
  const includeProcesses = Boolean(opts?.includeProcesses);
  const [history, setHistory] = useState<HistorySnap>(sharedHistory);

  useEffect(() => {
    ensureSyncWiring();
    queryClients.add(queryClient);
    subscribers.add(setHistory);
    setHistory(sharedHistory);
    return () => {
      subscribers.delete(setHistory);
      queryClients.delete(queryClient);
    };
  }, [queryClient]);

  const query = useQuery<SystemStats>({
    queryKey: ["system-stats"],
    queryFn: async () => {
      const cached = queryClient.getQueryData<SystemStats>(["system-stats"]);
      const needsProcs = includeProcesses && (!cached || cached.topProcesses.length === 0);
      if (cached && shouldSkipSystemPoll(Date.now(), lastBroadcastAt, activePollMs, needsProcs)) {
        return cached;
      }
      const stats = await fetchSystemStats({
        force: false,
        includeProcesses,
        minIntervalMs: activePollMs,
      });
      recordAndSync(stats, Date.now(), true, false, Math.floor(activePollMs * 0.75));
      return mergeSystemStats(cached, stats);
    },
    refetchInterval: shouldPoll ? activePollMs : false,
    refetchIntervalInBackground: hasSystemFloat || isFloatWindow,
    refetchOnWindowFocus: false,
    staleTime: Math.max(500, Math.floor(activePollMs * 0.8)),
    retry: 1,
  });

  const refreshNow = useCallback(async () => {
    const stats = await fetchSystemStats({ force: true, includeProcesses });
    recordAndSync(stats, Date.now(), true, true, 0);
    return stats;
  }, [includeProcesses]);

  return {
    ...query,
    refreshNow,
    cpuHistory: history.cpu,
    memHistory: history.mem,
    gpuHistory: history.gpu,
  };
}
