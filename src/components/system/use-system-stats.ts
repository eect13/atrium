"use client";

import { useCallback, useEffect, useState } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { isTauri } from "@/lib/core/http";
import { useAtrium } from "@/lib/state/store";
import { widgetOpts } from "@/lib/state/widget-prefs";
import { enrichSystemStats, fetchSystemStats, pushSample, type SystemStats } from "@/lib/system/resources";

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

function recordAndSync(raw: SystemStats, at = Date.now(), broadcast = false, forceHistory = false) {
  const stats = enrichSystemStats(raw);
  if (forceHistory || at - lastSampleAt >= DEDUPE_MS) {
    lastSampleAt = at;
    sharedHistory = {
      cpu: stats.cpuAvailable ? pushSample(sharedHistory.cpu, stats.cpuPct, 30) : sharedHistory.cpu,
      mem: pushSample(sharedHistory.mem, stats.memPct, 30),
      gpu: stats.gpu?.utilAvailable ? pushSample(sharedHistory.gpu, stats.gpu.utilPct, 30) : sharedHistory.gpu,
    };
  }
  for (const qc of queryClients) {
    qc.setQueryData<SystemStats>(["system-stats"], stats);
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
            lastBroadcastAt = now;
            recordAndSync(ev.payload, now, false, false);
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
          lastBroadcastAt = at;
          recordAndSync(payload.stats, at, false, false);
        }
      };
    } catch {
      channel = null;
    }
  }
}

/**
 * Polls live system resource telemetry via TanStack Query and keeps Dashboard, System tab,
 * and floating System widgets locked to the exact same sample & rolling 30-sample sparklines
 * via Tauri event broadcast (native) or BroadcastChannel (web). Uses leader-follower cadence
 * so unfocused/secondary windows skip redundant sampling when a fresh broadcast just arrived.
 */
export function useSystemStats(pollOverride?: number, opts?: { includeProcesses?: boolean }) {
  const queryClient = useQueryClient();
  const prefPollMs = useAtrium((s) => widgetOpts(s.dashPrefs, "system").pollMs);
  const activePollMs = pollOverride ?? prefPollMs;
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
      if (cached && !needsProcs && Date.now() - lastBroadcastAt < Math.floor(activePollMs * 0.85)) {
        return cached;
      }
      const stats = await fetchSystemStats({ force: false, includeProcesses });
      recordAndSync(stats, Date.now(), true, false);
      return stats;
    },
    refetchInterval: activePollMs,
    refetchIntervalInBackground: true,
    staleTime: Math.max(500, Math.floor(activePollMs * 0.7)),
    retry: 1,
  });

  const refreshNow = useCallback(async () => {
    const stats = await fetchSystemStats({ force: true, includeProcesses });
    recordAndSync(stats, Date.now(), true, true);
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
