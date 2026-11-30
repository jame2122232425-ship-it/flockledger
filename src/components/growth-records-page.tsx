"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { request } from "@/lib/client/request";
import { formatNumber, shortDate, todayInNairobi } from "@/lib/format";
import type { FarmBatch } from "@/lib/farm/types";

type WeightRecord = {
  id: string;
  batch_id: string;
  record_date: string;
  age_days: number;
  birds_weighed: number;
  average_g: number;
  target_g: number | null;
  uniformity: number | null;
  initials: string | null;
};

type BroodingRecord = {
  id: string;
  batch_id: string;
  observation_date: string;
  observation_time: string;
  brooder_temp_c: number | null;
  house_temp_c: number | null;
  house_temp_min_c: number | null;
  house_temp_max_c: number | null;
  humidity_percent: number | null;
  chick_behavior: string | null;
  action_taken: string | null;
  initials: string | null;
};

type RecordTab = "weights" | "brooding";

function timeInNairobi() {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Nairobi",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date());
}

export function GrowthRecordsPage({
  farmId,
  batches,
  canRecord,
}: {
  farmId: string;
  batches: FarmBatch[];
  canRecord: boolean;
}) {
  const [activeTab, setActiveTab] = useState<RecordTab>("weights");
  const [selectedBatchId, setSelectedBatchId] = useState("");
  const [weights, setWeights] = useState<WeightRecord[]>([]);
  const [checks, setChecks] = useState<BroodingRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [recordDate, setRecordDate] = useState(todayInNairobi());
  const [birdsWeighed, setBirdsWeighed] = useState("");
  const weightDateInputRef = useRef<HTMLInputElement>(null);
  const runningBatches = batches.filter((batch) => batch.status === "running");
  const selectedBatch = batches.find((batch) => batch.id === selectedBatchId);
  const ageDays = selectedBatch?.date_placed && recordDate
    ? Math.floor((Date.parse(`${recordDate}T00:00:00Z`) - Date.parse(`${selectedBatch.date_placed}T00:00:00Z`)) / 86_400_000) + 1
    : 0;

  const load = useCallback(async (signal?: AbortSignal) => {
    const params = new URLSearchParams({ farmId, page: "1", pageSize: "100" });
    if (selectedBatchId) params.set("batchId", selectedBatchId);
    const [weightResult, checkResult] = await Promise.all([
      request<{ data: WeightRecord[] }>(`/api/weights?${params}`, { signal }),
      request<{ data: BroodingRecord[] }>(`/api/brooding-observations?${params}`, { signal }),
    ]);
    if (!signal?.aborted) {
      setWeights(weightResult.data);
      setChecks(checkResult.data);
      setError("");
    }
  }, [farmId, selectedBatchId]);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => load(controller.signal)).catch((loadError: unknown) => {
      if (!controller.signal.aborted) setError(loadError instanceof Error ? loadError.message : "Could not load flock records.");
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [load]);

  async function submitWeight(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canRecord) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const birdsCount = Number(form.get("birdsWeighed") ?? 0);
    const uniformCountValue = String(form.get("uniformCount") ?? "").trim();
    if (uniformCountValue && Number(uniformCountValue) > birdsCount) {
      setError("Birds within uniform range cannot exceed the number weighed.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await request("/api/weights", { method: "POST", body: JSON.stringify({
        farmId,
        batchId: String(form.get("batchId") ?? ""),
        recordDate: String(form.get("recordDate") ?? ""),
        ageDays: Number(form.get("ageDays") ?? 0),
        birdsWeighed: Number(form.get("birdsWeighed") ?? 0),
        totalWeightG: Number(form.get("totalWeightG") ?? 0),
        lightestG: form.get("lightestG") ? Number(form.get("lightestG")) : null,
        heaviestG: form.get("heaviestG") ? Number(form.get("heaviestG")) : null,
        targetG: form.get("targetG") ? Number(form.get("targetG")) : null,
        uniformCount: form.get("uniformCount") ? Number(form.get("uniformCount")) : undefined,
        initials: String(form.get("initials") ?? "").trim() || null,
      }) });
      formElement.reset();
      const nextDate = todayInNairobi();
      if (weightDateInputRef.current) {
        weightDateInputRef.current.defaultValue = nextDate;
        weightDateInputRef.current.value = nextDate;
      }
      setRecordDate(nextDate);
      setBirdsWeighed("");
      setNotice("Weight record saved. Compare it with a target chart confirmed for this flock and supplier.");
      await load();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Could not save weight record.");
    } finally {
      setBusy(false);
    }
  }

  async function submitCheck(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canRecord) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const numberOrNull = (name: string) => String(form.get(name) ?? "").trim() ? Number(form.get(name)) : null;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await request("/api/brooding-observations", { method: "POST", body: JSON.stringify({
        farmId,
        batchId: String(form.get("batchId") ?? ""),
        observationDate: String(form.get("observationDate") ?? ""),
        observationTime: `${String(form.get("observationTime") ?? "")}:00`,
        brooderTempC: numberOrNull("brooderTempC"),
        houseTempC: numberOrNull("houseTempC"),
        houseTempMinC: numberOrNull("houseTempMinC"),
        houseTempMaxC: numberOrNull("houseTempMaxC"),
        humidityPercent: numberOrNull("humidityPercent"),
        chickBehavior: String(form.get("chickBehavior") ?? "") || null,
        behaviorDetails: String(form.get("behaviorDetails") ?? "").trim() || null,
        actionTaken: String(form.get("actionTaken") ?? "").trim() || null,
        initials: String(form.get("initials") ?? "").trim() || null,
      }) });
      formElement.reset();
      setNotice("Brooding check saved.");
      await load();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Could not save brooding check.");
    } finally {
      setBusy(false);
    }
  }

  const batchLabel = (batchId: string) => batches.find((batch) => batch.id === batchId)?.batch_code ?? "Batch";
  const chooseTab = (tab: RecordTab) => { setActiveTab(tab); setError(""); setNotice(""); };

  return (
    <div className="growth-records-page">
      <div className="page-heading"><div><p className="eyebrow">FLOCK PERFORMANCE</p><h1>Weights & brooding</h1><p className="page-subtitle">Track bird growth and timed chick-house checks. Times use East Africa Time. Targets are references only when confirmed for your flock.</p></div></div>
      <section className="content-card growth-filter-card">
        <label>Batch<select value={selectedBatchId} onChange={(event) => { setLoading(true); setSelectedBatchId(event.target.value); }}><option value="">All batches</option>{batches.map((batch) => <option key={batch.id} value={batch.id}>{batch.batch_code} · {batch.status}</option>)}</select></label>
      </section>
      {error && <div className="notice error-notice" role="alert">{error}</div>}
      {notice && <div className="notice success-notice" role="status">{notice}</div>}
      <div className="filter-tabs growth-record-tabs" role="tablist" aria-label="Flock record type">
        <button type="button" role="tab" aria-selected={activeTab === "weights"} className={activeTab === "weights" ? "selected" : ""} onClick={() => chooseTab("weights")}>Bird weights <span>{weights.length}</span></button>
        <button type="button" role="tab" aria-selected={activeTab === "brooding"} className={activeTab === "brooding" ? "selected" : ""} onClick={() => chooseTab("brooding")}>Brooding checks <span>{checks.length}</span></button>
      </div>
      {activeTab === "weights" ? (
        <>
          {canRecord && <section className="content-card growth-entry-card">
            <div className="card-heading"><div><p className="eyebrow">WEIGHING SESSION</p><h2>Record bird weights</h2></div></div>
            <form className="form-stack" onSubmit={submitWeight}><div className="form-grid">
              <label>Batch<select name="batchId" required value={selectedBatchId} onChange={(event) => setSelectedBatchId(event.target.value)}><option value="" disabled>Select a batch</option>{runningBatches.map((batch) => <option key={batch.id} value={batch.id}>{batch.batch_code}</option>)}</select></label>
              <label>Date<input ref={weightDateInputRef} name="recordDate" type="date" defaultValue={recordDate} onChange={(event) => setRecordDate(event.currentTarget.value)} required /></label>
              <label>Age (days)<input name="ageDays" type="number" value={ageDays > 0 ? ageDays : ""} readOnly required /></label>
              <label>Birds weighed<input name="birdsWeighed" type="number" min="1" max="1000000" step="1" value={birdsWeighed} onChange={(event) => setBirdsWeighed(event.currentTarget.value)} required /></label>
              <label>Combined weight (g)<input name="totalWeightG" type="number" min="0.001" step="0.001" required /></label>
              <label>Target average (g, optional)<input name="targetG" type="number" min="0.001" step="0.001" /></label>
              <label>Lightest (g)<input name="lightestG" type="number" min="0.001" step="0.001" /></label>
              <label>Heaviest (g)<input name="heaviestG" type="number" min="0.001" step="0.001" /></label>
              <label>Birds within uniform range<input name="uniformCount" type="number" min="0" max={birdsWeighed ? Number(birdsWeighed) : undefined} step="1" aria-describedby="weight-uniformity-help" /><small id="weight-uniformity-help">Must be no more than the birds weighed{birdsWeighed ? ` (${birdsWeighed})` : ""}.</small></label>
              <label>Initials<input name="initials" maxLength={16} /></label>
            </div><div><button className="button button-primary" disabled={busy || !runningBatches.length}>{busy ? "Saving…" : "Save weight record"}</button></div></form>
          </section>}
          {!canRecord && <div className="notice">You can view growth records but cannot add weights with your current role.</div>}
          <section className="content-card table-card"><div className="table-toolbar"><div><h2 className="table-title">Growth history</h2><p className="table-subtitle">Average weight is calculated from combined weight divided by birds weighed.</p></div></div>
            {loading ? <div className="empty-inline">Loading weight records…</div> : weights.length ? <div className="table-scroll"><table><thead><tr><th>Date</th><th>Batch</th><th>Age</th><th>Birds weighed</th><th>Average</th><th>Target</th><th>Uniformity</th></tr></thead><tbody>{weights.map((record) => <tr key={record.id}><td>{shortDate(record.record_date)}</td><td>{batchLabel(record.batch_id)}</td><td>Day {record.age_days}</td><td>{record.birds_weighed}</td><td>{formatNumber(record.average_g, 1)} g</td><td>{record.target_g == null ? "—" : `${formatNumber(record.target_g, 1)} g`}</td><td>{record.uniformity == null ? "Not recorded" : `${formatNumber(record.uniformity * 100, 1)}%`}</td></tr>)}</tbody></table></div> : <div className="empty-inline">No weight records recorded yet.</div>}
          </section>
        </>
      ) : (
        <>
          {canRecord && <section className="content-card growth-entry-card">
            <div className="card-heading"><div><p className="eyebrow">HOUSE CHECK</p><h2>Record brooding conditions</h2></div></div>
            <form className="form-stack" onSubmit={submitCheck}><div className="form-grid">
              <label>Batch<select name="batchId" required defaultValue={selectedBatchId}><option value="" disabled>Select a batch</option>{runningBatches.map((batch) => <option key={batch.id} value={batch.id}>{batch.batch_code}</option>)}</select></label>
              <label>Date<input name="observationDate" type="date" defaultValue={todayInNairobi()} required /></label>
              <label>Time<input name="observationTime" type="time" defaultValue={timeInNairobi()} required /></label>
              <label>Under brooder (°C)<input name="brooderTempC" type="number" min="-20" max="80" step="0.1" /></label>
              <label>House minimum (°C)<input name="houseTempMinC" type="number" min="-20" max="80" step="0.1" /></label>
              <label>House maximum (°C)<input name="houseTempMaxC" type="number" min="-20" max="80" step="0.1" /></label>
              <label>Humidity (%)<input name="humidityPercent" type="number" min="0" max="100" step="0.1" /></label>
              <label>Chick behaviour<select name="chickBehavior" defaultValue=""><option value="">Not recorded</option><option value="spread">Spread evenly</option><option value="huddled">Huddled</option><option value="panting">Panting</option><option value="other">Other</option></select></label>
              <label>Initials<input name="initials" maxLength={16} /></label>
              <label className="field-span">Behaviour details<textarea name="behaviorDetails" rows={2} maxLength={1000} /></label>
              <label className="field-span">Action taken<textarea name="actionTaken" rows={2} maxLength={2000} /></label>
            </div><div><button className="button button-primary" disabled={busy || !runningBatches.length}>{busy ? "Saving…" : "Save house check"}</button></div></form>
          </section>}
          {!canRecord && <div className="notice">You can review brooding checks but cannot add observations with your current role.</div>}
          <section className="content-card table-card"><div className="table-toolbar"><div><h2 className="table-title">Brooding checks</h2><p className="table-subtitle">Multiple time-stamped observations can be recorded per day.</p></div></div>
            {loading ? <div className="empty-inline">Loading brooding checks…</div> : checks.length ? <div className="table-scroll"><table><thead><tr><th>Date / time</th><th>Batch</th><th>Brooder</th><th>House min / max</th><th>Humidity</th><th>Behaviour</th><th>Action</th></tr></thead><tbody>{checks.map((check) => <tr key={check.id}><td>{shortDate(check.observation_date)} · {check.observation_time.slice(0, 5)}</td><td>{batchLabel(check.batch_id)}</td><td>{check.brooder_temp_c == null ? "—" : `${formatNumber(check.brooder_temp_c, 1)} °C`}</td><td>{check.house_temp_min_c == null && check.house_temp_max_c == null ? (check.house_temp_c == null ? "—" : `${formatNumber(check.house_temp_c, 1)} °C`) : `${check.house_temp_min_c == null ? "—" : formatNumber(check.house_temp_min_c, 1)} / ${check.house_temp_max_c == null ? "—" : formatNumber(check.house_temp_max_c, 1)} °C`}</td><td>{check.humidity_percent == null ? "—" : `${formatNumber(check.humidity_percent, 1)}%`}</td><td>{check.chick_behavior ?? "—"}</td><td>{check.action_taken ?? "—"}</td></tr>)}</tbody></table></div> : <div className="empty-inline">No brooding checks have been recorded.</div>}
          </section>
        </>
      )}
    </div>
  );
}
