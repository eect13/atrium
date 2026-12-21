"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchSystemStats, pushSample, type SystemStats } from "@/lib/system/resources";

let sharedCpuHistory: number[] = [];
let sharedMemHistory: number[] = [];
let sharedGpuHistory: number[] = [];
let lastUpdatedAt = 0;

/**
 * Polls live system resource telemetry via TanStack Query and maintains a shared
 * rolling 30-sample history so sparklines stay continuous across Dashboard, System tab, and floats.
 */
export function useSystemStats(pollMs = 2000) {
  const [history, setHistory] = useState<{ cpu: number[]; mem: number[]; gpu: number[] }>(() => ({
    cpu: sharedCpuHistory,
    mem: sharedMemHistory,
    gpu: sharedGpuHistory,
  }));

  const query = useQuery<SystemStats>({
    queryKey: ["system-stats"],
    queryFn: fetchSystemStats,
    refetchInterval: pollMs,
    refetchIntervalInBackground: false,
    staleTime: 1000,
    retry: 1,
  });

  useEffect(() => {
    const data = query.data;
    if (!data) return;
    if (query.dataUpdatedAt !== lastUpdatedAt) {
      lastUpdatedAt = query.dataUpdatedAt;
      if (data.cpuAvailable) {
        sharedCpuHistory = pushSample(sharedCpuHistory, data.cpuPct, 30);
      }
      sharedMemHistory = pushSample(sharedMemHistory, data.memPct, 30);
      if (data.gpu?.utilAvailable) {
        sharedGpuHistory = pushSample(sharedGpuHistory, data.gpu.utilPct, 30);
      }
    }
    setHistory({ cpu: sharedCpuHistory, mem: sharedMemHistory, gpu: sharedGpuHistory });
  }, [query.data, query.dataUpdatedAt]);

  return {
    ...query,
    cpuHistory: history.cpu,
    memHistory: history.mem,
    gpuHistory: history.gpu,
  };
}
