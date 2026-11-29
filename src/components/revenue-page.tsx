"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { FormEvent } from "react";
import { Icon } from "@/components/app-icon";
import { Metric } from "@/components/metric-card";
import { PaginationControls } from "@/components/pagination-controls";
import { request } from "@/lib/client/request";
import { dateTimeInNairobi, formatKes, formatNumber, shortDate, todayInNairobi } from "@/lib/format";
import type { PageMetadata } from "@/lib/api/pagination";
import type { FarmBatch } from "@/lib/farm/types";
import type { RevenueCursor, RevenueSale, RevenueSaleStatus } from "@/lib/revenue/sales";
import {
  downloadPaymentReceiptPdf,
  downloadSaleReceiptPdf,
  formatPaymentReference,
  printPaymentReceiptPdf,
  printSaleReceiptPdf,
  type PaymentReceipt,
} from "@/lib/revenue/receipts";
import { saleCreateSchema, salePaymentCreateSchema } from "@/lib/validation/sales";

type RevenueSummary = {
  sales_kes: number;
  received_kes: number;
  outstanding_kes: number;
  unreconciled_paid_kes: number;
  sale_count: number;
};

type RevenueFilters = {
  from: string;
  to: string;
  batchId: string;
  paymentStatus: RevenueSaleStatus | "";
  search: string;
};

type SalePayment = PaymentReceipt;

type RevenueDetail =
  | { type: "sale"; sale: RevenueSale }
  | { type: "payment"; sale: RevenueSale; payment: SalePayment };

function RevenueDetailField({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value || "—"}</dd>
    </div>
  );
}

