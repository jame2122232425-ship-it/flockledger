"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { request } from "@/lib/client/request";
import { formatNumber, shortDate, todayInNairobi } from "@/lib/format";
import type { FarmBatch } from "@/lib/farm/types";

type InventoryAlert = {
  id: string;
  item_id: string;
  alert_type: string;
  message: string;
  is_acknowledged: boolean;
  created_at: string;
};

type InventoryLot = {
  lot_number: string;
  expiry_date: string | null;
  balance: number;
};

type InventoryItem = {
  item_id: string;
  name: string;
  item_type?: string;
  category?: string | null;
  sku?: string | null;
  unit: string;
  balance: number;
  reorder_level?: number;
  minimum_stock_level?: number;
  expiry_date?: string | null;
  preferred_supplier?: string | null;
  description?: string | null;
  storage_instructions?: string | null;
  manufacturer?: string | null;
  is_active?: boolean;
  status: string;
  expired_lot_count?: number;
  expiring_lot_count?: number;
  soonest_expiry_date?: string | null;
  lots?: InventoryLot[];
};

type InventoryMovement = {
  id: string;
  item_id: string;
  batch_id: string | null;
  movement_date: string;
  received: number;
  used: number;
  movement_type: string | null;
  lot_number: string | null;
  expiry_date: string | null;
  supplier: string | null;
  invoice_number: string | null;
  destination: string | null;
  remarks: string | null;
};

type InventoryAdjustmentRequest = {
  id: string;
  item_id: string;
  request_type: "receipt" | "usage";
  request_date: string;
  quantity: number;
  reason: string;
  lot_number?: string | null;
  expiry_date?: string | null;
  requested_by: string;
  status: "pending" | "approved" | "rejected";
  can_decide: boolean;
  decision_note: string | null;
  created_at: string;
  inventory_items: { name: string; unit: string } | null;
};

const categories = [
  ["feed", "Feed"],
  ["medicine_vaccine", "Medicine and vaccines"],
  ["vitamin_supplement", "Vitamins and supplements"],
  ["disinfectant_cleaning", "Disinfectants and cleaning"],
  ["equipment_tools", "Equipment and tools"],
  ["packaging_miscellaneous", "Packaging and miscellaneous"],
] as const;

const movementLabels: Record<string, string> = {
  receipt: "Receipt",
  issue: "Issue",
  return: "Return",
  damaged: "Damaged",
  expired: "Expired disposal",
  adjustment: "Approved adjustment",
};

