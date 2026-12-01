"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { PaginationControls } from "@/components/pagination-controls";
import { request } from "@/lib/client/request";
import { formatKes, shortDate, todayInNairobi } from "@/lib/format";
import type { PageMetadata } from "@/lib/api/pagination";
import type { FarmBatch } from "@/lib/farm/types";

type CashEntry = {
  id: string;
  batch_id: string | null;
  sale_payment_id: string | null;
  entry_date: string;
  details: string;
  category: string;
  receipt_number: string | null;
  money_in_kes: number | string;
  money_out_kes: number | string;
};

const emptyPage: PageMetadata = { page: 1, pageSize: 25, total: 0, pageCount: 0, hasMore: false };

export function CashbookPage({
  farmId,
  batches,
  canCreate,
}: {
  farmId: string;
  batches: FarmBatch[];
  canCreate: boolean;
}) {
  const [entries, setEntries] = useState<CashEntry[]>([]);
  const [pagination, setPagination] = useState(emptyPage);
  const [page, setPage] = useState(1);
  const [refreshKey, setRefreshKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async (signal?: AbortSignal) => {
    const params = new URLSearchParams({ farmId, page: String(page), pageSize: "25" });
    const result = await request<{ data: CashEntry[]; pagination: PageMetadata }>(`/api/cash-entries?${params}`, { signal });
    if (!signal?.aborted) {
      setEntries(result.data);
      setPagination(result.pagination);
      setError("");
    }
  }, [farmId, page]);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => load(controller.signal)).catch((loadError: unknown) => {
      if (!controller.signal.aborted) setError(loadError instanceof Error ? loadError.message : "Could not load cashbook entries.");
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [load, refreshKey]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canCreate) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const entryType = String(form.get("entryType") ?? "expense");
    const amountKes = Number(form.get("amountKes") ?? 0);
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await request("/api/cash-entries", {
        method: "POST",
        body: JSON.stringify({
          farmId,
          batchId: String(form.get("batchId") ?? "") || null,
          entryDate: String(form.get("entryDate") ?? ""),
          details: String(form.get("details") ?? "").trim(),
          category: String(form.get("category") ?? "").trim(),
          receiptNumber: String(form.get("receiptNumber") ?? "").trim() || null,
          moneyInKes: entryType === "income" ? amountKes : 0,
          moneyOutKes: entryType === "expense" ? amountKes : 0,
        }),
      });
      formElement.reset();
      setNotice("Cashbook entry recorded.");
      if (page !== 1) { setLoading(true); setPage(1); }
      else {
        setLoading(true);
        setRefreshKey((value) => value + 1);
      }
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Could not record cashbook entry.");
    } finally {
      setBusy(false);
    }
  }

  const batchNames = new Map(batches.map((batch) => [batch.id, batch.batch_code] as const));

  return (
    <div className="cashbook-page">
      <div className="page-heading">
        <div><p className="eyebrow">FARM FINANCE</p><h1>Cashbook</h1><p className="page-subtitle">Record direct farm income and expenses. Sale receipts are included automatically and should not be entered again.</p></div>
      </div>
      {notice && <div className="notice success-notice" role="status">{notice}</div>}
      {error && <div className="notice error-notice" role="alert">{error}</div>}
      {canCreate ? (
        <section className="content-card cashbook-entry-card">
          <div className="card-heading"><div><p className="eyebrow">NEW ENTRY</p><h2>Record income or expense</h2></div></div>
          <form className="form-stack" onSubmit={submit}>
            <div className="form-grid">
              <label>Entry type<select name="entryType" defaultValue="expense"><option value="expense">Expense</option><option value="income">Other income</option></select></label>
              <label>Date<input name="entryDate" type="date" defaultValue={todayInNairobi()} required /></label>
              <label>Category<input name="category" maxLength={64} placeholder="Feed, labour, transport…" required /></label>
              <label>Amount (KES)<input name="amountKes" type="number" min="0.01" max="9999999999.99" step="0.01" required /></label>
              <label>Batch allocation (optional)<select name="batchId" defaultValue=""><option value="">Farm-wide / unallocated</option>{batches.map((batch) => <option key={batch.id} value={batch.id}>{batch.batch_code}</option>)}</select></label>
              <label>Receipt / reference<input name="receiptNumber" maxLength={64} /></label>
              <label className="field-span">Description (optional)<input name="details" maxLength={255} placeholder="What was paid for or received?" /></label>
            </div>
            <div><button className="button button-primary" type="submit" disabled={busy}>{busy ? "Saving…" : "Save cashbook entry"}</button></div>
          </form>
        </section>
      ) : (
        <div className="notice">You can review farm cash entries, but creating entries is not enabled for your role.</div>
      )}
      <section className="content-card table-card">
        <div className="table-toolbar"><div><h2 className="table-title">Cashbook entries</h2><p className="table-subtitle">Sale payment income is linked automatically to its sale.</p></div><span className="table-hint">{pagination.total} entries</span></div>
        {loading ? <div className="empty-inline" role="status">Loading cashbook…</div> : entries.length ? (
          <>
            <div className="table-scroll desktop-table-scroll"><table>
              <thead><tr><th>Date</th><th>Description</th><th>Category</th><th>Batch</th><th>Income</th><th>Expense</th><th>Reference</th></tr></thead>
              <tbody>{entries.map((entry) => <tr key={entry.id}>
                <td>{shortDate(entry.entry_date)}</td><td><strong>{entry.details}</strong>{entry.sale_payment_id && <small>Linked sale payment</small>}</td>
                <td>{entry.category}</td><td>{entry.batch_id ? batchNames.get(entry.batch_id) ?? "Allocated batch" : "Farm-wide"}</td>
                <td>{Number(entry.money_in_kes) > 0 ? formatKes(Number(entry.money_in_kes)) : "—"}</td>
                <td>{Number(entry.money_out_kes) > 0 ? formatKes(Number(entry.money_out_kes)) : "—"}</td><td>{entry.receipt_number ?? "—"}</td>
              </tr>)}</tbody>
            </table></div>
            <PaginationControls pagination={pagination} onPageChange={(nextPage) => { setLoading(true); setPage(nextPage); }} />
          </>
        ) : <div className="empty-inline">No cashbook entries have been recorded yet.</div>}
      </section>
    </div>
  );
}
