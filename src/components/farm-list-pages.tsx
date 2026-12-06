"use client";

import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@/components/app-icon";
import { PaginationControls } from "@/components/pagination-controls";
import { request } from "@/lib/client/request";
import { formatKes, formatNumber, shortDate, todayInNairobi } from "@/lib/format";
import type { PageMetadata } from "@/lib/api/pagination";
import type {
  Batch,
  BatchDetail,
  DailyRecord,
  DashboardPayload,
} from "@/lib/farm/types";

function EmptyState({
  title,
  detail,
  action,
  onClick,
}: {
  title: string;
  detail: string;
  action?: string;
  onClick?: () => void;
}) {
  return (
    <div className="empty-state">
      <span className="empty-illustration"><Icon name="bird" /></span>
      <strong>{title}</strong>
      <p>{detail}</p>
      {action && onClick && (
        <button className="text-button" type="button" onClick={onClick}>
          {action} <span aria-hidden="true">→</span>
        </button>
      )}
    </div>
  );
}

function RecordDetailPage({
  eyebrow,
  title,
  subtitle,
  onBack,
  variant,
  children,
}: {
  eyebrow: string;
  title: string;
  subtitle: string;
  onBack: () => void;
  variant?: "batch";
  children: ReactNode;
}) {
  return (
    <>
      <div className={`page-heading record-detail-heading ${variant ? `record-detail-${variant}-heading` : ""}`}>
        <div>
          <p className="eyebrow">{eyebrow}</p>
          <h1>{title}</h1>
          <p className="page-subtitle">{subtitle}</p>
        </div>
        <button className="button button-quiet" type="button" onClick={onBack}>Back to list</button>
      </div>
      <section className={`content-card record-detail-card ${variant ? `record-detail-${variant}-card` : ""}`}>{children}</section>
    </>
  );
}

function DetailSection({
  title,
  className = "",
  children,
}: {
  title: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`record-detail-section ${className}`}>
      <h2>{title}</h2>
      <dl className="record-detail-grid">{children}</dl>
    </section>
  );
}

function DetailField({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value || "—"}</dd>
    </div>
  );
}

