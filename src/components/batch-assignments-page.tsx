"use client";

import { useEffect, useMemo, useState } from "react";
import { request } from "@/lib/client/request";

type Attendant = { user_id: string; role: string; created_at: string; profiles?: { full_name: string | null } | null };
type ActiveBatch = { id: string; batch_code: string };
type Assignment = { user_id: string; batch_id: string };

async function loadAllAttendants(farmId: string, signal: AbortSignal) {
  const attendants: Attendant[] = [];
  let page = 1;
  let hasMore = true;
  while (hasMore) {
    const result = await request<{
      data: Attendant[];
      pagination: { hasMore: boolean };
    }>(`/api/farms/${encodeURIComponent(farmId)}/members?page=${page}&pageSize=100`, { signal });
    attendants.push(...result.data.filter((member) => member.role === "attendant"));
    hasMore = result.pagination.hasMore;
    page += 1;
  }
  return attendants;
}

export function BatchAssignmentsPage({
  farmId,
  focusedBatchId = "",
  onBack,
}: {
  farmId: string;
  focusedBatchId?: string;
  onBack: () => void;
}) {
  const [attendants, setAttendants] = useState<Attendant[]>([]);
  const [batches, setBatches] = useState<ActiveBatch[]>([]);
  const [savedAssignments, setSavedAssignments] = useState<Record<string, string[]>>({});
  const [selectedAttendantId, setSelectedAttendantId] = useState("");
  const [selectedBatchIds, setSelectedBatchIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    Promise.all([
      loadAllAttendants(farmId, controller.signal),
      request<{ data: { assignments: Assignment[]; batches: ActiveBatch[] } }>(
        `/api/farms/${encodeURIComponent(farmId)}/batch-assignments`,
        { signal: controller.signal },
      ),
    ]).then(([nextAttendants, result]) => {
      if (!active) return;
      const grouped = result.data.assignments.reduce<Record<string, string[]>>((all, assignment) => {
        all[assignment.user_id] = [...(all[assignment.user_id] ?? []), assignment.batch_id];
        return all;
      }, {});
      setAttendants(nextAttendants);
      setBatches(result.data.batches);
      setSavedAssignments(grouped);
      const firstId = nextAttendants[0]?.user_id ?? "";
      setSelectedAttendantId(firstId);
      setSelectedBatchIds(grouped[firstId] ?? []);
    }).catch((loadError: unknown) => {
      if (!active || (loadError instanceof DOMException && loadError.name === "AbortError")) return;
      setError(loadError instanceof Error ? loadError.message : "Could not load batch assignments.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [farmId]);

  const selectedAttendant = attendants.find((member) => member.user_id === selectedAttendantId);
  const dirty = useMemo(() => {
    const saved = [...(savedAssignments[selectedAttendantId] ?? [])].sort();
    const selected = [...selectedBatchIds].sort();
    return saved.length !== selected.length || saved.some((id, index) => id !== selected[index]);
  }, [savedAssignments, selectedAttendantId, selectedBatchIds]);

  function selectAttendant(userId: string) {
    setSelectedAttendantId(userId);
    setSelectedBatchIds(savedAssignments[userId] ?? []);
    setNotice("");
    setError("");
  }

  function toggleBatch(batchId: string) {
    setSelectedBatchIds((current) => current.includes(batchId)
      ? current.filter((id) => id !== batchId)
      : [...current, batchId]);
    setNotice("");
  }

  async function saveAssignments() {
    if (!selectedAttendantId) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await request(`/api/farms/${encodeURIComponent(farmId)}/batch-assignments`, {
        method: "PUT",
        body: JSON.stringify({ userId: selectedAttendantId, batchIds: selectedBatchIds }),
      });
      setSavedAssignments((current) => ({ ...current, [selectedAttendantId]: [...selectedBatchIds] }));
      setNotice("Batch access saved for this attendant.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not save batch assignments.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="assignment-page">
      <header className="page-heading assignment-page-heading">
        <div>
          <p className="eyebrow">OWNER CONTROLS</p>
          <h1>Batch assignments</h1>
          <p className="page-subtitle">Choose which active flocks each attendant can access.</p>
        </div>
        <button className="button button-quiet" type="button" onClick={onBack}>Back to team</button>
      </header>

      <div className="assignment-scope-note">
        <span aria-hidden="true">i</span>
        <p>Changes apply to the selected attendant only. Other attendants keep their own batch access.</p>
      </div>

      {error && <div className="notice error-notice" role="alert">{error}</div>}
      {notice && <div className="notice success-notice" role="status">{notice}</div>}
      {loading ? (
        <div className="loading-card assignment-loading" role="status">Loading attendants and active batches…</div>
      ) : !attendants.length ? (
        <section className="content-card assignment-empty">
          <h2>No attendants to assign</h2>
          <p>Add a staff member with the Attendant role, then return here to grant batch access.</p>
          <button className="button button-primary" type="button" onClick={onBack}>Return to team</button>
        </section>
      ) : (
        <div className="assignment-workspace">
          <aside className="content-card assignment-attendant-panel" aria-label="Choose an attendant">
            <div className="assignment-panel-heading">
              <div><p className="eyebrow">TEAM</p><h2>Attendants</h2></div>
              <span>{attendants.length}</span>
            </div>
            <div className="assignment-attendant-list">
              {attendants.map((attendant, index) => {
                const active = attendant.user_id === selectedAttendantId;
                const assignedCount = savedAssignments[attendant.user_id]?.length ?? 0;
                return (
                  <button
                    className={`assignment-attendant ${active ? "selected" : ""}`}
                    key={attendant.user_id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => selectAttendant(attendant.user_id)}
                  >
                    <span className="assignment-avatar">{index + 1}</span>
                    <span className="assignment-attendant-copy">
                      <strong>{attendant.profiles?.full_name || `Attendant ${attendant.user_id.slice(0, 8)}`}</strong>
                      <small>{assignedCount} {assignedCount === 1 ? "batch" : "batches"} assigned</small>
                    </span>
                    <span className="assignment-attendant-arrow" aria-hidden="true">›</span>
                  </button>
                );
              })}
            </div>
          </aside>

          <section className="content-card assignment-editor">
            <div className="assignment-editor-heading">
              <div>
                <p className="eyebrow">INDIVIDUAL ACCESS</p>
                <h2>Assign batches</h2>
                <p>Choose the running batches {selectedAttendant ? `for ${selectedAttendant.profiles?.full_name || `attendant ${selectedAttendant.user_id.slice(0, 8)}`}` : "for this attendant"}.</p>
              </div>
              <span className="assignment-selection-count">{selectedBatchIds.length} selected</span>
            </div>

            {batches.length ? (
              <div className="assignment-batch-list">
                {batches.map((batch) => {
                  const checked = selectedBatchIds.includes(batch.id);
                  return (
                    <label className={`assignment-batch-option ${checked ? "selected" : ""} ${focusedBatchId === batch.id ? "focused" : ""}`} key={batch.id}>
                      <input type="checkbox" checked={checked} onChange={() => toggleBatch(batch.id)} />
                      <span className="assignment-batch-mark" aria-hidden="true">{checked ? "✓" : ""}</span>
                      <span className="assignment-batch-copy"><strong>{batch.batch_code}</strong><small>{focusedBatchId === batch.id ? "Selected from batch details" : "Active batch"}</small></span>
                      <span className={`assignment-batch-state ${checked ? "assigned" : "unassigned"}`}>{checked ? "Assigned" : "Not assigned"}</span>
                    </label>
                  );
                })}
              </div>
            ) : (
              <div className="assignment-no-batches"><strong>No active batches</strong><span>Create a running batch before assigning access.</span></div>
            )}

            <footer className="assignment-editor-footer">
              <span>{dirty ? "Unsaved changes" : "Assignments are up to date"}</span>
              <button className="button button-primary" type="button" onClick={() => void saveAssignments()} disabled={saving || !dirty || !batches.length}>
                {saving ? "Saving…" : "Save assignments"}
              </button>
            </footer>
          </section>
        </div>
      )}
    </div>
  );
}
