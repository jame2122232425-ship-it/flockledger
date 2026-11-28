"use client";

import { useCallback, useEffect, useState } from "react";
import { request } from "@/lib/client/request";
import type { DashboardPayload, DashboardRole } from "@/lib/dashboards/types";

type DashboardResult = {
  key: string;
  data: DashboardPayload | null;
  error: string;
};

export function useDashboard(role: DashboardRole, farmId: string | null) {
  const [refreshKey, setRefreshKey] = useState(0);
  const [result, setResult] = useState<DashboardResult | null>(null);
  const key = `${role}|${farmId ?? ""}|${refreshKey}`;
  const current = result?.key === key ? result : null;
  const active = role === "platform_admin" || Boolean(farmId);

  const reload = useCallback(() => setRefreshKey((value) => value + 1), []);

  useEffect(() => {
    if (!active) return;

    const controller = new AbortController();
    const query = farmId ? `?farmId=${encodeURIComponent(farmId)}` : "";

    request<DashboardPayload>(`/api/dashboards/${role}${query}`, { signal: controller.signal })
      .then((payload) => {
        if (!controller.signal.aborted) setResult({ key, data: payload, error: "" });
      })
      .catch((loadError: unknown) => {
        if (controller.signal.aborted) return;
        setResult({
          key,
          data: null,
          error: loadError instanceof Error ? loadError.message : "Could not load dashboard data.",
        });
      });

    return () => controller.abort();
  }, [active, farmId, key, role]);

  return {
    data: current?.data ?? null,
    loading: active && !current,
    error: current?.error ?? "",
    reload,
  };
}
