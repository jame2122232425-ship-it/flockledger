"use client";

import { useCallback, useEffect, useState } from "react";
import { request } from "@/lib/client/request";

export type FarmNotificationDetails = {
  kind?: string;
  stage?: string;
  batchId?: string;
  batchCode?: string;
  batchType?: string;
  house?: string | null;
  recordDate?: string;
  recordedBy?: string;
  recordedByUserId?: string;
  submittedAt?: string;
  dueAt?: string;
  graceEndsAt?: string;
  gracePeriodMinutes?: number;
  timezone?: string;
};

export type FarmNotification = {
  id: string;
  notification_type: "batch" | "daily" | "health" | "finance" | "inventory" | "assignment";
  title: string;
  message: string;
  href: string;
  details: FarmNotificationDetails | null;
  created_at: string;
  read_at: string | null;
};

type NotificationResponse = { data: FarmNotification[]; unreadCount: number };

export function useNotifications(farmId: string, enabled: boolean) {
  const [feed, setFeed] = useState<{ farmId: string; items: FarmNotification[]; unreadCount: number } | null>(null);
  const [errorState, setErrorState] = useState<{ farmId: string; message: string } | null>(null);

  const refresh = useCallback(async () => {
    if (!farmId || !enabled) return;
    try {
      const result = await request<NotificationResponse>(`/api/notifications?farmId=${encodeURIComponent(farmId)}`);
      setFeed({ farmId, items: result.data, unreadCount: result.unreadCount });
      setErrorState(null);
    } catch (cause) {
      setErrorState({ farmId, message: cause instanceof Error ? cause.message : "Could not load notifications." });
    }
  }, [enabled, farmId]);

  useEffect(() => {
    if (!farmId || !enabled) return;
    const initialLoad = window.setTimeout(() => { void refresh(); }, 0);
    const interval = window.setInterval(() => { void refresh(); }, 60_000);
    const onFocus = () => { void refresh(); };
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearTimeout(initialLoad);
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
    };
  }, [enabled, farmId, refresh]);

  const currentFeed = enabled && feed?.farmId === farmId ? feed : null;
  const currentError = enabled && errorState?.farmId === farmId ? errorState.message : "";
  const currentUnreadCount = currentFeed?.unreadCount ?? 0;

  const markRead = useCallback(async (id: string) => {
    if (!farmId) return;
    await request<{ data: { updated: boolean } }>("/api/notifications", {
      method: "PATCH",
      body: JSON.stringify({ farmId, id }),
    });
    await refresh();
  }, [farmId, refresh]);

  const markAllRead = useCallback(async () => {
    if (!farmId || currentUnreadCount === 0) return;
    await request<{ data: { updated: boolean } }>("/api/notifications", {
      method: "PATCH",
      body: JSON.stringify({ farmId, markAllRead: true }),
    });
    await refresh();
  }, [farmId, refresh, currentUnreadCount]);

  return {
    items: currentFeed?.items ?? [],
    unreadCount: currentUnreadCount,
    loading: enabled && !currentFeed && !currentError,
    error: currentError,
    refresh,
    markRead,
    markAllRead,
  };
}
