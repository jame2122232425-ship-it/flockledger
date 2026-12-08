"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { request } from "@/lib/client/request";

type MonitoringSettings = {
  effectiveFrom: string;
  deadlineLocal: string;
  gracePeriodMinutes: number;
  escalationLocal: string;
};

type MonitoringItem = {
  batchId: string;
  batchCode: string;
  batchType: "Broiler" | "Kienyeji";
  house: string | null;
  recordDate: string;
  status: "due" | "overdue" | "submitted" | "not_applicable";
  dueAt: string;
  overdueAt: string | null;
  firstReminderSent: boolean;
  managerEscalationSent: boolean;
  assignedAttendants: { userId: string; name: string }[];
};

type MonitoringResponse = {
  timezone: string;
  today: string;
  settings: MonitoringSettings;
  pendingSettings: MonitoringSettings | null;
  items: MonitoringItem[];
};

type Props = {
  farmId: string;
  refreshVersion: number;
  canManageSettings: boolean;
  canRecord: boolean;
  onRecord: (batchId: string, recordDate: string) => void;
};

function dateLabel(value: string) {
  return new Intl.DateTimeFormat("en-KE", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${value}T00:00:00Z`));
}

function dateTimeLabel(value: string, timezone: string) {
  return new Intl.DateTimeFormat("en-KE", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: timezone,
  }).format(new Date(value));
}

export function DailyMonitoringPanel({
  farmId,
  refreshVersion,
  canManageSettings,
  canRecord,
  onRecord,
}: Props) {
  const [payload, setPayload] = useState<MonitoringResponse | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [deadlineLocal, setDeadlineLocal] = useState("18:00");
  const [gracePeriodMinutes, setGracePeriodMinutes] = useState(60);
  const [escalationLocal, setEscalationLocal] = useState("09:00");

  const load = useCallback(async () => {
    if (!farmId) return;
    setLoading(true);
    try {
      const response = await request<{ data: MonitoringResponse }>(
        `/api/daily-record-monitoring?farmId=${encodeURIComponent(farmId)}&days=7`,
      );
      setPayload(response.data);
      setError("");
      const settings = response.data.pendingSettings ?? response.data.settings;
      if (settings) {
        setDeadlineLocal(settings.deadlineLocal);
        setGracePeriodMinutes(settings.gracePeriodMinutes);
        setEscalationLocal(settings.escalationLocal);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load daily monitoring.");
    } finally {
      setLoading(false);
    }
  }, [farmId]);

  useEffect(() => {
    const refresh = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(refresh);
  }, [load, refreshVersion]);

  const todayItems = useMemo(
    () => payload?.items.filter((item) => item.recordDate === payload.today && item.status !== "not_applicable") ?? [],
    [payload],
  );
  const submittedToday = todayItems.filter((item) => item.status === "submitted").length;
  const overdueToday = todayItems.filter((item) => item.status === "overdue").length;
  const missingToday = todayItems.length - submittedToday;

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setNotice("");
    try {
      await request("/api/daily-record-monitoring", {
        method: "PATCH",
        body: JSON.stringify({ farmId, deadlineLocal, gracePeriodMinutes, escalationLocal }),
      });
      setNotice("Settings saved. They take effect on the next farm-local day.");
      await load();
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "Could not save monitoring settings.");
    } finally {
      setSaving(false);
    }
  }

  const timezone = payload?.timezone ?? "UTC";

  return (
    <section className="daily-monitoring-panel content-card" aria-labelledby="daily-monitoring-title">
      <div className="daily-monitoring-header">
        <div>
          <p className="eyebrow">RECORD COMPLETENESS</p>
          <h2 id="daily-monitoring-title">Daily flock checks</h2>
          <p className="daily-monitoring-subtitle">
            {payload ? `Farm time: ${timezone} · Today: ${dateLabel(payload.today)}` : "Track expected daily records across active batches."}
          </p>
        </div>
        <button className="button button-quiet" type="button" onClick={() => void load()} disabled={loading}>
          {loading ? "Refreshing…" : "Refresh"}
        </button>
      </div>

      {error && <p className="notice error-notice" role="alert">{error}</p>}
      {!error && loading && !payload && <p className="daily-monitoring-empty">Loading daily record status…</p>}
      {!error && payload && (
        <>
          <div className="daily-monitoring-metrics" aria-label="Today's record completeness">
            <article><span>Expected today</span><strong>{todayItems.length}</strong></article>
            <article><span>Submitted</span><strong>{submittedToday}</strong></article>
            <article><span>Missing</span><strong>{missingToday}</strong></article>
            <article><span>Overdue</span><strong>{overdueToday}</strong></article>
          </div>

          <div className="daily-monitoring-list-heading">
            <div><h3>{canManageSettings ? "Batch record status" : "Your assigned batches"}</h3><p>Showing the last seven farm-local days.</p></div>
            <span>{payload.items.length} entries</span>
          </div>
          {payload.items.length === 0 ? (
            <p className="daily-monitoring-empty">No running batches require a daily record yet.</p>
          ) : (
            <div className="daily-monitoring-table-wrap">
              <table className="daily-monitoring-table">
                <thead><tr><th>Batch</th><th>Record date</th><th>Status</th><th>Assigned attendants</th><th>Reminders</th><th></th></tr></thead>
                <tbody>
                  {payload.items.map((item) => (
                    <tr key={`${item.batchId}:${item.recordDate}`}>
                      <td><strong>{item.batchCode}</strong><small>{item.batchType}{item.house ? ` · ${item.house}` : ""}</small></td>
                      <td>{dateLabel(item.recordDate)}</td>
                      <td>
                        <span className={`daily-monitoring-status ${item.status === "submitted" && item.overdueAt ? "late" : item.status}`}>
                          {item.status === "submitted" && item.overdueAt ? "Submitted late" : item.status.replaceAll("_", " ")}
                        </span>
                        {item.status === "overdue" && item.overdueAt && <small className="daily-monitoring-time">Overdue since {dateTimeLabel(item.overdueAt, timezone)}</small>}
                      </td>
                      <td>{item.assignedAttendants.length ? item.assignedAttendants.map((person) => person.name).join(", ") : "Unassigned"}</td>
                      <td className="daily-monitoring-reminders">
                        {item.firstReminderSent ? <span>Attendant reminder sent</span> : null}
                        {item.managerEscalationSent ? <span>Manager escalation sent</span> : null}
                        {!item.firstReminderSent && !item.managerEscalationSent && "—"}
                      </td>
                      <td>{canRecord && item.status !== "submitted" && item.status !== "not_applicable" && (
                        <button className="button button-quiet daily-monitoring-record-button" type="button" onClick={() => onRecord(item.batchId, item.recordDate)}>
                          Record now
                        </button>
                      )}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {canManageSettings && (
            <details className="daily-monitoring-settings" open={false}>
              <summary>Reminder schedule</summary>
              <p className="daily-monitoring-settings-copy">
                Assigned attendants are notified when the deadline passes and again 5 minutes before the grace period ends. Managers are escalated the following day if the record is still missing. Changes apply the next farm-local day.
              </p>
              <form className="daily-monitoring-settings-form" onSubmit={saveSettings}>
                <label>Submission deadline <input type="time" value={deadlineLocal} onChange={(event) => setDeadlineLocal(event.target.value)} required /></label>
                <label>Grace period <select value={gracePeriodMinutes} onChange={(event) => setGracePeriodMinutes(Number(event.target.value))}>
                  <option value={0}>No grace</option><option value={30}>30 minutes</option><option value={60}>60 minutes</option><option value={90}>90 minutes</option><option value={120}>2 hours</option>
                </select></label>
                <label>Next-day manager escalation <input type="time" value={escalationLocal} onChange={(event) => setEscalationLocal(event.target.value)} required /></label>
                <button className="button button-primary" type="submit" disabled={saving}>{saving ? "Saving…" : "Save schedule"}</button>
              </form>
              {(notice || payload.pendingSettings) && <p className="daily-monitoring-settings-notice" role="status">{notice || `A schedule is already set to take effect ${dateLabel(payload.pendingSettings!.effectiveFrom)}.`}</p>}
            </details>
          )}
        </>
      )}
    </section>
  );
}