export function RevenuePage({
  farmId,
  farmName,
  role = "owner",
  batches,
  loadingBatches,
  canCreateSales,
  canRecordPayments,
  canViewPaymentHistory = true,
  canDownloadReceipts,
  onFeedback,
}: {
  farmId: string;
  farmName: string;
  role?: string;
  batches: FarmBatch[];
  loadingBatches: boolean;
  canCreateSales: boolean;
  canRecordPayments: boolean;
  canViewPaymentHistory?: boolean;
  canDownloadReceipts: boolean;
  onFeedback: (message: string) => void;
}) {
  const revenueMode = role === "accountant"
    ? "accountant"
    : !canViewPaymentHistory
      ? "operations"
      : role === "manager"
        ? "manager-finance"
        : "owner";
  const [filters, setFilters] = useState<RevenueFilters>({
    from: "",
    to: "",
    batchId: "",
    paymentStatus: "",
    search: "",
  });
  const [dateRangeInitialized, setDateRangeInitialized] = useState(false);
  const [rows, setRows] = useState<RevenueSale[]>([]);
  const [summary, setSummary] = useState<RevenueSummary>({
    sales_kes: 0,
    received_kes: 0,
    outstanding_kes: 0,
    unreconciled_paid_kes: 0,
    sale_count: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [page, setPage] = useState(1);
  const [cursorStack, setCursorStack] = useState<Array<RevenueCursor | null>>([null]);
  const [pagination, setPagination] = useState<PageMetadata>({
    page: 1,
    pageSize: 25,
    total: 0,
    pageCount: 0,
    hasMore: false,
    nextCursor: null,
  });
  const cursor = cursorStack[page - 1] ?? null;
  const [saleDialogOpen, setSaleDialogOpen] = useState(false);
  const [saleDate, setSaleDate] = useState("");
  const [saleError, setSaleError] = useState("");
  const [saleBusy, setSaleBusy] = useState(false);
  const [paymentSale, setPaymentSale] = useState<RevenueSale | null>(null);
  const [paymentHistory, setPaymentHistory] = useState<SalePayment[]>([]);
  const [paymentPage, setPaymentPage] = useState(1);
  const [paymentPagination, setPaymentPagination] = useState<PageMetadata>({
    page: 1,
    pageSize: 25,
    total: 0,
    pageCount: 0,
    hasMore: false,
  });
  const [paymentDate, setPaymentDate] = useState("");
  const [paymentLoading, setPaymentLoading] = useState(false);
  const [paymentError, setPaymentError] = useState("");
  const [paymentBusy, setPaymentBusy] = useState(false);
  const [receiptError, setReceiptError] = useState("");
  const [selectedDetail, setSelectedDetail] = useState<RevenueDetail | null>(null);
  const [openActionsSaleId, setOpenActionsSaleId] = useState("");
  const [saleMenuPosition, setSaleMenuPosition] = useState<{ top: number; left: number } | null>(null);
  const requestId = useRef(0);

  useEffect(() => {
    if (!error) return;
    const timer = window.setTimeout(() => setError(""), 5000);
    return () => window.clearTimeout(timer);
  }, [error]);

  useEffect(() => {
    if (!saleError) return;
    const timer = window.setTimeout(() => setSaleError(""), 5000);
    return () => window.clearTimeout(timer);
  }, [saleError]);

  useEffect(() => {
    if (!paymentError) return;
    const timer = window.setTimeout(() => setPaymentError(""), 5000);
    return () => window.clearTimeout(timer);
  }, [paymentError]);

  useEffect(() => {
    if (!receiptError) return;
    const timer = window.setTimeout(() => setReceiptError(""), 5000);
    return () => window.clearTimeout(timer);
  }, [receiptError]);

  useEffect(() => {
    if (!openActionsSaleId) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenActionsSaleId("");
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [openActionsSaleId]);

  const runningBatches = batches.filter((batch) => batch.status === "running");
  const batchById = useMemo(
    () => new Map(batches.map((batch) => [batch.id, batch])),
    [batches],
  );
  const batchNames = useMemo(
    () => new Map(batches.map((batch) => [batch.id, batch.batch_code])),
    [batches],
  );
  const dateRangeError = Boolean(filters.from && filters.to && filters.from > filters.to)
    ? "The end date must be on or after the start date."
    : "";
  const displayError = dateRangeError || error;
  const visibleSummary = dateRangeError
    ? { sales_kes: 0, received_kes: 0, outstanding_kes: 0, unreconciled_paid_kes: 0, sale_count: 0 }
    : summary;

  useEffect(() => {
    if (dateRangeInitialized) return;
    const timer = window.setTimeout(() => {
      const today = todayInNairobi();
      setFilters((current) => ({ ...current, from: `${today.slice(0, 7)}-01`, to: today }));
      setDateRangeInitialized(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [dateRangeInitialized]);

  useEffect(() => {
    if (!dateRangeInitialized || dateRangeError) return;

    let active = true;
    const currentRequestId = ++requestId.current;
    const controller = new AbortController();

    const timer = window.setTimeout(() => {
      if (!active) return;
      setLoading(true);
      setError("");
      const params = new URLSearchParams({ farmId });
      params.set("page", String(page));
      params.set("pageSize", "25");
      if (cursor) params.set("cursor", JSON.stringify(cursor));
      if (filters.from) params.set("from", filters.from);
      if (filters.to) params.set("to", filters.to);
      if (filters.batchId) params.set("batchId", filters.batchId);
      if (filters.paymentStatus) params.set("paymentStatus", filters.paymentStatus);
      if (filters.search.trim()) params.set("search", filters.search.trim());

      request<{ data: RevenueSale[]; summary: RevenueSummary; pagination: PageMetadata }>(
        `/api/sales?${params.toString()}`,
        { signal: controller.signal },
      ).then((result) => {
        if (!active || currentRequestId !== requestId.current) return;
        setRows(result.data);
        setSummary(result.summary);
        setPagination(result.pagination);
      }).catch((loadError: unknown) => {
        if (!active || currentRequestId !== requestId.current) return;
        setRows([]);
        setSummary({ sales_kes: 0, received_kes: 0, outstanding_kes: 0, unreconciled_paid_kes: 0, sale_count: 0 });
        setPagination({ page: 1, pageSize: 25, total: 0, pageCount: 0, hasMore: false, nextCursor: null });
        setError(loadError instanceof Error ? loadError.message : "Could not load revenue.");
      }).finally(() => {
        if (active && currentRequestId === requestId.current) setLoading(false);
      });
    }, filters.search ? 250 : 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [cursor, dateRangeError, dateRangeInitialized, farmId, filters, page, refreshKey]);

  useEffect(() => {
    if (!paymentSale) return;
    let active = true;
    const params = new URLSearchParams({ farmId });
    params.set("page", String(paymentPage));
    params.set("pageSize", "25");
    const timer = window.setTimeout(() => {
      if (!active) return;
      request<{ data: SalePayment[]; pagination: PageMetadata }>(
        `/api/sales/${encodeURIComponent(paymentSale.id)}/payments?${params.toString()}`,
      ).then((result) => {
        if (active) {
          setPaymentHistory(result.data);
          setPaymentPagination(result.pagination);
        }
      }).catch((loadError: unknown) => {
        if (active) setPaymentError(loadError instanceof Error ? loadError.message : "Could not load payment history.");
      }).finally(() => {
        if (active) setPaymentLoading(false);
      });
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [farmId, paymentPage, paymentSale]);

  function updateFilter<K extends keyof RevenueFilters>(key: K, value: RevenueFilters[K]) {
    setFilters((current) => ({ ...current, [key]: value }));
    setPage(1);
    setCursorStack([null]);
  }

  function resetFilters() {
    const today = todayInNairobi();
    setFilters({
      from: `${today.slice(0, 7)}-01`,
      to: today,
      batchId: "",
      paymentStatus: "",
      search: "",
    });
    setPage(1);
    setCursorStack([null]);
  }

  function goToNextPage() {
    if (!pagination.nextCursor) return;
    setCursorStack((current) => [...current.slice(0, page), pagination.nextCursor ?? null]);
    setPage((current) => current + 1);
  }

  function openSaleDialog() {
    setSaleDate(todayInNairobi());
    setSaleError("");
    setSaleDialogOpen(true);
  }

  function openPaymentDialog(sale: RevenueSale) {
    setPaymentDate(todayInNairobi());
    setPaymentHistory([]);
    setPaymentPage(1);
    setPaymentLoading(true);
    setPaymentError("");
    setSelectedDetail(null);
    setPaymentSale(sale);
  }

  function openSaleDetails(sale: RevenueSale) {
    setReceiptError("");
    setSelectedDetail({ type: "sale", sale });
  }

  function openPaymentDetails(sale: RevenueSale, payment: SalePayment) {
    setPaymentSale(null);
    setReceiptError("");
    setSelectedDetail({ type: "payment", sale, payment });
  }

  function renderSaleActions(sale: RevenueSale) {
    const actions = [
      { label: sale.is_adjustment ? "View entry details" : "View sale details", onSelect: () => openSaleDetails(sale) },
      ...(!sale.is_adjustment && canViewPaymentHistory ? [{ label: "Payment history", onSelect: () => openPaymentDialog(sale) }] : []),
      ...(!sale.is_adjustment && canRecordPayments && sale.outstanding_kes > 0 ? [{ label: "Add payment", onSelect: () => openPaymentDialog(sale) }] : []),
      ...(!sale.is_adjustment && canDownloadReceipts ? [
        { label: "Download receipt PDF", onSelect: () => void handleSaleReceiptDownload(sale) },
        { label: "Print receipt", onSelect: () => void handleSaleReceiptPrint(sale) },
      ] : []),
    ];
    const isOpen = openActionsSaleId === sale.id;
    return (
      <span className="batch-row-actions revenue-sale-actions">
        <button
          type="button"
          className="batch-row-actions-trigger"
          aria-label={`Actions for ${sale.customer}`}
          aria-haspopup="true"
          aria-expanded={isOpen}
          title="Actions"
          onClick={(event) => {
            if (isOpen) {
              setOpenActionsSaleId("");
              return;
            }
            const rect = event.currentTarget.getBoundingClientRect();
            const width = 210;
            const height = actions.length * 43 + 12;
            const left = Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12));
            const below = rect.bottom + 8;
            const top = below + height <= window.innerHeight - 12
              ? below
              : Math.max(12, rect.top - height - 8);
            setSaleMenuPosition({ top, left });
            setOpenActionsSaleId(sale.id);
          }}
        ><span aria-hidden="true">⋮</span></button>
        {isOpen && saleMenuPosition && typeof document !== "undefined" && createPortal(
          <>
            <button className="batch-menu-dismiss" type="button" aria-label="Close actions menu" onClick={() => setOpenActionsSaleId("")} />
            <div className="batch-row-actions-menu revenue-sale-actions-menu" style={{ top: saleMenuPosition.top, left: saleMenuPosition.left }}>
              {actions.map((action) => (
                <button key={action.label} type="button" onClick={() => { setOpenActionsSaleId(""); action.onSelect(); }}>{action.label}</button>
              ))}
            </div>
          </>,
          document.body,
        )}
      </span>
    );
  }

  function changePaymentPage(nextPage: number) {
    setPaymentPage(nextPage);
    setPaymentLoading(true);
  }

  async function handleSaleReceiptDownload(sale: RevenueSale) {
    setReceiptError("");
    try {
      const batch = batchById.get(sale.batch_id);
      await downloadSaleReceiptPdf(sale, farmName, batch?.batch_code ?? "Batch", batch?.batch_type);
    } catch (downloadError) {
      console.error("Failed to generate sale receipt PDF:", downloadError);
      setReceiptError("Could not generate the sale receipt PDF. Please try again.");
    }
  }

  async function handleSaleReceiptPrint(sale: RevenueSale) {
    const printWindow = window.open("", "_blank");
    if (!printWindow) {
      setReceiptError("Allow pop-ups to print the receipt.");
      return;
    }
    setReceiptError("");
    try {
      const batch = batchById.get(sale.batch_id);
      await printSaleReceiptPdf(
        sale,
        farmName,
        batch?.batch_code ?? "Batch",
        batch?.batch_type,
        printWindow,
      );
    } catch (printError) {
      printWindow.close();
      console.error("Failed to prepare sale receipt for printing:", printError);
      setReceiptError("Could not open the sale receipt for printing. Please try again.");
    }
  }

  async function handlePaymentReceiptDownload(payment: SalePayment, sale: RevenueSale) {
    setReceiptError("");
    try {
      const batch = batchById.get(sale.batch_id);
      await downloadPaymentReceiptPdf(payment, {
        farmName,
        batchCode: batch?.batch_code ?? "Batch",
        batchType: batch?.batch_type,
        sale,
      });
    } catch (downloadError) {
      console.error("Failed to generate payment receipt PDF:", downloadError);
      setReceiptError("Could not generate the payment receipt PDF. Please try again.");
    }
  }

  async function handlePaymentReceiptPrint(payment: SalePayment, sale: RevenueSale) {
    const printWindow = window.open("", "_blank");
    if (!printWindow) {
      setReceiptError("Allow pop-ups to print the receipt.");
      return;
    }
    setReceiptError("");
    try {
      const batch = batchById.get(sale.batch_id);
      await printPaymentReceiptPdf(payment, {
        farmName,
        batchCode: batch?.batch_code ?? "Batch",
        batchType: batch?.batch_type,
        sale,
      }, printWindow);
    } catch (printError) {
      printWindow.close();
      console.error("Failed to prepare payment receipt for printing:", printError);
      setReceiptError("Could not open the payment receipt for printing. Please try again.");
    }
  }

  async function handleSaleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const nullableText = (key: string) => String(form.get(key) ?? "").trim() || null;
    const parsed = saleCreateSchema.safeParse({
      farmId,
      batchId: String(form.get("batchId") ?? ""),
      saleDate,
      customer: String(form.get("customer") ?? ""),
      birdsSold: Number(form.get("birdsSold") || 0),
      totalWeightKg: Number(form.get("totalWeightKg") || 0),
      priceBasis: String(form.get("priceBasis") ?? ""),
      priceKes: Number(form.get("priceKes") || 0),
      paidKes: Number(form.get("paidKes") || 0),
      receiptNumber: nullableText("receiptNumber"),
      remarks: nullableText("remarks"),
    });
    if (!parsed.success) {
      setSaleError(parsed.error.issues.map((issue) => issue.message).join(" "));
      return;
    }

    setSaleBusy(true);
    setSaleError("");
    try {
      await request<{ data: RevenueSale }>("/api/sales", {
        method: "POST",
        body: JSON.stringify(parsed.data),
        headers: { "Idempotency-Key": crypto.randomUUID() },
      });
      setSaleDialogOpen(false);
      onFeedback(parsed.data.paidKes > 0
        ? "Sale and initial payment recorded. The payment was added to the cashbook."
        : "Sale recorded successfully.");
      setRefreshKey((current) => current + 1);
    } catch (createError) {
      setSaleError(createError instanceof Error ? createError.message : "Could not record sale.");
    } finally {
      setSaleBusy(false);
    }
  }

  async function handlePaymentCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!paymentSale) return;
    const form = new FormData(event.currentTarget);
    const parsed = salePaymentCreateSchema.safeParse({
      farmId,
      paymentDate,
      amountKes: Number(form.get("amountKes") || 0),
      reference: String(form.get("reference") ?? "").trim() || null,
    });
    if (!parsed.success) {
      setPaymentError(parsed.error.issues.map((issue) => issue.message).join(" "));
      return;
    }

    setPaymentBusy(true);
    setPaymentError("");
    try {
      const { data: recordedPayment } = await request<{ data: SalePayment }>(
        `/api/sales/${encodeURIComponent(paymentSale.id)}/payments`,
        {
          method: "POST",
          body: JSON.stringify(parsed.data),
          headers: { "Idempotency-Key": crypto.randomUUID() },
        },
      );
      setPaymentSale(null);
      onFeedback(
        `Payment of ${formatKes(parsed.data.amountKes)} recorded and added to the cashbook. Reference: ${formatPaymentReference(recordedPayment)}.`,
      );
      setRefreshKey((current) => current + 1);
    } catch (createError) {
      setPaymentError(createError instanceof Error ? createError.message : "Could not record payment.");
    } finally {
      setPaymentBusy(false);
    }
  }

  if (selectedDetail) {
    const sale = selectedDetail.sale;
    const batch = batchById.get(sale.batch_id);
    const paymentDetail = selectedDetail.type === "payment" ? selectedDetail : null;
    const isPayment = paymentDetail !== null;
    const payment = paymentDetail?.payment ?? null;
    return (
      <div className={`revenue-workspace revenue-workspace-${revenueMode}`}>
        <div className="page-heading record-detail-heading revenue-detail-heading">
          <div>
            <p className="eyebrow">{isPayment ? "PAYMENT DETAILS" : "SALE DETAILS"}</p>
            <h1>{isPayment ? "Payment receipt" : sale.customer}</h1>
            <p className="page-subtitle">
              {isPayment
                ? `${shortDate(payment?.payment_date ?? sale.sale_date)} · ${batch?.batch_code ?? "Batch"}`
                : `${shortDate(sale.sale_date)} · ${batch?.batch_code ?? "Batch"}`}
            </p>
          </div>
          <div className="record-detail-actions">
            {isPayment && (
              <>
                <button className="button button-quiet" type="button" onClick={() => openSaleDetails(sale)}>Sale details</button>
                <button className="button button-quiet" type="button" onClick={() => openPaymentDialog(sale)}>Payment history</button>
              </>
            )}
            <button className="button button-quiet" type="button" onClick={() => setSelectedDetail(null)}>Back to revenue</button>
          </div>
        </div>
        <section className="content-card record-detail-card revenue-record-detail">
          {canViewPaymentHistory && (
            <div className="record-detail-status">
              <span className={`revenue-status-pill ${sale.payment_status}`}>
                {sale.payment_status === "partial" ? "Partial" : sale.payment_status}
              </span>
              {isPayment && <span className="revenue-status-pill paid">Payment received</span>}
            </div>
          )}
          {isPayment && payment ? (
            <>
              <section className="record-detail-section">
                <h2>Transaction information</h2>
                <dl className="record-detail-grid">
                  <RevenueDetailField label="Buyer" value={sale.customer} />
                  <RevenueDetailField label="Payment date" value={shortDate(payment.payment_date)} />
                  <RevenueDetailField label="Amount received" value={formatKes(Number(payment.amount_kes))} />
                  <RevenueDetailField label="Reference" value={formatPaymentReference(payment)} />
                  <RevenueDetailField label="Related sale" value={sale.receipt_number ?? sale.id.slice(0, 8).toUpperCase()} />
                  <RevenueDetailField label="Sale date" value={shortDate(sale.sale_date)} />
                  <RevenueDetailField label="Batch" value={batch?.batch_code ?? "—"} />
                  <RevenueDetailField label="Poultry type" value={batch?.batch_type ?? "—"} />
                  <RevenueDetailField label="Recorded at (EAT)" value={dateTimeInNairobi(payment.created_at)} />
                </dl>
              </section>
              <section className="record-detail-section">
                <h2>Related sale balance</h2>
                <dl className="record-detail-grid">
                  <RevenueDetailField label="Sale total" value={formatKes(sale.amount_kes)} />
                  <RevenueDetailField label="Current amount received" value={formatKes(sale.paid_kes)} />
                  <RevenueDetailField label="Current outstanding balance" value={formatKes(sale.outstanding_kes)} />
                </dl>
                <p className="record-detail-note">The balance shown is current and may include payments recorded after this transaction.</p>
              </section>
            </>
          ) : (
            <>
              <section className="record-detail-section">
                <h2>Sale information</h2>
                <dl className="record-detail-grid">
                  <RevenueDetailField label="Buyer" value={sale.customer} />
                  <RevenueDetailField label="Sale date" value={shortDate(sale.sale_date)} />
                  <RevenueDetailField label="Sale reference" value={sale.receipt_number ?? "—"} />
                  <RevenueDetailField label="Batch" value={batch?.batch_code ?? "—"} />
                  <RevenueDetailField label="Poultry type" value={batch?.batch_type ?? "—"} />
                  <RevenueDetailField label="Recorded at (EAT)" value={dateTimeInNairobi(sale.created_at)} />
                  <RevenueDetailField label="Quantity sold" value={`${formatNumber(sale.birds_sold)} birds`} />
                  <RevenueDetailField label="Live weight" value={`${formatNumber(sale.total_weight_kg, 2)} kg`} />
                  {canViewPaymentHistory && <>
                    <RevenueDetailField label="Price basis" value={sale.price_basis ?? "—"} />
                    <RevenueDetailField label="Price per unit" value={sale.price_kes === null ? "—" : formatKes(sale.price_kes)} />
                  </>}
                  <RevenueDetailField label="Notes" value={sale.remarks ?? "—"} />
                </dl>
              </section>
              {canViewPaymentHistory && (
                <section className="record-detail-section">
                  <h2>Payment summary</h2>
                  <dl className="record-detail-grid">
                    <RevenueDetailField label="Sale total" value={formatKes(sale.amount_kes)} />
                    <RevenueDetailField label="Amount received" value={formatKes(sale.paid_kes)} />
                    <RevenueDetailField label="Outstanding balance" value={formatKes(sale.outstanding_kes)} />
                  </dl>
                  <button className="revenue-action-link primary" type="button" onClick={() => openPaymentDialog(sale)}>View payment history</button>
                </section>
              )}
            </>
          )}
          {canDownloadReceipts && (
            <div className="record-detail-receipt-actions">
              <button
                className="button button-primary"
                type="button"
                onClick={() => {
                  if (payment) void handlePaymentReceiptDownload(payment, sale);
                  else void handleSaleReceiptDownload(sale);
                }}
              >
                Download receipt PDF
              </button>
              <button
                className="button button-quiet"
                type="button"
                onClick={() => {
                  if (payment) void handlePaymentReceiptPrint(payment, sale);
                  else void handleSaleReceiptPrint(sale);
                }}
              >
                Print receipt
              </button>
            </div>
          )}
          {receiptError && <p className="inline-error" role="alert">{receiptError}</p>}
        </section>
      </div>
    );
  }

  const pageCopy = revenueMode === "accountant"
    ? {
      eyebrow: "FINANCE CONTROL",
      title: "Revenue & reconciliation",
      subtitle: "Review sales, customer receipts and balances that need follow-up.",
    }
    : revenueMode === "manager-finance"
      ? {
        eyebrow: "MANAGER SALES & FINANCE",
        title: "Revenue overview",
        subtitle: "Review sales performance and financial details available to your account.",
      }
      : revenueMode === "operations"
      ? {
        eyebrow: "SALES OPERATIONS",
        title: "Sales activity",
        subtitle: "Track sale volumes and batch activity. Financial amounts are restricted for this role.",
      }
      : {
        eyebrow: "FARM FINANCES",
        title: "Revenue overview",
        subtitle: "Monitor sales, cash received and outstanding customer balances.",
      };

  return (
    <div className={`revenue-workspace revenue-workspace-${revenueMode}`}>
      <div className={`page-heading revenue-page-heading revenue-page-heading-${revenueMode}`}>
        <div>
          <p className="eyebrow">{pageCopy.eyebrow}</p>
          <h1>{pageCopy.title}</h1>
          <p className="page-subtitle">{pageCopy.subtitle}</p>
        </div>
        <button
          className="button button-primary"
          type="button"
          onClick={openSaleDialog}
          disabled={!canCreateSales || loadingBatches || !runningBatches.length}
          title={!runningBatches.length ? "Create a running batch before recording sales." : undefined}
        >
          Record sale
        </button>
      </div>

      {!canCreateSales && !canRecordPayments && canViewPaymentHistory && (
        <div className="revenue-permission-note">
          {revenueMode === "accountant"
            ? "You can review and reconcile transactions. Sale entry is restricted for this account."
            : "You can view revenue and payment history but cannot record financial transactions."}
        </div>
      )}
      {revenueMode === "operations" && (
        <div className="revenue-role-banner">
          <span className="revenue-role-banner-icon"><Icon name="sales" /></span>
          <div>
            <strong>Operational sales view</strong>
            <p>Sale volumes and batch details are available here. Prices, payments and balances are reserved for finance-authorized roles.</p>
          </div>
          {canCreateSales && <span className="revenue-role-banner-tag">Sale entry enabled</span>}
        </div>
      )}
      {canCreateSales && !canRecordPayments && canViewPaymentHistory && (
        <div className="revenue-permission-note">
          {revenueMode === "accountant"
            ? canRecordPayments
              ? "You can create sales and record customer payments."
              : "You can create sales. Payment entry is not enabled for this account."
            : "You can record sales. Only finance-authorized roles can record payments."}
        </div>
      )}

      <section className={`metric-grid revenue-summary-grid ${!canViewPaymentHistory ? "revenue-summary-grid-single" : ""}`} aria-label="Revenue summary">
        {canViewPaymentHistory
          ? <Metric icon="sales" label="Sales" value={formatKes(visibleSummary.sales_kes)} note={`${formatNumber(visibleSummary.sale_count)} ${visibleSummary.sale_count === 1 ? "ledger entry" : "ledger entries"} in this view`} tone="gold" />
          : <Metric icon="sales" label="Sales recorded" value={formatNumber(visibleSummary.sale_count)} note="Sale transactions in this view" tone="gold" />}
        {canViewPaymentHistory && (
          <>
            <Metric icon="cash" label="Received" value={formatKes(visibleSummary.received_kes)} note="Payments recorded for these sales" tone="green" />
            <Metric icon="cash" label="Outstanding" value={formatKes(visibleSummary.outstanding_kes)} note="Remaining customer balances" tone="blue" />
          </>
        )}
      </section>
      {canViewPaymentHistory && visibleSummary.unreconciled_paid_kes !== 0 && (
        <div className="notice" role="status">
          Unreconciled historical paid adjustments: <strong>{formatKes(visibleSummary.unreconciled_paid_kes)}</strong>.
          This amount is excluded from received cash and outstanding balances until reviewed.
        </div>
      )}

      <section className="content-card revenue-filter-card" aria-label="Revenue filters">
        <div className="revenue-filter-grid">
          <label>From<input type="date" value={filters.from} max={filters.to || undefined} onChange={(event) => updateFilter("from", event.target.value)} /></label>
          <label>To<input type="date" value={filters.to} min={filters.from || undefined} onChange={(event) => updateFilter("to", event.target.value)} /></label>
          <label>Batch<select value={filters.batchId} onChange={(event) => updateFilter("batchId", event.target.value)}><option value="">All batches</option>{batches.map((batch) => <option key={batch.id} value={batch.id}>{batch.batch_code}</option>)}</select></label>
          {canViewPaymentHistory && <label>Payment status<select value={filters.paymentStatus} onChange={(event) => updateFilter("paymentStatus", event.target.value as RevenueFilters["paymentStatus"])}><option value="">All statuses</option><option value="paid">Paid</option><option value="partial">Partially paid</option><option value="unpaid">Unpaid</option></select></label>}
          <label className="revenue-search-field">Buyer<input type="search" maxLength={128} value={filters.search} onChange={(event) => updateFilter("search", event.target.value)} placeholder="Search buyers" /></label>
          <button className="revenue-reset-button" type="button" onClick={resetFilters}>Reset filters</button>
        </div>
      </section>

      <section className="content-card table-card revenue-ledger-card">
        <div className="table-toolbar">
          <div>
            <h2 className="table-title">{revenueMode === "operations" ? "Sales activity" : revenueMode === "accountant" ? "Receipts & sales ledger" : "Sales ledger"}</h2>
            <p className="table-subtitle">{revenueMode === "operations"
              ? "Recorded sale volumes and closed-batch adjustments matching your filters"
              : "Sales, payment status and closed-batch adjustments matching your filters"}</p>
          </div>
          <span className="table-hint">{formatNumber(pagination.total)} {pagination.total === 1 ? "entry" : "entries"}</span>
        </div>
        {displayError && <div className="notice error-notice revenue-error" role="alert">{displayError}</div>}
        {receiptError && <p className="inline-error" role="alert">{receiptError}</p>}
        {dateRangeError ? (
          <div className="empty-inline" role="status">Update the date range to view revenue.</div>
        ) : loading ? (
          <div className="empty-inline" role="status">Loading revenue…</div>
        ) : rows.length ? (
          <>
            <div className="table-scroll revenue-desktop-ledger">
              <table>
                <thead><tr><th>Batch</th><th>Date</th><th>Buyer / entry</th><th>Quantity</th>{canViewPaymentHistory && <><th>Sales</th><th>Received</th><th>Outstanding</th><th>Status</th></>}<th>Actions</th></tr></thead>
                <tbody>
                  {rows.map((sale) => (
                    <tr key={sale.id} className={sale.is_adjustment ? "revenue-adjustment-row" : ""}>
                      <td><span className="table-batch revenue-batch-cell"><span className={`table-batch-mark ${batchById.get(sale.batch_id)?.batch_type === "Broiler" ? "broiler" : "kienyeji"}`}><Icon name="bird" /></span><span><strong>{batchNames.get(sale.batch_id) ?? "—"}</strong><small>{batchById.get(sale.batch_id)?.batch_type ?? "Batch"}</small></span></span></td>
                      <td>{shortDate(sale.sale_date)}</td>
                      <td><span className="revenue-buyer-cell"><strong>{sale.customer}</strong><small>{sale.is_adjustment ? sale.remarks : sale.receipt_number || "Sale"}</small></span></td>
                      <td><span className="revenue-quantity-cell"><strong>{formatNumber(sale.birds_sold)} birds</strong><small>{formatNumber(sale.total_weight_kg, 2)} kg</small></span></td>
                      {canViewPaymentHistory && <>
                        <td>{formatKes(sale.amount_kes)}</td>
                        <td>{formatKes(sale.paid_kes)}</td>
                        <td className={sale.outstanding_kes > 0 ? "revenue-due-value" : ""}>{formatKes(sale.outstanding_kes)}</td>
                        <td><span className={`revenue-status-pill ${sale.payment_status}`}>{sale.payment_status === "partial" ? "Partial" : sale.payment_status}</span>{sale.is_adjustment && <span className="revenue-adjustment-tag">Adjustment</span>}</td>
                      </>}
                      <td>{renderSaleActions(sale)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="revenue-mobile-ledger">
              {rows.map((sale) => (
                <article className={`revenue-mobile-card ${sale.is_adjustment ? "adjustment" : ""}`} key={sale.id}>
                  <div className="revenue-mobile-card-top">
                    <div><strong>{sale.customer}</strong><small>{shortDate(sale.sale_date)} · {batchNames.get(sale.batch_id) ?? "Batch"}</small></div>
                    {canViewPaymentHistory && <span className={`revenue-status-pill ${sale.payment_status}`}>{sale.payment_status === "partial" ? "Partial" : sale.payment_status}</span>}
                  </div>
                  {sale.is_adjustment && <p className="revenue-adjustment-reason">{sale.remarks}</p>}
                  <div className="revenue-mobile-values">
                    {canViewPaymentHistory && <>
                      <span><small>Sales</small><strong>{formatKes(sale.amount_kes)}</strong></span>
                      <span><small>Received</small><strong>{formatKes(sale.paid_kes)}</strong></span>
                      <span><small>Outstanding</small><strong className={sale.outstanding_kes > 0 ? "revenue-due-value" : ""}>{formatKes(sale.outstanding_kes)}</strong></span>
                    </>}
                  </div>
                  <div className="revenue-mobile-card-bottom">
                    <span>{formatNumber(sale.birds_sold)} birds · {formatNumber(sale.total_weight_kg, 2)} kg</span>
                    {renderSaleActions(sale)}
                  </div>
                </article>
              ))}
            </div>
          </>
        ) : (
          <div className="revenue-empty-state">
            <span className="revenue-empty-icon"><Icon name="sales" /></span>
            <strong>{displayError ? "Revenue could not be loaded" : "No sales in this view"}</strong>
            <p>{displayError ? "Check your connection and try again." : "Try changing the filters or record a sale for a running batch."}</p>
            {displayError && <button className="revenue-action-link primary" type="button" onClick={() => setRefreshKey((current) => current + 1)}>Try again</button>}
            {!displayError && canCreateSales && runningBatches.length > 0 && <button className="button button-primary" type="button" onClick={openSaleDialog}>Record sale</button>}
          </div>
        )}
        {!dateRangeError && !loading && rows.length > 0 && (
          <PaginationControls pagination={pagination} onPageChange={setPage} onNextPage={goToNextPage} />
        )}
      </section>

      {saleDialogOpen && (
        <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setSaleDialogOpen(false); }}>
          <section className="dialog-card revenue-dialog-card" role="dialog" aria-modal="true" aria-labelledby="sale-dialog-title">
            <div className="dialog-heading">
              <div><p className="eyebrow">REVENUE</p><h2 id="sale-dialog-title">Record a sale</h2><p className="dialog-description">Record the sale and any amount received today.</p></div>
              <button className="dialog-close" type="button" aria-label="Close dialog" onClick={() => setSaleDialogOpen(false)}>×</button>
            </div>
            <form className="form-stack dialog-form" onSubmit={handleSaleCreate}>
              <div className="form-grid">
                <label className="field-span">Running batch<select name="batchId" required defaultValue={runningBatches[0]?.id ?? ""}><option value="" disabled>Select a batch</option>{runningBatches.map((batch) => <option key={batch.id} value={batch.id}>{batch.batch_code}{batch.house ? ` · ${batch.house}` : ""}</option>)}</select></label>
                <label>Sale date<input type="date" required value={saleDate} onChange={(event) => setSaleDate(event.target.value)} /></label>
                <label>Buyer<input name="customer" required maxLength={128} autoFocus placeholder="Buyer name" /></label>
                <label>Birds sold<input name="birdsSold" type="number" min="1" step="1" required /></label>
                <label><span className="revenue-field-label">Total live weight <small>kg</small></span><input name="totalWeightKg" type="number" min="0.001" step="0.001" required /></label>
                <label>Price basis<select name="priceBasis" defaultValue="Bird"><option value="Bird">Per bird</option><option value="Kg">Per kilogram</option></select></label>
                <label><span className="revenue-field-label">Price per unit <small>KES</small></span><input name="priceKes" type="number" min="0" step="0.01" required /></label>
                {canRecordPayments && <label><span className="revenue-field-label">Received now <small>KES · optional</small></span><input name="paidKes" type="number" min="0" step="0.01" defaultValue="0" /></label>}
                <label>Receipt reference<input name="receiptNumber" maxLength={64} placeholder="Optional" /></label>
                <label className="field-span">Notes<input name="remarks" maxLength={2000} placeholder="Optional sale details" /></label>
              </div>
              {saleError && <p className="inline-error" role="alert">{saleError}</p>}
              <div className="dialog-actions"><button type="button" className="button button-quiet" onClick={() => setSaleDialogOpen(false)}>Cancel</button><button type="submit" className="button button-primary" disabled={saleBusy}>{saleBusy ? "Saving…" : "Save sale"}</button></div>
            </form>
          </section>
        </div>
      )}

      {paymentSale && canViewPaymentHistory && (
        <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setPaymentSale(null); }}>
          <section className="dialog-card revenue-dialog-card payment-dialog-card" role="dialog" aria-modal="true" aria-labelledby="payment-dialog-title">
            <div className="dialog-heading">
              <div><p className="eyebrow">PAYMENT HISTORY</p><h2 id="payment-dialog-title">{paymentSale.customer}</h2><p className="dialog-description">{shortDate(paymentSale.sale_date)} · {batchNames.get(paymentSale.batch_id) ?? "Batch"}</p></div>
              <button className="dialog-close" type="button" aria-label="Close dialog" onClick={() => setPaymentSale(null)}>×</button>
            </div>
            <div className="payment-balance-strip">
              <span><small>Sale</small><strong>{formatKes(paymentSale.amount_kes)}</strong></span>
              <span><small>Received</small><strong>{formatKes(paymentSale.paid_kes)}</strong></span>
              <span><small>Due</small><strong>{formatKes(paymentSale.outstanding_kes)}</strong></span>
            </div>
            <section className="payment-history-section" aria-label="Recorded payments">
              <h3>Recorded payments</h3>
              {paymentLoading ? <p className="empty-inline">Loading payment history…</p> : paymentHistory.length ? (
                <ul className="payment-history-list">
                  {paymentHistory.map((payment) => (
                    <li key={payment.id}><span><strong>{shortDate(payment.payment_date)}</strong><small>Recorded {dateTimeInNairobi(payment.created_at)}</small><small>Reference: {formatPaymentReference(payment)}</small></span><strong>{formatKes(Number(payment.amount_kes))}</strong><button type="button" className="revenue-action-link" onClick={() => openPaymentDetails(paymentSale, payment)}>Details</button>{canDownloadReceipts && <><button type="button" className="revenue-action-link" aria-label={`Download payment receipt for ${shortDate(payment.payment_date)}`} onClick={() => void handlePaymentReceiptDownload(payment, paymentSale)}>PDF</button><button type="button" className="revenue-action-link" aria-label={`Print payment receipt for ${shortDate(payment.payment_date)}`} onClick={() => void handlePaymentReceiptPrint(payment, paymentSale)}>Print</button></>}</li>
                  ))}
                </ul>
              ) : <p className="empty-inline">No payment transactions recorded yet.</p>}
              {!paymentLoading && paymentHistory.length > 0 && (
                <PaginationControls pagination={paymentPagination} onPageChange={changePaymentPage} />
              )}
            </section>
            {paymentError && <p className="inline-error" role="alert">{paymentError}</p>}
            {receiptError && <p className="inline-error" role="alert">{receiptError}</p>}
            {canRecordPayments && paymentSale.outstanding_kes > 0 && (
              <form className="form-stack payment-entry-form" onSubmit={handlePaymentCreate}>
                <h3>Record a payment</h3>
                <div className="form-grid">
                  <label>Payment date<input type="date" required value={paymentDate} onChange={(event) => setPaymentDate(event.target.value)} /></label>
                  <label><span className="revenue-field-label">Amount received <small>KES</small></span><input name="amountKes" type="number" min="0.01" max={paymentSale.outstanding_kes} step="0.01" defaultValue={paymentSale.outstanding_kes} required /></label>
                  <label className="field-span">Reference<input name="reference" maxLength={64} placeholder="Leave blank to generate a temporary reference" /></label>
                </div>
                <div className="dialog-actions"><button type="button" className="button button-quiet" onClick={() => setPaymentSale(null)}>Cancel</button><button type="submit" className="button button-primary" disabled={paymentBusy}>{paymentBusy ? "Saving…" : "Record payment"}</button></div>
              </form>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
