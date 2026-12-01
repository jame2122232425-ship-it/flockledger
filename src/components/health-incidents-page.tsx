"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { request } from "@/lib/client/request";
import { shortDate, todayInNairobi } from "@/lib/format";
import type { FarmBatch } from "@/lib/farm/types";

type HealthIncident = {
  id: string;
  batch_id: string | null;
  incident_date: string;
  summary: string;
  observed_signs: string;
  birds_affected: number;
  immediate_actions: string | null;
  created_at: string;
};

type ClinicalRecord = {
  id: string;
  batch_id: string;
  record_date: string;
  record_type: "Vaccination" | "Treatment" | "Post-mortem";
  product_name: string | null;
  disease_reason: string | null;
  birds_affected: number | null;
  withdrawal_days: number | null;
  earliest_sale_date: string | null;
  remarks: string | null;
};

export function HealthIncidentsPage({
  farmId,
  batches,
  canReport,
  canRecordClinical,
}: {
  farmId: string;
  batches: FarmBatch[];
  canReport: boolean;
  canRecordClinical: boolean;
}) {
  const [incidents, setIncidents] = useState<HealthIncident[]>([]);
  const [clinicalRecords, setClinicalRecords] = useState<ClinicalRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [clinicalBusy, setClinicalBusy] = useState(false);
  const [clinicalError, setClinicalError] = useState("");
  const [clinicalNotice, setClinicalNotice] = useState("");

  const loadClinicalRecords = useCallback(async (signal?: AbortSignal) => {
    const params = new URLSearchParams({ farmId, page: "1", pageSize: "100" });
    const result = await request<{ data: ClinicalRecord[] }>(`/api/health-records?${params}`, { signal });
    if (!signal?.aborted) setClinicalRecords(result.data);
  }, [farmId]);

  const loadIncidents = useCallback(async (signal?: AbortSignal) => {
    const params = new URLSearchParams({ farmId, page: "1", pageSize: "100" });
    const result = await request<{ data: HealthIncident[] }>(
      `/api/health-incidents?${params.toString()}`,
      { signal },
    );
    if (!signal?.aborted) setIncidents(result.data);
  }, [farmId]);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => loadIncidents(controller.signal)).catch((loadError: unknown) => {
      if (controller.signal.aborted) return;
      setError(loadError instanceof Error ? loadError.message : "Could not load health incidents.");
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [loadIncidents]);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => loadClinicalRecords(controller.signal)).catch((loadError: unknown) => {
      if (controller.signal.aborted) return;
      setClinicalError(loadError instanceof Error ? loadError.message : "Could not load clinical records.");
    });
    return () => controller.abort();
  }, [loadClinicalRecords]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canReport) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await request("/api/health-incidents", {
        method: "POST",
        body: JSON.stringify({
          farmId,
          batchId: String(form.get("batchId") ?? "") || null,
          incidentDate: String(form.get("incidentDate") ?? ""),
          summary: String(form.get("summary") ?? ""),
          observedSigns: String(form.get("observedSigns") ?? ""),
          birdsAffected: Number(form.get("birdsAffected") ?? 0),
          immediateActions: String(form.get("immediateActions") ?? "").trim() || null,
        }),
      });
      formElement.reset();
      setNotice("Health incident reported.");
      await loadIncidents();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Could not report health incident.");
    } finally {
      setBusy(false);
    }
  }

  async function handleClinicalSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canRecordClinical) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const optionalNumber = (name: string) => {
      const value = String(form.get(name) ?? "").trim();
      return value ? Number(value) : null;
    };
    setClinicalBusy(true);
    setClinicalError("");
    setClinicalNotice("");
    try {
      await request("/api/health-records", {
        method: "POST",
        body: JSON.stringify({
          farmId,
          batchId: String(form.get("batchId") ?? ""),
          recordDate: String(form.get("recordDate") ?? ""),
          recordType: String(form.get("recordType") ?? ""),
          diseaseReason: String(form.get("diseaseReason") ?? "").trim() || null,
          productName: String(form.get("productName") ?? "").trim() || null,
          productDetails: String(form.get("productDetails") ?? "").trim() || null,
          vaccineBatchNumber: String(form.get("lotNumber") ?? "").trim() || null,
          productExpiryDate: String(form.get("productExpiryDate") ?? "") || null,
          doseRoute: String(form.get("doseRoute") ?? "").trim() || null,
          birdsAffected: optionalNumber("birdsAffected"),
          durationDays: optionalNumber("durationDays"),
          withdrawalDays: optionalNumber("withdrawalDays"),
          givenBy: String(form.get("givenBy") ?? "").trim() || null,
          remarks: String(form.get("remarks") ?? "").trim() || null,
        }),
      });
      formElement.reset();
      setClinicalNotice("Clinical record saved. Confirm product instructions and any sale restrictions before dispatch.");
      await loadClinicalRecords();
    } catch (submitError) {
      setClinicalError(submitError instanceof Error ? submitError.message : "Could not save clinical record.");
    } finally {
      setClinicalBusy(false);
    }
  }

  return (
    <div className="health-incidents-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">FLOCK HEALTH</p>
          <h1>Health incidents</h1>
          <p className="page-subtitle">Coordinate observations and response without editing clinical records.</p>
        </div>
      </div>
      {notice && <div className="notice success-notice" role="status">{notice}</div>}
      {error && <div className="notice error-notice" role="alert">{error}</div>}
      {canReport && (
        <section className="content-card health-incident-form-card">
          <div className="card-heading"><div><p className="eyebrow">INCIDENT REPORT</p><h2>Record an observation</h2></div></div>
          <form className="form-stack" onSubmit={handleSubmit}>
            <div className="form-grid">
              <label>Incident date<input name="incidentDate" type="date" defaultValue={todayInNairobi()} required /></label>
              <label>Related batch<select name="batchId" defaultValue=""><option value="">Farm-wide</option>{batches.map((batch) => <option key={batch.id} value={batch.id}>{batch.batch_code}</option>)}</select></label>
              <label className="field-span">Summary<input name="summary" maxLength={255} required placeholder="Short, factual summary" /></label>
              <label className="field-span">Observed signs<textarea name="observedSigns" maxLength={4000} required rows={3} /></label>
              <label>Birds affected<input name="birdsAffected" type="number" min="0" step="1" defaultValue="0" required /></label>
              <label className="field-span">Immediate coordination or action<textarea name="immediateActions" maxLength={4000} rows={2} /></label>
            </div>
            <div><button className="button button-primary" type="submit" disabled={busy}>{busy ? "Submitting…" : "Report incident"}</button></div>
          </form>
        </section>
      )}
      {!canReport && (
        <div className="notice">You can review incidents but cannot submit reports with your current farm permissions.</div>
      )}
      <section className="content-card health-incident-list">
        <div className="card-heading"><div><p className="eyebrow">CLINICAL HISTORY</p><h2>Vaccinations, treatments & post-mortems</h2></div></div>
        <p className="page-subtitle">Record only product and veterinary guidance that has been confirmed for this flock. Treatments require the product withdrawal period.</p>
        {clinicalNotice && <div className="notice success-notice" role="status">{clinicalNotice}</div>}
        {clinicalError && <div className="notice error-notice" role="alert">{clinicalError}</div>}
        {canRecordClinical && (
          <form className="form-stack health-clinical-form" onSubmit={handleClinicalSubmit}>
            <div className="form-grid">
              <label>Record type<select name="recordType" defaultValue="Vaccination"><option>Vaccination</option><option>Treatment</option><option>Post-mortem</option></select></label>
              <label>Batch<select name="batchId" required defaultValue=""><option value="" disabled>Select a batch</option>{batches.map((batch) => <option key={batch.id} value={batch.id}>{batch.batch_code} · {batch.batch_type}</option>)}</select></label>
              <label>Date<input name="recordDate" type="date" defaultValue={todayInNairobi()} required /></label>
              <label>Product / vaccine<input name="productName" maxLength={128} /></label>
              <label>Reason or disease<input name="diseaseReason" maxLength={128} /></label>
              <label>Strength / details<input name="productDetails" maxLength={128} /></label>
              <label>Product lot number<input name="lotNumber" maxLength={128} /><small className="form-field-help">The code printed on the medicine or vaccine package that identifies its manufacturing batch.</small></label>
              <label>Product expiry<input name="productExpiryDate" type="date" /></label>
              <label>Dose and route<input name="doseRoute" maxLength={128} placeholder="As prescribed or on the label" /></label>
              <label>Birds affected<input name="birdsAffected" type="number" min="0" step="1" /></label>
              <label>Duration (days)<input name="durationDays" type="number" min="0" step="1" /></label>
              <label>Withdrawal (days)<input name="withdrawalDays" type="number" min="0" step="1" /></label>
              <label>Given / recorded by<input name="givenBy" maxLength={128} /></label>
              <label className="field-span">Notes<textarea name="remarks" rows={2} maxLength={2000} /></label>
            </div>
            <div><button className="button button-primary" type="submit" disabled={clinicalBusy || batches.length === 0}>{clinicalBusy ? "Saving…" : "Save clinical record"}</button></div>
          </form>
        )}
        {!canRecordClinical && <p className="notice">You can review clinical history but cannot add clinical records with your current farm permissions.</p>}
        {clinicalRecords.length ? (
          <div className="health-incident-items">
            {clinicalRecords.map((record) => (
              <article className="health-incident-item" key={record.id}>
                <div className="health-incident-meta">
                  <strong>{record.record_type}{record.product_name ? ` · ${record.product_name}` : ""}</strong>
                  <span>{shortDate(record.record_date)} · {batches.find((batch) => batch.id === record.batch_id)?.batch_code ?? "Batch"}</span>
                </div>
                <p>{record.disease_reason || "No reason recorded"}{record.birds_affected == null ? "" : ` · ${record.birds_affected} birds affected`}</p>
                {record.record_type === "Treatment" && <small>Withdrawal: {record.withdrawal_days ?? "not recorded"} days · earliest sale date: {record.earliest_sale_date ? shortDate(record.earliest_sale_date) : "not calculated"}</small>}
                {record.remarks && <p>{record.remarks}</p>}
              </article>
            ))}
          </div>
        ) : <div className="empty-inline">No clinical records have been recorded for this farm.</div>}
      </section>
      <section className="content-card health-incident-list">
        <div className="card-heading"><div><p className="eyebrow">FARM RECORD</p><h2>Recent incidents</h2></div></div>
        {loading ? <div className="empty-inline" role="status">Loading health incidents…</div>
          : incidents.length ? (
            <div className="health-incident-items">
              {incidents.map((incident) => (
                <article className="health-incident-item" key={incident.id}>
                  <div className="health-incident-meta">
                    <strong>{incident.summary}</strong>
                    <span>{shortDate(incident.incident_date)} · {batches.find((batch) => batch.id === incident.batch_id)?.batch_code ?? "Farm-wide"}</span>
                  </div>
                  <p>{incident.observed_signs}</p>
                  <small>{incident.birds_affected} birds affected</small>
                  {incident.immediate_actions && <p><strong>Action:</strong> {incident.immediate_actions}</p>}
                </article>
              ))}
            </div>
          ) : <div className="empty-inline health-incident-empty">No health incidents have been reported.</div>}
      </section>
    </div>
  );
}
