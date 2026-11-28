"use client";

import { useState } from "react";
import { Icon } from "@/components/app-icon";
import type { FarmNotification } from "@/lib/notifications/use-notifications";

const notificationLabels: Record<FarmNotification["notification_type"], string> = {
  batch: "Flock update",
  daily: "Daily records",
  health: "Health",
  finance: "Finance",
  inventory: "Inventory",
  assignment: "Assignment",
};

export function NotificationsPage({
  items,
  unreadCount,
  loading,
  error,
  onRefresh,
  onMarkRead,
  onMarkAllRead,
  onOpen,
}: {
  items: FarmNotification[];
  unreadCount: number;
  loading: boolean;
  error: string;
  onRefresh: () => Promise<void>;
  onMarkRead: (id: string) => Promise<void>;
  onMarkAllRead: () => Promise<void>;
  onOpen: (notification: FarmNotification) => void;
}) {
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);

  async function runAction(action: () => Promise<void>) {
    setBusy(true);
    setActionError("");
    try {
      await action();
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : "Could not update notifications.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="notification-center" aria-labelledby="notifications-title">
      <header className="notification-center-heading">
        <div>
          <p className="eyebrow">WORKSPACE UPDATES</p>
          <h1 id="notifications-title">Notifications</h1>
          <p className="page-subtitle">Updates that matter to your role on this farm.</p>
        </div>
        <div className="notification-center-actions">
          {unreadCount > 0 && <span className="notification-unread-summary">{unreadCount} unread</span>}
          <button className="button button-quiet" type="button" onClick={() => void runAction(onRefresh)} disabled={busy || loading}>Refresh</button>
          <button className="button button-quiet" type="button" onClick={() => void runAction(onMarkAllRead)} disabled={busy || unreadCount === 0}>Mark all read</button>
        </div>
      </header>

      {loading && !items.length ? <div className="notification-loading content-card" role="status"><span className="notification-loading-mark" /><span>Loading your updates…</span></div> : !items.length && (error || actionError) ? (
        <div className="notification-error-state content-card" role="alert">
          <span className="notification-error-icon"><Icon name="notification" /></span>
          <div>
            <h2>Updates aren’t available right now</h2>
            <p>{actionError || error}</p>
            <button className="button button-quiet" type="button" onClick={() => void runAction(onRefresh)} disabled={busy}>Try again</button>
          </div>
        </div>
      ) : !items.length ? (
        <div className="notification-empty content-card">
          <span className="notification-empty-icon"><Icon name="notification" /></span>
          <h2>You’re all caught up</h2>
          <p>Role-relevant farm updates will appear here.</p>
        </div>
      ) : (
        <>
        {(error || actionError) && <div className="notification-inline-error" role="alert">{actionError || error}</div>}
        <div className="notification-list" aria-live="polite">
          {items.map((item) => (
            <article key={item.id} className={`notification-card ${item.read_at ? "read" : "unread"}`}>
              <button className="notification-open" type="button" onClick={() => onOpen(item)} aria-label={`Open ${item.title}`}>
                <span className={`notification-type-icon ${item.notification_type}`}><Icon name={item.notification_type === "finance" ? "cash" : item.notification_type === "inventory" ? "feed" : item.notification_type === "health" ? "health" : item.notification_type === "batch" || item.notification_type === "assignment" ? "batch" : "daily"} /></span>
                <span className="notification-copy">
                  <span className="notification-meta"><span>{notificationLabels[item.notification_type]}</span><time dateTime={item.created_at}>{new Intl.DateTimeFormat("en-KE", { dateStyle: "medium", timeStyle: "short" }).format(new Date(item.created_at))}</time></span>
                  <strong>{item.title}</strong>
                  <span>{item.message}</span>
                </span>
                {!item.read_at && <span className="notification-unread-dot" aria-label="Unread" />}
              </button>
              {!item.read_at && <button className="notification-mark-read" type="button" disabled={busy} onClick={() => void runAction(() => onMarkRead(item.id))}>Mark read</button>}
            </article>
          ))}
        </div>
        </>
      )}
    </section>
  );
}
