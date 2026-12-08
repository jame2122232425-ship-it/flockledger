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
  onOpen: (notification: FarmNotification) => Promise<void>;
}) {
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  const [selectedNotificationId, setSelectedNotificationId] = useState("");
  const selectedNotification = items.find((item) => item.id === selectedNotificationId);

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
        {selectedNotification ? (
          <article className="notification-detail content-card">
            <button
              className="button button-quiet notification-detail-back"
              type="button"
              onClick={() => setSelectedNotificationId("")}
            >
              Back to notifications
            </button>
            <div className="notification-detail-heading">
              <span className={`notification-type-icon ${selectedNotification.notification_type}`}>
                <Icon name={selectedNotification.notification_type === "finance" ? "cash" : selectedNotification.notification_type === "inventory" ? "feed" : selectedNotification.notification_type === "health" ? "health" : selectedNotification.notification_type === "batch" || selectedNotification.notification_type === "assignment" ? "batch" : "daily"} />
              </span>
              <div>
                <span className="notification-detail-type">{notificationLabels[selectedNotification.notification_type]}</span>
                <h2>{selectedNotification.title}</h2>
                <time dateTime={selectedNotification.created_at}>
                  {formatNotificationTime(selectedNotification.created_at, selectedNotification.details?.timezone)}
                </time>
              </div>
            </div>
            <p className="notification-detail-message">{selectedNotification.message}</p>
            {selectedNotification.details?.kind === "late_daily_record" && (
              <section className="notification-detail-facts" aria-label="Late daily record details">
                <h3>Record details</h3>
                <dl>
                  <DetailRow label="Batch" value={batchLabel(selectedNotification)} />
                  <DetailRow label="Record date" value={formatRecordDate(selectedNotification.details.recordDate)} />
                  <DetailRow label="Recorded by" value={selectedNotification.details.recordedBy ?? selectedNotification.details.recordedByUserId} />
                  <DetailRow label="Submitted" value={formatNotificationTime(selectedNotification.details.submittedAt, selectedNotification.details.timezone)} />
                  <DetailRow label="Deadline" value={formatNotificationTime(selectedNotification.details.dueAt, selectedNotification.details.timezone)} />
                  <DetailRow label="Grace period ends" value={formatNotificationTime(selectedNotification.details.graceEndsAt, selectedNotification.details.timezone)} />
                </dl>
              </section>
            )}
            {selectedNotification.details?.kind === "daily_record_reminder" && (
              <section className="notification-detail-facts" aria-label="Daily record reminder details">
                <h3>Record details</h3>
                <dl>
                  <DetailRow label="Batch" value={batchLabel(selectedNotification)} />
                  <DetailRow label="Record date" value={formatRecordDate(selectedNotification.details.recordDate)} />
                  <DetailRow label="Deadline" value={formatNotificationTime(selectedNotification.details.dueAt, selectedNotification.details.timezone)} />
                  <DetailRow label="Grace period ends" value={formatNotificationTime(selectedNotification.details.graceEndsAt, selectedNotification.details.timezone)} />
                </dl>
              </section>
            )}
            <a className="button button-secondary notification-detail-link" href={selectedNotification.href}>
              Open related records
            </a>
          </article>
        ) : (
          <div className="notification-list" aria-live="polite">
            {items.map((item) => (
              <article key={item.id} className={`notification-card ${item.read_at ? "read" : "unread"}`}>
                <button
                  className="notification-open"
                  type="button"
                  onClick={() => {
                    setSelectedNotificationId(item.id);
                    void runAction(() => onOpen(item));
                  }}
                  aria-label={`Open ${item.title}`}
                  disabled={busy}
                >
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
        )}
        </>
      )}
    </section>
  );
}

function DetailRow({ label, value }: { label: string; value?: string | null }) {
  if (!value) return null;
  return <div><dt>{label}</dt><dd>{value}</dd></div>;
}

function batchLabel(notification: FarmNotification) {
  const details = notification.details;
  if (!details?.batchCode) return undefined;
  return [
    details.batchCode,
    details.batchType,
    details.house,
  ].filter(Boolean).join(" · ");
}

function formatRecordDate(value?: string) {
  if (!value) return undefined;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-KE", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function formatNotificationTime(value?: string, timezone?: string) {
  if (!value) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-KE", {
    dateStyle: "medium",
    timeStyle: "short",
    ...(timezone ? { timeZone: timezone } : {}),
  }).format(date);
}