export function BatchesPage({
  farmId,
  initialDashboard,
  loading,
  canCreate,
  canViewFinance = true,
  canEdit = false,
  canClose = false,
  onViewRecords,
  onAssignStaff,
  onAdd,
}: {
  farmId: string;
  initialDashboard: DashboardPayload | null;
  loading: boolean;
  canCreate: boolean;
  canViewFinance?: boolean;
  canEdit?: boolean;
  canClose?: boolean;
  onViewRecords?: (batchId: string) => void;
  onAssignStaff?: (batchId: string) => void;
  onAdd: () => void;
}) {
  const [filter, setFilter] = useState<"all" | "running" | "closed">("all");
  const [page, setPage] = useState(1);
  const [selectedBatch, setSelectedBatch] = useState<Batch | null>(null);
  const [batchDetail, setBatchDetail] = useState<{
    batchId: string;
    data?: BatchDetail;
    error?: string;
  } | null>(null);
  const [loaded, setLoaded] = useState<{ key: string; data: DashboardPayload } | null>(null);
  const [loadError, setLoadError] = useState<{ key: string; message: string } | null>(null);
  const [closeBusy, setCloseBusy] = useState(false);
  const [closeError, setCloseError] = useState("");
  const [editingDetails, setEditingDetails] = useState(false);
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState("");
  const [editNotice, setEditNotice] = useState("");
  const [focusCloseout, setFocusCloseout] = useState(false);
  const [openMenuBatchId, setOpenMenuBatchId] = useState("");
  const [menuPosition, setMenuPosition] = useState<{ top: number; left: number } | null>(null);
  const closeoutRef = useRef<HTMLElement>(null);
  const actionMenuRef = useRef<HTMLDivElement>(null);
  const initialDashboardUsed = useRef(false);
  const pageKey = `${filter}:${page}`;
  const payload = loaded?.key === pageKey
    ? loaded.data
    : filter === "all" && page === 1
      ? initialDashboard
      : null;
  const visible = payload?.data ?? [];
  const pageLoading = !payload && loadError?.key !== pageKey;
  const error = !payload && loadError?.key === pageKey ? loadError.message : "";

  useEffect(() => {
    if (!farmId) return;
    if (filter === "all" && page === 1 && loading) return;
    if (filter === "all" && page === 1 && initialDashboard && !initialDashboardUsed.current) {
      initialDashboardUsed.current = true;
      return;
    }
    let active = true;
    const controller = new AbortController();
    const params = new URLSearchParams({
      farmId,
      page: String(page),
      pageSize: "25",
    });
    if (filter !== "all") params.set("status", filter);
    request<DashboardPayload>(`/api/dashboard?${params.toString()}`, {
      signal: controller.signal,
    }).then((data) => {
      if (active) setLoaded({ key: pageKey, data });
    }).catch((loadError: unknown) => {
      if (active) {
        setLoadError({
          key: pageKey,
          message: loadError instanceof Error ? loadError.message : "Could not load batches.",
        });
      }
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [farmId, filter, initialDashboard, loading, page, pageKey]);

  useEffect(() => {
    if (!selectedBatch) return;
    let active = true;
    const controller = new AbortController();
    const params = new URLSearchParams({ farmId });
    request<{ data: BatchDetail }>(
      `/api/batches/${encodeURIComponent(selectedBatch.batch_id)}?${params.toString()}`,
      { signal: controller.signal },
    ).then((result) => {
      if (active) setBatchDetail({ batchId: selectedBatch.batch_id, data: result.data });
    }).catch((loadError: unknown) => {
      if (active) {
        setBatchDetail({
          batchId: selectedBatch.batch_id,
          error: loadError instanceof Error ? loadError.message : "Could not load batch details.",
        });
      }
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [farmId, selectedBatch]);

  useEffect(() => {
    if (!focusCloseout || !batchDetail?.data || batchDetail.batchId !== selectedBatch?.batch_id) return;
    closeoutRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [batchDetail, focusCloseout, selectedBatch]);

  useEffect(() => {
    if (!openMenuBatchId) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenMenuBatchId("");
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [openMenuBatchId]);

  function selectFilter(nextFilter: "all" | "running" | "closed") {
    setPage(1);
    setFilter(nextFilter);
  }

  function openBatch(batch: Batch, intent: "view" | "edit" | "close" = "view") {
    setBatchDetail(null);
    setSelectedBatch(batch);
    setEditingDetails(intent === "edit");
    setFocusCloseout(intent === "close");
    setEditError("");
    setEditNotice("");
    setCloseError("");
  }

  function renderBatchActions(batch: Batch) {
    const menuActions = [
      { label: "View details", onSelect: () => openBatch(batch) },
      ...(onViewRecords ? [{ label: "View daily records", onSelect: () => onViewRecords(batch.batch_id) }] : []),
      ...(onAssignStaff && batch.status === "running" ? [{ label: "Assign staff", onSelect: () => onAssignStaff(batch.batch_id) }] : []),
      ...(canEdit && batch.status === "running" ? [{ label: "Edit details", onSelect: () => openBatch(batch, "edit") }] : []),
      ...(canClose && batch.status === "running" ? [{ label: "Close batch", onSelect: () => openBatch(batch, "close") }] : []),
    ];
    return (
      <span className="batch-row-actions">
        <button
          type="button"
          className="batch-row-actions-trigger"
          aria-label={`Actions for ${batch.batch_code}`}
          aria-haspopup="true"
          aria-expanded={openMenuBatchId === batch.batch_id}
          title="Actions"
          onClick={(event) => {
            if (openMenuBatchId === batch.batch_id) {
              setOpenMenuBatchId("");
              return;
            }
            const rect = event.currentTarget.getBoundingClientRect();
            const width = 196;
            const height = menuActions.length * 43 + 12;
            const left = Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12));
            const below = rect.bottom + 8;
            const top = below + height <= window.innerHeight - 12
              ? below
              : Math.max(12, rect.top - height - 8);
            setMenuPosition({ top, left });
            setOpenMenuBatchId(batch.batch_id);
          }}
        ><span aria-hidden="true">⋮</span></button>
        {openMenuBatchId === batch.batch_id && menuPosition && createPortal(
          <>
            <button className="batch-menu-dismiss" type="button" aria-label="Close actions menu" onClick={() => setOpenMenuBatchId("")} />
            <div ref={actionMenuRef} className="batch-row-actions-menu" style={{ top: menuPosition.top, left: menuPosition.left }}>
              {menuActions.map((action) => (
                <button key={action.label} type="button" onClick={() => { setOpenMenuBatchId(""); action.onSelect(); }}>{action.label}</button>
              ))}
            </div>
          </>,
          document.body,
        )}
      </span>
    );
  }

  if (selectedBatch) {
    const details = batchDetail?.batchId === selectedBatch.batch_id ? batchDetail.data : undefined;
    const detailError = batchDetail?.batchId === selectedBatch.batch_id ? batchDetail.error : undefined;
    return (
      <RecordDetailPage
        eyebrow="FLOCK MANAGEMENT"
        title={selectedBatch.batch_code}
        subtitle={`${selectedBatch.batch_type}${details?.strain ? ` · ${details.strain}` : ""}${selectedBatch.house ? ` · ${selectedBatch.house}` : ""}`}
        onBack={() => setSelectedBatch(null)}
        variant="batch"
      >
        {detailError && <div className="notice error-notice" role="alert">{detailError}</div>}
        {closeError && <div className="notice error-notice" role="alert">{closeError}</div>}
        {editError && <div className="notice error-notice" role="alert">{editError}</div>}
        {editNotice && <div className="notice success-notice" role="status">{editNotice}</div>}
        {!details && !detailError && <div className="empty-inline" role="status">Loading batch details…</div>}
        <section className="batch-action-toolbar" aria-label="Batch actions">
          {onViewRecords && <button className="button button-secondary" type="button" onClick={() => onViewRecords(selectedBatch.batch_id)}>View daily records</button>}
          {onAssignStaff && selectedBatch.status === "running" && <button className="button button-secondary" type="button" onClick={() => onAssignStaff(selectedBatch.batch_id)}>Assign staff</button>}
          {canEdit && selectedBatch.status === "running" && <button className="button button-secondary" type="button" onClick={() => { setEditingDetails((open) => !open); setEditError(""); setEditNotice(""); }}>{editingDetails ? "Cancel edit" : "Edit details"}</button>}
          {selectedBatch.status === "closed" && <span className="batch-history-note">Closed batches remain available in the Closed list.</span>}
        </section>
        {editingDetails && canEdit && selectedBatch.status === "running" && (
          <section className="content-card batch-edit-card">
            <div className="card-heading"><div><p className="eyebrow">BATCH PROFILE</p><h2>Update batch details</h2><p>Adjust the breed, house, and source details. Placement counts and dates stay fixed after records are created.</p></div></div>
            <form className="form-stack" onSubmit={async (event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              setEditBusy(true);
              setEditError("");
              setEditNotice("");
              try {
                const result = await request<{ data: BatchDetail }>(`/api/batches/${encodeURIComponent(selectedBatch.batch_id)}`, {
                  method: "PATCH",
                  body: JSON.stringify({
                    farmId,
                    house: String(form.get("house") ?? "").trim() || null,
                    rearingSystem: String(form.get("rearingSystem") ?? "").trim() || null,
                    source: String(form.get("source") ?? "").trim() || null,
                    strain: String(form.get("strain") ?? "").trim() || null,
                    remarks: String(form.get("remarks") ?? "").trim() || null,
                  }),
                });
                setBatchDetail({ batchId: selectedBatch.batch_id, data: { ...details!, ...result.data } });
                setSelectedBatch({ ...selectedBatch, house: result.data.house });
                setEditingDetails(false);
                setEditNotice("Batch details updated.");
              } catch (saveError) {
                setEditError(saveError instanceof Error ? saveError.message : "Could not update batch details.");
              } finally {
                setEditBusy(false);
              }
            }}>
              <div className="form-grid">
                <label>House<input name="house" maxLength={64} defaultValue={details?.house ?? ""} /></label>
                <label>Rearing system<input name="rearingSystem" maxLength={64} defaultValue={details?.rearing_system ?? ""} /></label>
                <label>Source / supplier<input name="source" maxLength={128} defaultValue={details?.source ?? ""} /></label>
                <label>Breed<input name="strain" maxLength={128} defaultValue={details?.strain ?? ""} /></label>
                <label className="field-span">Notes<textarea name="remarks" rows={3} maxLength={2000} defaultValue={details?.remarks ?? ""} /></label>
              </div>
              <div className="dialog-actions"><button className="button button-quiet" type="button" onClick={() => setEditingDetails(false)}>Cancel</button><button className="button button-primary" type="submit" disabled={editBusy || !details}>{editBusy ? "Saving…" : "Save details"}</button></div>
            </form>
          </section>
        )}
        <DetailSection title="Batch information" className="batch-detail-section batch-detail-profile">
          <DetailField label="Status" value={(details ?? selectedBatch).status === "running" ? "Active" : "Closed"} />
          <DetailField label="Date placed" value={shortDate((details ?? selectedBatch).date_placed)} />
          <DetailField label="Date closed" value={details?.date_sold_out ? shortDate(details.date_sold_out) : "—"} />
          <DetailField label="House" value={details?.house ?? selectedBatch.house ?? "—"} />
          <DetailField label="House ID" value={details?.house_identifier ?? "—"} />
          <DetailField label="Rearing system" value={details?.rearing_system ?? "—"} />
          <DetailField label="Source" value={details?.source ?? "—"} />
          <DetailField label="Breed" value={details?.strain ?? "—"} />
          <DetailField label="Chicks ordered" value={details ? formatNumber(details.chicks_ordered) : "—"} />
          <DetailField label="Birds placed" value={formatNumber((details ?? selectedBatch).chicks_received)} />
          <DetailField label="Age" value={(details ?? selectedBatch).status === "running" ? `Day ${formatNumber((details ?? selectedBatch).age_days)}` : "Closed"} />
          <DetailField label="Notes" value={details?.remarks ?? "—"} />
        </DetailSection>
        <DetailSection title="Flock performance" className="batch-detail-section batch-detail-performance">
          <DetailField label="Deaths" value={formatNumber((details ?? selectedBatch).dead)} />
          <DetailField label="Culls" value={formatNumber((details ?? selectedBatch).culled)} />
          <DetailField label="Mortality" value={`${formatNumber((details ?? selectedBatch).mortality_percent, 1)}%`} />
          <DetailField label="Livability" value={details ? `${formatNumber(details.livability_percent, 1)}%` : "—"} />
          <DetailField label="Birds sold" value={formatNumber((details ?? selectedBatch).birds_sold)} />
          <DetailField label="Live weight sold" value={details ? `${formatNumber(details.live_weight_sold_kg, 2)} kg` : "—"} />
          <DetailField label="Average sold weight" value={details?.avg_live_weight_sold_kg == null ? "—" : `${formatNumber(details.avg_live_weight_sold_kg, 2)} kg`} />
          <DetailField label="Feed consumed" value={`${formatNumber((details ?? selectedBatch).feed_consumed_kg, 2)} kg`} />
          <DetailField label="Feed conversion ratio" value={(details ?? selectedBatch).fcr == null ? "—" : formatNumber((details ?? selectedBatch).fcr, 2)} />
          <DetailField label="EPEF" value={details?.epef == null ? "—" : formatNumber(details.epef, 1)} />
        </DetailSection>
        {canViewFinance && (
          <DetailSection title="Revenue" className="batch-detail-section batch-detail-finance">
            <DetailField label="Sales" value={formatKes((details ?? selectedBatch).revenue_kes)} />
            <DetailField label="Payments received" value={details ? formatKes(details.paid_kes) : "—"} />
            <DetailField label="Outstanding" value={formatKes((details ?? selectedBatch).outstanding_kes)} />
            <DetailField label="Total costs" value={details ? formatKes(details.total_cost_kes) : "—"} />
            <DetailField label="Profit" value={details ? formatKes(details.profit_kes) : "—"} />
          </DetailSection>
        )}
        {canClose && (details ?? selectedBatch).status === "running" && (
          <section ref={closeoutRef} className="record-detail-section batch-closeout-section">
            <div>
              <h2>Close this batch</h2>
              <p>Closing ends routine batch activity and keeps the flock history available for review.</p>
            </div>
            <form className="batch-closeout-form" onSubmit={async (event) => {
              event.preventDefault();
              const dateSoldOut = String(new FormData(event.currentTarget).get("dateSoldOut") ?? "");
              setCloseBusy(true);
              setCloseError("");
              try {
                await request(`/api/batches/${encodeURIComponent(selectedBatch.batch_id)}/close`, {
                  method: "POST",
                  body: JSON.stringify({ farmId, dateSoldOut }),
                });
                setSelectedBatch(null);
                setLoaded(null);
                setFilter("closed");
                setPage(1);
              } catch (closeSubmitError) {
                setCloseError(closeSubmitError instanceof Error ? closeSubmitError.message : "Could not close this batch.");
              } finally {
                setCloseBusy(false);
              }
            }}>
              <label>Close date<input name="dateSoldOut" type="date" min={selectedBatch.date_placed} defaultValue={todayInNairobi()} required /></label>
              <button className="button button-secondary" type="submit" disabled={closeBusy || !details}>{closeBusy ? "Closing…" : "Close batch"}</button>
            </form>
          </section>
        )}
      </RecordDetailPage>
    );
  }

  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">FLOCK MANAGEMENT</p>
          <h1>Your batches</h1>
          <p className="page-subtitle">Follow every flock from placement through closeout.</p>
        </div>
        {canCreate && <button className="button button-primary" type="button" onClick={onAdd}>New batch</button>}
      </div>
      <section className="content-card table-card">
        <div className="table-toolbar">
          <div className="filter-tabs" role="group" aria-label="Filter batches">
            {(["all", "running", "closed"] as const).map((item) => (
              <button
                key={item}
                type="button"
                className={filter === item ? "selected" : ""}
                onClick={() => selectFilter(item)}
              >
                {item === "all" ? "All batches" : item === "running" ? "Active" : "Closed"}
                <span>{payload?.batchCounts[item] ?? initialDashboard?.batchCounts[item] ?? 0}</span>
              </button>
            ))}
          </div>
          <span className="table-hint">{payload?.pagination.total ?? 0} batches</span>
        </div>
        {(loading && !initialDashboard) || pageLoading ? (
          <div className="empty-inline">Loading batches…</div>
        ) : error ? (
          <div className="notice error-notice" role="alert">{error}</div>
        ) : payload && visible.length ? (
          <>
            <div className="table-scroll desktop-table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Batch</th><th>Status</th><th>Placed</th><th>Birds placed</th>
                    <th>Age</th><th>Mortality</th><th>FCR</th><th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((batch: Batch) => (
                    <tr key={batch.batch_id}>
                      <td>
                        <span className="table-batch">
                          <span className={`table-batch-mark ${batch.batch_type === "Broiler" ? "broiler" : "kienyeji"}`}>
                            <Icon name="bird" />
                          </span>
                          <span>
                            <strong>{batch.batch_code}</strong>
                            <small>{batch.batch_type}{batch.house ? ` · ${batch.house}` : ""}</small>
                          </span>
                        </span>
                      </td>
                      <td><span className={`status-pill ${batch.status}`}>{batch.status === "running" ? "Active" : "Closed"}</span></td>
                      <td>{shortDate(batch.date_placed)}</td>
                      <td>{formatNumber(batch.chicks_received)}</td>
                      <td>{batch.status === "running" ? `Day ${formatNumber(batch.age_days)}` : "—"}</td>
                      <td>{formatNumber(batch.mortality_percent, 1)}%</td>
                      <td>{batch.fcr == null ? "—" : formatNumber(batch.fcr, 2)}</td>
                      <td>{renderBatchActions(batch)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mobile-list">
              {visible.map((batch: Batch) => (
                <article className="mobile-list-card" key={`mobile-${batch.batch_id}`}>
                  <div className="mobile-list-card-top">
                    <span className="table-batch">
                      <span className={`table-batch-mark ${batch.batch_type === "Broiler" ? "broiler" : "kienyeji"}`}>
                        <Icon name="bird" />
                      </span>
                      <span>
                        <strong>{batch.batch_code}</strong>
                        <small>{batch.batch_type}{batch.house ? ` · ${batch.house}` : ""}</small>
                      </span>
                    </span>
                    <span className={`status-pill ${batch.status}`}>{batch.status === "running" ? "Active" : "Closed"}</span>
                  </div>
                  <div className="mobile-list-values">
                    <span><small>Placed</small><strong>{shortDate(batch.date_placed)}</strong></span>
                    <span><small>Birds</small><strong>{formatNumber(batch.chicks_received)}</strong></span>
                    <span><small>Age</small><strong>{batch.status === "running" ? `Day ${formatNumber(batch.age_days)}` : "—"}</strong></span>
                    <span><small>Mortality</small><strong>{formatNumber(batch.mortality_percent, 1)}%</strong></span>
                    <span><small>FCR</small><strong>{batch.fcr == null ? "—" : formatNumber(batch.fcr, 2)}</strong></span>
                  </div>
                  <div className="mobile-list-actions">{renderBatchActions(batch)}</div>
                </article>
              ))}
            </div>
            <PaginationControls pagination={payload.pagination} onPageChange={setPage} />
          </>
        ) : (
          <EmptyState
            title={filter === "all" ? "No batches recorded" : `No ${filter} batches`}
            detail={canCreate
              ? "Create a batch record to begin tracking flock performance."
              : "Only farm owners and managers can create batches. Ask an owner to help you get started."}
            action={canCreate ? "Create a batch" : undefined}
            onClick={canCreate ? onAdd : undefined}
          />
        )}
      </section>
    </>
  );
}

export function DailyPage({
  farmId,
  batchNames,
  initialBatchId = "",
  refreshVersion,
  canRecord = false,
  onAdd,
}: {
  farmId: string;
  batchNames: Map<string, string>;
  initialBatchId?: string;
  refreshVersion: number;
  canRecord?: boolean;
  onAdd: () => void;
}) {
  const [page, setPage] = useState(1);
  const [batchFilterId, setBatchFilterId] = useState(initialBatchId);
  const [selectedRecord, setSelectedRecord] = useState<DailyRecord | null>(null);
  const [loadedPage, setLoadedPage] = useState<{
    key: string;
    records: DailyRecord[];
    pagination: PageMetadata;
  } | null>(null);
  const [loadError, setLoadError] = useState<{ key: string; message: string } | null>(null);
  const pageKey = `${farmId}:${batchFilterId}:${page}:${refreshVersion}`;
  const pagination: PageMetadata = loadedPage?.key === pageKey
    ? loadedPage.pagination
    : { page: 1, pageSize: 25, total: 0, pageCount: 0, hasMore: false };
  const records = loadedPage?.key === pageKey ? loadedPage.records : [];
  const loading = loadedPage?.key !== pageKey && loadError?.key !== pageKey;
  const error = loadError?.key === pageKey ? loadError.message : "";

  useEffect(() => {
    if (!farmId) return;
    let active = true;
    const controller = new AbortController();
    const params = new URLSearchParams({
      farmId,
      page: String(page),
      pageSize: "25",
    });
    if (batchFilterId) params.set("batchId", batchFilterId);
    request<{ data: DailyRecord[]; pagination: PageMetadata }>(
      `/api/daily-records?${params.toString()}`,
      { signal: controller.signal },
    ).then((result) => {
      if (!active) return;
      setLoadedPage({
        key: pageKey,
        records: result.data,
        pagination: result.pagination,
      });
    }).catch((loadError: unknown) => {
      if (!active) return;
      setLoadError({
        key: pageKey,
        message: loadError instanceof Error ? loadError.message : "Could not load daily records.",
      });
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [farmId, batchFilterId, page, pageKey, refreshVersion]);

  if (selectedRecord) {
    return (
      <RecordDetailPage
        eyebrow="DAILY FARM ROUTINE"
        title="Daily record"
        subtitle={`${shortDate(selectedRecord.record_date)} · ${batchNames.get(selectedRecord.batch_id) ?? "Batch"}`}
        onBack={() => setSelectedRecord(null)}
      >
        <DetailSection title="Flock activity">
          <DetailField label="Date" value={shortDate(selectedRecord.record_date)} />
          <DetailField label="Batch" value={batchNames.get(selectedRecord.batch_id) ?? "—"} />
          <DetailField label="Deaths" value={formatNumber(selectedRecord.dead)} />
          <DetailField label="Culls" value={formatNumber(selectedRecord.culled)} />
          <DetailField label="Recorded by" value={selectedRecord.initials ?? "—"} />
        </DetailSection>
        <DetailSection title="Feed and water">
          <DetailField label="Feed given" value={`${formatNumber(selectedRecord.feed_given_kg, 2)} kg`} />
          <DetailField label="Feed left" value={`${formatNumber(selectedRecord.feed_left_kg, 2)} kg`} />
          <DetailField label="Feed used" value={`${formatNumber(selectedRecord.feed_given_kg - selectedRecord.feed_left_kg, 2)} kg`} />
          <DetailField label="Water" value={`${formatNumber(selectedRecord.water_liters, 1)} L`} />
        </DetailSection>
        <DetailSection title="House conditions and notes">
          <DetailField label="Minimum temperature" value={selectedRecord.temp_min_c === null ? "—" : `${formatNumber(selectedRecord.temp_min_c, 1)} °C`} />
          <DetailField label="Maximum temperature" value={selectedRecord.temp_max_c === null ? "—" : `${formatNumber(selectedRecord.temp_max_c, 1)} °C`} />
          <DetailField label="Litter" value={selectedRecord.litter ?? "—"} />
          <DetailField label="Remarks" value={selectedRecord.remarks ?? "—"} />
        </DetailSection>
      </RecordDetailPage>
    );
  }

  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">DAILY FARM ROUTINE</p>
          <h1>Daily records</h1>
          <p className="page-subtitle">A clear history of feed, water, flock losses, and house conditions.</p>
        </div>
        {canRecord && <button className="button button-primary" type="button" onClick={onAdd}>Add daily record</button>}
      </div>
      <section className="content-card table-card">
        <div className="table-toolbar">
          <div>
            <h2 className="table-title">{batchFilterId ? `Activity · ${batchNames.get(batchFilterId) ?? "selected batch"}` : "Recent activity"}</h2>
            <p className="table-subtitle">{batchFilterId ? "Daily records for this batch" : "Most recent records across all batches"}</p>
          </div>
          <div className="table-toolbar-actions">
            <label className="batch-record-filter">Batch<select value={batchFilterId} onChange={(event) => { setBatchFilterId(event.target.value); setPage(1); }}><option value="">All batches</option>{[...batchNames].map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
            <span className="table-hint">{pagination.total} records</span>
          </div>
        </div>
        {error && <div className="notice error-notice" role="alert">{error}</div>}
        {loading ? (
          <div className="empty-inline">Loading daily records…</div>
        ) : records.length ? (
          <>
            <div className="table-scroll desktop-table-scroll">
              <table>
                <thead>
                  <tr><th>Date</th><th>Batch</th><th>Feed used</th><th>Water</th><th>Deaths</th><th>Culls</th><th>Initials</th><th>Actions</th></tr>
                </thead>
                <tbody>
                  {records.map((record) => (
                    <tr key={record.id}>
                      <td>{shortDate(record.record_date)}</td>
                      <td><strong>{batchNames.get(record.batch_id) ?? "—"}</strong></td>
                      <td>{formatNumber(record.feed_given_kg - record.feed_left_kg, 2)} kg</td>
                      <td>{formatNumber(record.water_liters, 1)} L</td>
                      <td>{formatNumber(record.dead)}</td>
                      <td>{formatNumber(record.culled)}</td>
                      <td>{record.initials || "—"}</td>
                      <td><button className="revenue-action-link" type="button" onClick={() => setSelectedRecord(record)}>Details</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mobile-list">
              {records.map((record) => (
                <article className="mobile-list-card" key={`mobile-${record.id}`}>
                  <div className="mobile-list-card-top">
                    <span>
                      <strong>{batchNames.get(record.batch_id) ?? "Daily record"}</strong>
                      <small>{shortDate(record.record_date)}</small>
                    </span>
                    <span className="mobile-list-initials">{record.initials || "—"}</span>
                  </div>
                  <div className="mobile-list-values">
                    <span><small>Feed used</small><strong>{formatNumber(record.feed_given_kg - record.feed_left_kg, 2)} kg</strong></span>
                    <span><small>Water</small><strong>{formatNumber(record.water_liters, 1)} L</strong></span>
                    <span><small>Deaths</small><strong>{formatNumber(record.dead)}</strong></span>
                    <span><small>Culls</small><strong>{formatNumber(record.culled)}</strong></span>
                  </div>
                  <div className="mobile-list-actions">
                    <button className="revenue-action-link primary" type="button" onClick={() => setSelectedRecord(record)}>View details →</button>
                  </div>
                </article>
              ))}
            </div>
            <PaginationControls pagination={pagination} onPageChange={setPage} />
          </>
        ) : (
          <EmptyState
            title="No daily records yet"
            detail="Start with today’s activity. Add feed use, water, and flock observations."
            action={canRecord ? "Add daily record" : undefined}
            onClick={canRecord ? onAdd : undefined}
          />
        )}
      </section>
    </>
  );
}