export function InventoryPage({
  farmId,
  canManage,
  canRequest,
  canApprove,
  batches = [],
}: {
  farmId: string;
  canManage: boolean;
  canRequest: boolean;
  canApprove: boolean;
  batches?: FarmBatch[];
}) {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [movements, setMovements] = useState<InventoryMovement[]>([]);
  const [adjustmentRequests, setAdjustmentRequests] = useState<InventoryAdjustmentRequest[]>([]);
  const [alerts, setAlerts] = useState<InventoryAlert[]>([]);
  const [forecasts, setForecasts] = useState<Record<string, { avg_daily_consumption: number; projected_days_remaining: number | null }>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});
  const [statusFilter, setStatusFilter] = useState("all");
  const [adjustmentItemId, setAdjustmentItemId] = useState("");
  const [adjustmentType, setAdjustmentType] = useState<"receipt" | "usage">("usage");
  const [movementItemId, setMovementItemId] = useState("");
  const [movementType, setMovementType] = useState("receipt");
  const adjustmentRequest = useRef<{ key: string; fingerprint: string } | null>(null);
  const movementRequest = useRef<{ key: string; fingerprint: string } | null>(null);

  const loadInventory = useCallback(async (signal?: AbortSignal) => {
    const params = new URLSearchParams({ farmId, page: "1", pageSize: "100" });
    const [inventoryResult, movementResult, requestResult, alertResult] = await Promise.all([
      request<{ data: InventoryItem[] }>(`/api/inventory?${params}`, { signal }),
      request<{ data: InventoryMovement[] }>(`/api/stock-movements?${params}`, { signal }),
      request<{ data: InventoryAdjustmentRequest[] }>(
        `/api/inventory-adjustment-requests?${params}`,
        { signal },
      ),
      request<{ data: InventoryAlert[] }>(`/api/inventory/alerts?farmId=${farmId}`, { signal }),
    ]);
    if (!signal?.aborted) {
      setItems(inventoryResult.data);
      setMovements(movementResult.data);
      setAdjustmentRequests(requestResult.data);
      setAlerts(alertResult.data);

      const batchId = batches.find(b => b.status === "running")?.id;
      if (batchId) {
        request<{ data: { item_id: string; avg_daily_consumption: number; projected_days_remaining: number | null }[] }>(
          `/api/inventory/forecast?farmId=${farmId}&batchId=${batchId}`,
          { signal }
        ).then(res => {
          if (!signal?.aborted) {
            const newForecasts: Record<string, { avg_daily_consumption: number; projected_days_remaining: number | null }> = {};
            res.data.forEach(f => {
              newForecasts[f.item_id] = { avg_daily_consumption: f.avg_daily_consumption, projected_days_remaining: f.projected_days_remaining };
            });
            setForecasts(newForecasts);
          }
        }).catch(console.error);
      }
    }
  }, [farmId, batches]);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => loadInventory(controller.signal)).catch((loadError: unknown) => {
      if (!controller.signal.aborted) {
        setError(loadError instanceof Error ? loadError.message : "Could not load inventory.");
      }
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [loadInventory]);

  async function refreshAfterMutation(action: string) {
    try {
      await loadInventory();
    } catch (refreshError) {
      const detail = refreshError instanceof Error ? ` ${refreshError.message}` : "";
      setNotice("");
      setError(`${action}, but the inventory refresh failed.${detail}`);
    }
  }

  async function handleItemSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const category = String(form.get("category") ?? "");
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await request("/api/inventory", {
        method: "POST",
        body: JSON.stringify({
          farmId,
          name: String(form.get("name") ?? ""),
          category,
          itemType: category,
          sku: String(form.get("sku") ?? "").trim() || null,
          unit: String(form.get("unit") ?? ""),
          reorderLevel: Number(form.get("reorderLevel") ?? 0),
          minimumStockLevel: Number(form.get("minimumStockLevel") ?? 0),
          preferredSupplier: String(form.get("preferredSupplier") ?? "").trim() || null,
          description: String(form.get("description") ?? "").trim() || null,
          storageInstructions: String(form.get("storageInstructions") ?? "").trim() || null,
          manufacturer: String(form.get("manufacturer") ?? "").trim() || null,
        }),
      });
      formElement.reset();
      setNotice("Inventory item created.");
      await refreshAfterMutation("Inventory item created");
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Could not create inventory item.");
    } finally {
      setBusy(false);
    }
  }

  async function handleMovementSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const payload = {
      farmId,
      itemId: String(form.get("itemId") ?? ""),
      batchId: String(form.get("batchId") ?? "") || null,
      movementType: String(form.get("movementType") ?? "receipt"),
      movementDate: String(form.get("movementDate") ?? ""),
      quantity: Number(form.get("quantity") ?? 0),
      supplier: String(form.get("supplier") ?? "").trim() || null,
      invoiceNumber: String(form.get("invoiceNumber") ?? "").trim() || null,
      lotNumber: String(form.get("lotNumber") ?? "").trim() || null,
      expiryDate: String(form.get("expiryDate") ?? "") || null,
      destination: String(form.get("destination") ?? "").trim() || null,
      remarks: String(form.get("remarks") ?? "").trim() || null,
    };
    const fingerprint = JSON.stringify(payload);
    if (movementRequest.current?.fingerprint !== fingerprint) {
      movementRequest.current = { key: crypto.randomUUID(), fingerprint };
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await request("/api/stock-movements", {
        method: "POST",
        body: JSON.stringify({ ...payload, requestKey: movementRequest.current.key }),
      });
      movementRequest.current = null;
      formElement.reset();
      setMovementItemId("");
      setNotice("Stock movement recorded.");
      await refreshAfterMutation("Stock movement recorded");
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Could not record stock movement.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRequestSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canRequest || !items.length) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const payload = {
      farmId,
      itemId: String(form.get("itemId") ?? ""),
      requestType: String(form.get("requestType") ?? "usage"),
      requestDate: String(form.get("requestDate") ?? ""),
      quantity: Number(form.get("quantity") ?? 0),
      reason: String(form.get("reason") ?? ""),
      lotNumber: String(form.get("lotNumber") ?? "").trim() || null,
      expiryDate: String(form.get("expiryDate") ?? "") || null,
    };
    const fingerprint = JSON.stringify(payload);
    if (adjustmentRequest.current?.fingerprint !== fingerprint) {
      adjustmentRequest.current = { key: crypto.randomUUID(), fingerprint };
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await request("/api/inventory-adjustment-requests", {
        method: "POST",
        body: JSON.stringify({
          ...payload,
          requestKey: adjustmentRequest.current.key,
        }),
      });
      adjustmentRequest.current = null;
      formElement.reset();
      setAdjustmentItemId("");
      setNotice("Inventory adjustment request submitted for approval.");
      await refreshAfterMutation("Adjustment request submitted");
    } catch (submitError) {
      setError(submitError instanceof Error
        ? submitError.message
        : "Could not submit inventory adjustment request.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDecision(requestId: string, decision: "approved" | "rejected") {
    if (!canApprove) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await request(`/api/inventory-adjustment-requests/${encodeURIComponent(requestId)}/decision`, {
        method: "PUT",
        body: JSON.stringify({
          decision,
          note: decisionNotes[requestId]?.trim() || undefined,
        }),
      });
      setNotice(`Inventory adjustment request ${decision}.`);
      await refreshAfterMutation("Adjustment decision saved");
    } catch (decisionError) {
      setError(decisionError instanceof Error
        ? decisionError.message
        : "Could not decide inventory adjustment request.");
    } finally {
      setBusy(false);
    }
  }

  async function acknowledgeAlert(alertId: string) {
    setBusy(true);
    try {
      await request("/api/inventory/alerts", {
        method: "PUT",
        body: JSON.stringify({ alertId, farmId }),
      });
      setNotice("Alert acknowledged.");
      await refreshAfterMutation("Alert acknowledged");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not acknowledge alert.");
    } finally {
      setBusy(false);
    }
  }

  const adjustmentItem = items.find((item) => item.item_id === adjustmentItemId);
  const movementItem = items.find((item) => item.item_id === movementItemId);
  const batchNames = new Map(batches.map((batch) => [batch.id, batch.batch_code] as const));
  const adjustmentLots = adjustmentItem?.lots ?? [];
  const movementLots = movementItem?.lots ?? [];
  const filteredItems = items.filter((item) =>
    statusFilter === "all" || item.status === statusFilter,
  );
  const lowStockCount = items.filter((item) => item.status === "LOW_STOCK").length;
  const outOfStockCount = items.filter((item) => item.status === "OUT_OF_STOCK").length;
  const expiredLotCount = items.reduce((total, item) => total + (item.expired_lot_count ?? 0), 0);
  const expiringLotCount = items.reduce((total, item) => total + (item.expiring_lot_count ?? 0), 0);
  const itemNames = new Map(items.map((item) => [item.item_id, item.name]));

  return (
    <div className="inventory-workspace">
      <div className="page-heading">
        <div>
          <p className="eyebrow">STOCK CONTROL</p>
          <h1>Inventory</h1>
          <p className="page-subtitle">Track supplies, batches, stock movements, and expiry risks.</p>
        </div>
      </div>
      {notice && <div className="notice success-notice" role="status">{notice}</div>}
      {error && <div className="notice error-notice" role="alert">{error}</div>}

      {alerts.length > 0 && (
        <section className="content-card inventory-alerts-card">
          <div className="card-heading"><div><p className="eyebrow">ATTENTION</p><h2>Inventory alerts</h2></div></div>
          <ul className="inventory-alerts-list">
            {alerts.map((alert) => (
              <li key={alert.id} className="inventory-alert-item">
                <div className="inventory-alert-content">
                  <p><strong>{alert.alert_type.replace("_", " ").toUpperCase()}:</strong> {alert.message}</p>
                </div>
                <button className="button button-quiet" type="button" onClick={() => void acknowledgeAlert(alert.id)}>Acknowledge</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="inventory-summary-grid" aria-label="Inventory alerts">
        <article><span>Inventory items</span><strong>{items.length}</strong></article>
        <article className={lowStockCount ? "is-warning" : ""}><span>Low stock</span><strong>{lowStockCount}</strong></article>
        <article className={outOfStockCount ? "is-critical" : ""}><span>Out of stock</span><strong>{outOfStockCount}</strong></article>
        <article className={expiredLotCount ? "is-critical" : ""}><span>Expired lots</span><strong>{expiredLotCount}</strong></article>
        <article className={expiringLotCount ? "is-warning" : ""}><span>Expiring in 30 days</span><strong>{expiringLotCount}</strong></article>
      </section>

      {canManage && (
        <>
          <section className="content-card inventory-form-card">
            <div className="card-heading">
              <div><p className="eyebrow">ITEM CATALOG</p><h2>Add inventory item</h2></div>
            </div>
            <form className="form-stack" onSubmit={handleItemSubmit}>
              <div className="form-grid">
                <label>Item name<input name="name" maxLength={128} required /></label>
                <label>
                  Category
                  <select name="category" defaultValue="feed" required>
                    {categories.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
                <label>Unit<input name="unit" placeholder="kg, litre, pack…" maxLength={32} required /></label>
                <label>SKU (optional)<input name="sku" maxLength={64} /></label>
                <label>Reorder at<input name="reorderLevel" type="number" min="0" step="0.001" defaultValue="0" /></label>
                <label>Minimum stock<input name="minimumStockLevel" type="number" min="0" step="0.001" defaultValue="0" /></label>
                <label>Preferred supplier<input name="preferredSupplier" maxLength={128} /></label>
                <label>Manufacturer<input name="manufacturer" maxLength={128} /></label>
                <label className="field-span">Description<textarea name="description" rows={2} maxLength={2000} /></label>
                <label className="field-span">Storage instructions<textarea name="storageInstructions" rows={2} maxLength={1000} /></label>
              </div>
              <div><button className="button button-primary" type="submit" disabled={busy}>{busy ? "Please wait…" : "Add item"}</button></div>
            </form>
          </section>

          <section className="content-card inventory-form-card">
            <div className="card-heading">
              <div><p className="eyebrow">STOCK LEDGER</p><h2>Record stock movement</h2></div>
            </div>
            {!items.length && !loading ? (
              <p className="team-empty">Create an inventory item before recording stock.</p>
            ) : (
              <form className="form-stack" onSubmit={handleMovementSubmit}>
                <div className="form-grid">
                  <label>
                    Inventory item
                    <select
                      name="itemId"
                      required
                      value={movementItemId}
                      onChange={(event) => setMovementItemId(event.target.value)}
                    >
                      <option value="" disabled>Select an item</option>
                      {items.filter((item) => item.is_active !== false).map((item) => (
                        <option key={item.item_id} value={item.item_id}>{item.name} ({item.unit})</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Movement type
                    <select
                      name="movementType"
                      value={movementType}
                      onChange={(event) => setMovementType(event.target.value)}
                    >
                      <option value="receipt">Receipt</option>
                      <option value="issue">Issue</option>
                      <option value="return">Return to stock</option>
                      <option value="damaged">Damaged disposal</option>
                      <option value="expired">Expired disposal</option>
                    </select>
                  </label>
                  <label>Date<input name="movementDate" type="date" defaultValue={todayInNairobi()} required /></label>
                  <label>Quantity<input name="quantity" type="number" min="0.001" max="999999999.999" step="0.001" required /></label>
                  {!["receipt", "expired"].includes(movementType) && (
                    <label>
                      Link to batch (optional)
                      <select name="batchId" defaultValue="">
                        <option value="">Farm-wide / not assigned</option>
                        {batches.filter((batch) => batch.status === "running").map((batch) => (
                          <option key={batch.id} value={batch.id}>{batch.batch_code}{batch.house ? ` · ${batch.house}` : ""}</option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label>
                    Lot number (code on the product pack)
                    <input
                      name="lotNumber"
                      list="inventory-movement-lots"
                      maxLength={128}
                      required={movementItem?.category === "medicine_vaccine"}
                    />
                    <small className="form-field-help">A lot is a group of the same product made together and identified by a code on its packaging. It helps track stock and expiry.</small>
                    <datalist id="inventory-movement-lots">
                      {movementLots.map((lot) => <option key={lot.lot_number} value={lot.lot_number} />)}
                    </datalist>
                  </label>
                  <label>
                    Expiry date
                    <input
                      name="expiryDate"
                      type="date"
                      required={movementItem?.category === "medicine_vaccine" && ["receipt", "return"].includes(movementType)}
                    />
                  </label>
                  <label>Supplier<input name="supplier" maxLength={128} /></label>
                  <label>Invoice number<input name="invoiceNumber" maxLength={64} /></label>
                  <label>Destination / house<input name="destination" maxLength={128} /></label>
                  <label className="field-span">Notes<textarea name="remarks" rows={2} maxLength={2000} /></label>
                </div>
                {movementItem?.category === "medicine_vaccine" && (
                  <p className="inventory-form-hint">Medicine and vaccine issues must identify an available lot; expired lots cannot be issued.</p>
                )}
                <div><button className="button button-primary" type="submit" disabled={busy || loading || !items.length}>{busy ? "Please wait…" : "Record movement"}</button></div>
              </form>
            )}
          </section>
        </>
      )}

      {canRequest && (
        <section className="content-card inventory-form-card">
          <div className="card-heading">
            <div><p className="eyebrow">CONTROLLED WORKFLOW</p><h2>Request a stock movement</h2></div>
          </div>
          {items.length === 0 && !loading ? (
            <p className="team-empty">An Owner or Manager must create an inventory item first.</p>
          ) : (
            <form className="form-stack" onSubmit={handleRequestSubmit}>
              <div className="form-grid">
                <label>
                  Inventory item
                  <select
                    name="itemId"
                    required
                    value={adjustmentItemId}
                    onChange={(event) => setAdjustmentItemId(event.target.value)}
                  >
                    <option value="" disabled>Select an item</option>
                    {items.filter((item) => item.is_active !== false).map((item) => (
                      <option key={item.item_id} value={item.item_id}>{item.name} ({item.unit})</option>
                    ))}
                  </select>
                </label>
                <label>
                  Movement
                  <select
                    name="requestType"
                    value={adjustmentType}
                    onChange={(event) => setAdjustmentType(event.target.value as "receipt" | "usage")}
                  >
                    <option value="usage">Stock usage</option>
                    <option value="receipt">Stock receipt</option>
                  </select>
                </label>
                <label>Date<input name="requestDate" type="date" defaultValue={todayInNairobi()} required /></label>
                <label>Quantity<input name="quantity" type="number" min="0.001" step="0.001" required /></label>
                {adjustmentItem?.category === "medicine_vaccine" && (
                  <>
                    <label>
                      Lot number (code on the product pack)
                      <input name="lotNumber" list="inventory-adjustment-lots" required maxLength={128} />
                      <small className="form-field-help">This manufacturer or supplier code identifies the product batch so its stock and expiry can be tracked.</small>
                      <datalist id="inventory-adjustment-lots">
                        {adjustmentLots.map((lot) => <option key={lot.lot_number} value={lot.lot_number} />)}
                      </datalist>
                    </label>
                    {adjustmentType === "receipt" && (
                      <label>Expiry date<input name="expiryDate" type="date" required /></label>
                    )}
                  </>
                )}
                <label className="field-span">Reason<textarea name="reason" maxLength={2000} rows={3} required /></label>
              </div>
              <div><button className="button button-primary" type="submit" disabled={busy || loading || !items.length}>{busy ? "Please wait…" : "Submit for approval"}</button></div>
            </form>
          )}
        </section>
      )}

      <section className="content-card inventory-balance-card">
        <div className="card-heading">
          <div><p className="eyebrow">ON HAND</p><h2>Stock balances</h2></div>
          <label className="inventory-filter">Filter
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="all">All stock</option>
              <option value="OUT_OF_STOCK">Out of stock</option>
              <option value="LOW_STOCK">Low stock</option>
              <option value="EXPIRED">Expired</option>
              <option value="EXPIRING_SOON">Expiring soon</option>
              <option value="OK">Healthy stock</option>
            </select>
          </label>
        </div>
        {loading ? <div className="empty-inline" role="status">Loading inventory…</div>
          : filteredItems.length ? (
            <div className="table-scroll">
              <table>
                <thead><tr><th>Item</th><th>On hand</th><th>Next expiry</th><th>Status</th></tr></thead>
                <tbody>
                  {filteredItems.map((item) => (
                    <tr key={item.item_id}>
                      <td>
                        <strong>{item.name}</strong>
                        <small>{item.unit}{item.sku ? ` · ${item.sku}` : ""}{item.is_active === false ? " · inactive" : ""}</small>
                      </td>
                      <td>
                        {formatNumber(Number(item.balance), 3)}
                        {forecasts[item.item_id] && (
                          <div className="inventory-forecast-hint">
                            <small>
                              {formatNumber(forecasts[item.item_id].avg_daily_consumption, 2)} {item.unit}/day
                              {forecasts[item.item_id].projected_days_remaining !== null && (
                                <> · ~{Math.floor(forecasts[item.item_id].projected_days_remaining!)} days left</>
                              )}
                            </small>
                          </div>
                        )}
                      </td>
                      <td>{item.soonest_expiry_date ? shortDate(item.soonest_expiry_date) : "—"}</td>
                      <td><span className={`team-status inventory-status ${item.status.toLowerCase()}`}>{item.status.replaceAll("_", " ")}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="team-empty">{items.length ? "No items match this filter." : "No inventory items have been added to this farm."}</p>}
      </section>

      <section className="content-card inventory-balance-card">
        <div className="card-heading"><div><p className="eyebrow">AUDIT TRAIL</p><h2>Recent stock movements</h2></div></div>
        {loading ? <div className="empty-inline" role="status">Loading stock movements…</div>
          : movements.length ? (
            <div className="table-scroll">
              <table>
                <thead><tr><th>Date</th><th>Item / lot</th><th>Movement</th><th>Quantity</th><th>Details</th></tr></thead>
                <tbody>
                  {movements.map((movement) => {
                    const quantity = Number(movement.received || movement.used);
                    const isReceipt = Number(movement.received) > 0;
                    const label = movementLabels[movement.movement_type ?? ""] ?? (isReceipt ? "Receipt" : "Issue");
                    return (
                      <tr key={movement.id}>
                        <td>{shortDate(movement.movement_date)}</td>
                        <td><strong>{itemNames.get(movement.item_id) ?? "Inventory item"}</strong><small>{movement.lot_number ? `Lot ${movement.lot_number}` : "No lot recorded"}</small></td>
                        <td>{label}</td>
                        <td className={isReceipt ? "inventory-quantity-in" : "inventory-quantity-out"}>{isReceipt ? "+" : "−"}{formatNumber(quantity, 3)}</td>
                        <td>{movement.batch_id ? `Batch ${batchNames.get(movement.batch_id) ?? "assigned"}` : movement.supplier ?? movement.destination ?? movement.remarks ?? "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : <p className="team-empty">No stock movements have been recorded.</p>}
      </section>

      <section className="content-card inventory-requests-card">
        <div className="card-heading"><div><p className="eyebrow">AUDITED WORKFLOW</p><h2>Adjustment requests</h2></div></div>
        {loading ? <div className="empty-inline" role="status">Loading adjustment requests…</div>
          : adjustmentRequests.length ? (
            <div className="inventory-adjustment-list">
              {adjustmentRequests.map((adjustment) => (
                <article className="inventory-adjustment-item" key={adjustment.id}>
                  <div className="inventory-adjustment-heading">
                    <div>
                      <strong>{adjustment.inventory_items?.name ?? "Inventory item"}</strong>
                      <span>{adjustment.request_type === "receipt" ? "Receipt" : "Usage"} · {formatNumber(Number(adjustment.quantity), 3)} {adjustment.inventory_items?.unit ?? ""}</span>
                    </div>
                    <span className={`team-status ${adjustment.status}`}>{adjustment.status}</span>
                  </div>
                  <p>{adjustment.reason}</p>
                  {adjustment.lot_number && <small>Lot {adjustment.lot_number}{adjustment.expiry_date ? ` · Expires ${shortDate(adjustment.expiry_date)}` : ""}</small>}
                  <small>Requested {shortDate(adjustment.created_at.slice(0, 10))} · Movement date {shortDate(adjustment.request_date)}</small>
                  {adjustment.decision_note && <p className="inventory-decision-note">Decision note: {adjustment.decision_note}</p>}
                  {canApprove && adjustment.can_decide && adjustment.status === "pending" && (
                    <div className="inventory-decision-controls">
                      <label>
                        Decision note (optional)
                        <input
                          value={decisionNotes[adjustment.id] ?? ""}
                          maxLength={2000}
                          onChange={(event) => setDecisionNotes((current) => ({
                            ...current,
                            [adjustment.id]: event.target.value,
                          }))}
                        />
                      </label>
                      <button className="button button-primary" type="button" disabled={busy} onClick={() => void handleDecision(adjustment.id, "approved")}>Approve</button>
                      <button className="button button-secondary" type="button" disabled={busy} onClick={() => void handleDecision(adjustment.id, "rejected")}>Reject</button>
                    </div>
                  )}
                </article>
              ))}
            </div>
          ) : <p className="team-empty">No adjustment requests have been submitted.</p>}
      </section>
    </div>
  );
}
