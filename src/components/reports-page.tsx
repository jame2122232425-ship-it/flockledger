"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@/components/app-icon";
import { request, type PageMetadata } from "@/lib/client/request";
import { formatKes, formatNumber, shortDate } from "@/lib/format";
import { useConfirmation } from "@/contexts/confirmation-context";

type ReportCategory =
  | "executive"
  | "batch_performance"
  | "daily_operations"
  | "growth_flock_performance"
  | "feed_inventory"
  | "poultry_health"
  | "financial_performance"
  | "employee_activity"
  | "general";

type DataCompleteness = "complete" | "partially_complete" | "provisional" | "unavailable" | "reconciliation_required";

interface FarmReport {
  id: string;
  farm_id: string;
  category: ReportCategory;
  reporting_period_start: string;
  reporting_period_end: string;
  title: string;
  summary: string | null;
  data: Record<string, unknown>;
  data_completeness: DataCompleteness;
  generated_at: string;
  generated_by: string | null;
  generated_by_name?: string | null;
  generated_by_role?: string | null;
  generation_method: "manual" | "scheduled";
  file_url: string | null;
  report_version: number;
}

interface ReportSchedule {
  id: string;
  farm_id: string;
  schedule_name: string;
  category: ReportCategory;
  frequency: "daily" | "weekly" | "monthly" | "quarterly" | "yearly";
  recipients: string[];
  reporting_period_offset: number;
  active: boolean;
  last_run_at: string | null;
  last_run_status: "success" | "failed" | "pending" | null;
  last_run_error: string | null;
  next_run_at: string | null;
  created_at: string;
  updated_at: string;
}

interface PaginatedResponse<T> {
  data: T[];
  pagination: PageMetadata;
}

const CATEGORY_LABELS: Record<ReportCategory, string> = {
  executive: "Executive",
  batch_performance: "Batch Performance",
  daily_operations: "Daily Operations",
  growth_flock_performance: "Growth / Flock Performance",
  feed_inventory: "Feed / Inventory",
  poultry_health: "Poultry Health",
  financial_performance: "Financial Performance",
  employee_activity: "Employee Activity",
  general: "General Farm Report",
};

const COMPLETENESS_LABELS: Record<DataCompleteness, string> = {
  complete: "Complete",
  partially_complete: "Partial",
  provisional: "Provisional",
  unavailable: "Unavailable",
  reconciliation_required: "Reconciliation Required",
};

const COMPLETENESS_TONES: Record<DataCompleteness, "green" | "gold" | "blue" | "lilac" | "red"> = {
  complete: "green",
  partially_complete: "gold",
  provisional: "blue",
  unavailable: "lilac",
  reconciliation_required: "red",
};

function formatCategory(category: ReportCategory): string {
  return CATEGORY_LABELS[category] ?? category;
}

function formatFrequency(freq: string): string {
  return freq.charAt(0).toUpperCase() + freq.slice(1).replace("_", " ");
}

function reportGenerator(report: FarmReport) {
  if (!report.generated_by) {
    return { name: "System", role: report.generation_method === "scheduled" ? "Scheduled report" : "Automated" };
  }
  return {
    name: report.generated_by_name || `User ${report.generated_by.slice(0, 8)}`,
    role: report.generated_by_role
      ? `Current role: ${report.generated_by_role.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase())}`
      : "No longer a farm member",
  };
}

function getCompletenessBadge(completeness: DataCompleteness) {
  const tone = COMPLETENESS_TONES[completeness];
  return (
    <span className={`badge badge-${tone}`}>{COMPLETENESS_LABELS[completeness]}</span>
  );
}

const HIDDEN_REPORT_KEYS = new Set([
  "farm_id", "batch_id", "reporting_period_start", "reporting_period_end",
  "generated_at", "data_completeness",
]);

function reportLabel(value: string) {
  return value.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function reportValue(label: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") {
    if (/(?:_kes|revenue|cash_collected|receivables|cost_per_bird|profit_per_bird)/i.test(label)) return formatKes(value);
    if (/_percent$|margin_percent|survival_rate_percent/i.test(label)) return `${formatNumber(value, 2)}%`;
    if (/_kg$/i.test(label)) return `${formatNumber(value, 2)} kg`;
    return formatNumber(value, 2);
  }
  if (typeof value === "string") {
    if (/^\d{4}-\d\d-\d\d(?:T.*)?$/.test(value)) return shortDate(value);
    return value.replace(/_/g, " ");
  }
  return "Details";
}

function ReportDataTable({ rows }: { rows: Record<string, unknown>[] }) {
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row).filter((key) =>
    !HIDDEN_REPORT_KEYS.has(key.toLowerCase()) && !key.toLowerCase().endsWith("_id"),
  )))];
  if (!rows.length || !columns.length) return <div className="report-data-empty">No records are available in this section.</div>;
  return <div className="report-data-table-wrap"><table className="report-data-table"><thead><tr>{columns.map((key) => <th key={key}>{reportLabel(key)}</th>)}</tr></thead><tbody>{rows.map((row, index) => <tr key={String(row.id ?? row.batch_code ?? index)}>{columns.map((key) => <td key={key}>{reportValue(key, row[key])}</td>)}</tr>)}</tbody></table></div>;
}

function ReportDataSection({ label, value }: { label: string; value: unknown }) {
  if (Array.isArray(value)) {
    if (!value.length) return <section className="report-detail-section"><h3>{reportLabel(label)}</h3><div className="report-data-empty">No records match this report section for the selected period.</div></section>;
    if (value.every((row) => row && typeof row === "object" && !Array.isArray(row))) return <section className="report-detail-section"><h3>{reportLabel(label)}</h3><ReportDataTable rows={value as Record<string, unknown>[]}/></section>;
    return <section className="report-detail-section"><h3>{reportLabel(label)}</h3><ul className="report-data-list">{value.map((item, index) => <li key={index}>{reportValue(label, item)}</li>)}</ul></section>;
  }
  if (value && typeof value === "object") return <section className="report-detail-section"><h3>{reportLabel(label)}</h3><ReportDataView data={value as Record<string, unknown>} /></section>;
  return <div className="report-metric"><span>{reportLabel(label)}</span><strong>{reportValue(label, value)}</strong></div>;
}

function ReportDataView({ data }: { data: Record<string, unknown> }) {
  const entries = Object.entries(data).filter(([key]) => !HIDDEN_REPORT_KEYS.has(key.toLowerCase()) && !key.toLowerCase().endsWith("_id"));
  if (!entries.length) return <div className="report-data-empty">No report details are available.</div>;
  return <div className="report-data-view">
    <div className="report-metric-grid">{entries.filter(([, value]) => value === null || typeof value !== "object").map(([key, value]) => <ReportDataSection key={key} label={key} value={value}/>)}</div>
    {entries.filter(([, value]) => value !== null && typeof value === "object").map(([key, value]) => <ReportDataSection key={key} label={key} value={value}/>) }
  </div>;
}

export function ReportsPage({ farmId }: { farmId: string }) {
  const [view, setView] = useState<"reports" | "schedules">("reports");
  const [selectedReport, setSelectedReport] = useState<FarmReport | null>(null);
  const [openReportMenuId, setOpenReportMenuId] = useState("");
  const [reportMenuPosition, setReportMenuPosition] = useState<{ top: number; left: number } | null>(null);
  // Reports list state
  const [reports, setReports] = useState<FarmReport[]>([]);
  const [reportsPagination, setReportsPagination] = useState<PageMetadata>({ page: 1, pageSize: 20, total: 0, hasMore: false });
  const [reportsLoading, setReportsLoading] = useState(true);
  const [reportsError, setReportsError] = useState<string | null>(null);

  // Schedules list state
  const [schedules, setSchedules] = useState<ReportSchedule[]>([]);
  const [schedulesPagination, setSchedulesPagination] = useState<PageMetadata>({ page: 1, pageSize: 20, total: 0, hasMore: false });
  const [schedulesLoading, setSchedulesLoading] = useState(true);
  const [schedulesError, setSchedulesError] = useState<string | null>(null);

  // Dialog state
  const [dialog, setDialog] = useState<"generate" | "schedule" | null>(null);
  const [dialogError, setDialogError] = useState("");
  const [generating, setGenerating] = useState(false);
  const [scheduling, setScheduling] = useState(false);

  // Form state for generate report
  const [generateForm, setGenerateForm] = useState({
    category: "executive" as ReportCategory,
    periodStart: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().split("T")[0],
    periodEnd: new Date().toISOString().split("T")[0],
    title: "",
  });

  // Form state for create schedule
  const [scheduleForm, setScheduleForm] = useState({
    scheduleName: "",
    category: "executive" as ReportCategory,
    frequency: "weekly" as "daily" | "weekly" | "monthly" | "quarterly" | "yearly",
    recipients: "" as string,
    reporting_period_offset: 1,
    is_active: true,
  });

  // Refs for focus management
  const generateDialogRef = useRef<HTMLDialogElement>(null);
  const scheduleDialogRef = useRef<HTMLDialogElement>(null);
  const reportDetailDialogRef = useRef<HTMLDialogElement>(null);
  const firstGenerateFocusRef = useRef<HTMLSelectElement>(null);
  const firstScheduleFocusRef = useRef<HTMLInputElement>(null);

  // Fetch reports
  const fetchReports = useCallback(async (page = 1, append = false) => {
    setReportsLoading(true);
    setReportsError(null);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: "20" });
      const result = await request<PaginatedResponse<FarmReport>>(`/api/farms/${encodeURIComponent(farmId)}/reports?${params.toString()}`);
      setReports((current) => append ? [...current, ...result.data] : result.data);
      setReportsPagination(result.pagination);
    } catch (error) {
      setReportsError(error instanceof Error ? error.message : "Could not load reports.");
    } finally {
      setReportsLoading(false);
    }
  }, [farmId]);

  // Fetch schedules
  const fetchSchedules = useCallback(async (page = 1, append = false) => {
    setSchedulesLoading(true);
    setSchedulesError(null);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: "20" });
      const result = await request<PaginatedResponse<ReportSchedule>>(`/api/farms/${encodeURIComponent(farmId)}/report-schedules?${params.toString()}`);
      setSchedules((current) => append ? [...current, ...result.data] : result.data);
      setSchedulesPagination(result.pagination);
    } catch (error) {
      setSchedulesError(error instanceof Error ? error.message : "Could not load schedules.");
    } finally {
      setSchedulesLoading(false);
    }
  }, [farmId]);

  useEffect(() => {
    fetchReports(1);
    fetchSchedules(1);
  }, [fetchReports, fetchSchedules]);

  useEffect(() => {
    const element = generateDialogRef.current;
    if (!element) return;
    if (dialog === "generate" && !element.open) element.showModal();
    else if (dialog !== "generate" && element.open) element.close();
  }, [dialog]);

  useEffect(() => {
    const element = scheduleDialogRef.current;
    if (!element) return;
    if (dialog === "schedule" && !element.open) element.showModal();
    else if (dialog !== "schedule" && element.open) element.close();
  }, [dialog]);

  useEffect(() => {
    const element = reportDetailDialogRef.current;
    if (!element) return;
    if (selectedReport && !element.open) element.showModal();
    else if (!selectedReport && element.open) element.close();
  }, [selectedReport]);

  // Handle generate report submit
  const handleGenerateSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setDialogError("");
    setGenerating(true);

    try {
      const body = {
        category: generateForm.category,
        periodStart: new Date(generateForm.periodStart).toISOString(),
        periodEnd: new Date(generateForm.periodEnd + "T23:59:59").toISOString(),
        title: generateForm.title.trim() || undefined,
      };

      const result = await request<{ data: FarmReport; message: string }>(`/api/farms/${encodeURIComponent(farmId)}/reports`, {
        method: "POST",
        body: JSON.stringify(body),
      });

      if (result.data) {
        setDialog(null);
        setGenerateForm({
          category: "executive",
          periodStart: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().split("T")[0],
          periodEnd: new Date().toISOString().split("T")[0],
          title: "",
        });
        fetchReports(1);
      }
    } catch (error) {
      setDialogError(error instanceof Error ? error.message : "Could not generate report.");
    } finally {
      setGenerating(false);
    }
  };

  // Handle create schedule submit
  const handleScheduleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setDialogError("");
    setScheduling(true);

    try {
      const body = {
        scheduleName: scheduleForm.scheduleName.trim(),
        category: scheduleForm.category,
        frequency: scheduleForm.frequency,
        recipients: scheduleForm.recipients.split(",").map((r) => r.trim()).filter(Boolean),
        reporting_period_offset: scheduleForm.reporting_period_offset,
        is_active: scheduleForm.is_active,
      };

      const result = await request<{ data: ReportSchedule; message: string }>(`/api/farms/${encodeURIComponent(farmId)}/report-schedules`, {
        method: "POST",
        body: JSON.stringify(body),
      });

      if (result.data) {
        setDialog(null);
        setScheduleForm({
          scheduleName: "",
          category: "executive",
          frequency: "weekly",
          recipients: "",
          reporting_period_offset: 1,
          is_active: true,
        });
        fetchSchedules(1);
      }
    } catch (error) {
      setDialogError(error instanceof Error ? error.message : "Could not create schedule.");
    } finally {
      setScheduling(false);
    }
  };

  // Open dialog with focus management
  const openGenerateDialog = () => {
    setDialog("generate");
    setDialogError("");
    setTimeout(() => firstGenerateFocusRef.current?.focus(), 0);
  };

  const openScheduleDialog = () => {
    setDialog("schedule");
    setDialogError("");
    setView("schedules");
    setTimeout(() => firstScheduleFocusRef.current?.focus(), 0);
  };

  const closeDialog = () => {
    setDialog(null);
    setDialogError("");
  };

  const { show: showConfirmation } = useConfirmation();
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const handleDeleteReport = async (reportId: string) => {
    const report = reports.find((r) => r.id === reportId);
    const reportTitle = report?.title || "Report";
    const reportType = report?.category ? report.category.replace(/_/g, " ") : "Report";

    showConfirmation({
      title: "Delete report",
      message: "Are you sure you want to delete this report? This action cannot be undone.",
      actionName: "Delete",
      confirmLabel: "Delete",
      showAffectedItem: { type: reportType, value: reportTitle },
      onConfirm: async () => {
        setDeletingId(reportId);
        try {
          await request(`/api/farms/${encodeURIComponent(farmId)}/reports/${encodeURIComponent(reportId)}`, {
            method: "DELETE",
          });
          setReports((current) => current.filter((r) => r.id !== reportId));
          setReportsPagination((current) => ({ ...current, total: Math.max(0, current.total - 1) }));
          if (selectedReport?.id === reportId) {
            setSelectedReport(null);
          }
        } catch (error) {
          alert(error instanceof Error ? error.message : "Could not delete report.");
        } finally {
          setDeletingId(null);
        }
      },
    });
  };

  function renderReportActions(report: FarmReport) {
    const isOpen = openReportMenuId === report.id;
    const isDeleting = deletingId === report.id;
    return (
      <span className="batch-row-actions reports-row-actions">
        <button
          type="button"
          className="batch-row-actions-trigger"
          aria-label={`Actions for ${report.title}`}
          aria-haspopup="true"
          aria-expanded={isOpen}
          title="Actions"
          onClick={(event) => {
            if (isOpen) {
              setOpenReportMenuId("");
              return;
            }
            const rect = event.currentTarget.getBoundingClientRect();
            const width = 196;
            const height = 132;
            const left = Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12));
            const top = rect.bottom + height <= window.innerHeight - 12
              ? rect.bottom + 8
              : Math.max(12, rect.top - height - 8);
            setReportMenuPosition({ top, left });
            setOpenReportMenuId(report.id);
          }}
        ><span aria-hidden="true">⋮</span></button>
        {isOpen && reportMenuPosition && typeof document !== "undefined" && createPortal(
          <>
            <button className="batch-menu-dismiss" type="button" aria-label="Close actions menu" onClick={() => setOpenReportMenuId("")} />
            <div className="batch-row-actions-menu" style={{ top: reportMenuPosition.top, left: reportMenuPosition.left }}>
              <button type="button" onClick={() => { setOpenReportMenuId(""); setSelectedReport(report); }}>View report</button>
              <button type="button" onClick={() => { setOpenReportMenuId(""); window.open(`/api/farms/${encodeURIComponent(farmId)}/reports/${encodeURIComponent(report.id)}/template`, "_blank", "noopener,noreferrer"); }}>Open formatted report</button>
              <button type="button" className="menu-item-danger" disabled={isDeleting} onClick={(e) => { e.preventDefault(); setOpenReportMenuId(""); handleDeleteReport(report.id); }}>{isDeleting ? "Deleting…" : "Delete report"}</button>
            </div>
          </>,
          document.body,
        )}
      </span>
    );
  }

  return (
    <section className="reports-page" aria-labelledby="reports-heading">
      <header className="page-header">
        <div>
          <p className="eyebrow">FARM REPORTS</p>
          <h1 id="reports-heading">Performance Reports</h1>
          <p className="reports-page-description">Create, review, and schedule clear snapshots of your farm’s performance.</p>
        </div>
        <div className="page-header-actions">
          <button className="button button-secondary" type="button" onClick={openGenerateDialog}>
            <span className="button-icon"><Icon name="report" /></span>
            Generate Report
          </button>
          <button className="button button-secondary" type="button" onClick={openScheduleDialog}>
            <span className="button-icon"><Icon name="batch" /></span>
            Schedule Report
          </button>
        </div>
      </header>

      {dialogError && (
        <div className="notice error-notice" role="alert">
          {dialogError}
          <button type="button" aria-label="Dismiss error" onClick={() => setDialogError("")}>×</button>
        </div>
      )}

      <div className="reports-summary-grid" aria-label="Report overview">
        <article className="reports-summary-card"><span className="summary-icon"><Icon name="report" /></span><div><span>Saved reports</span><strong>{reportsPagination.total}</strong><small>Generated for this farm</small></div></article>
        <article className="reports-summary-card"><span className="summary-icon"><Icon name="batch" /></span><div><span>Schedules</span><strong>{schedulesPagination.total}</strong><small>Configured report schedules</small></div></article>
        <article className="reports-summary-card"><span className="summary-icon"><Icon name="batch" /></span><div><span>Active schedules</span><strong>{schedules.filter((schedule) => schedule.active).length}</strong><small>Currently enabled on this page</small></div></article>
        <article className="reports-summary-card"><span className="summary-icon"><Icon name="report" /></span><div><span>Latest report</span><strong className="summary-date">{reports[0]?.generated_at ? shortDate(reports[0].generated_at) : "—"}</strong><small>{reports[0]?.title ?? "No reports generated yet"}</small></div></article>
      </div>

      {/* Generated Reports Tab */}
      <div className="reports-tabs">
        <button
          className={`reports-tab ${view === "reports" ? "active" : ""}`}
          type="button"
          onClick={() => setView("reports")}
        >
          Generated Reports <span className="reports-tab-count">{reportsPagination.total}</span>
        </button>
        <button
          className={`reports-tab ${view === "schedules" ? "active" : ""}`}
          type="button"
          onClick={() => setView("schedules")}
        >
          Schedules <span className="reports-tab-count">{schedulesPagination.total}</span>
        </button>
      </div>

      {view === "reports" ? (
        // Reports list
        <>
          {reportsLoading ? (
            <div className="empty-inline">Loading reports…</div>
          ) : reportsError ? (
            <div className="empty-inline error"><p>{reportsError}</p></div>
          ) : reports.length === 0 ? (
            <div className="empty-inline">
              <Icon name="report" className="empty-icon" />
              <p>No reports generated yet.</p>
              <button className="button button-primary" type="button" onClick={openGenerateDialog} style={{ marginTop: "1rem" }}>
                Generate your first report
              </button>
            </div>
          ) : (
            <>
              <section className="content-card table-card reports-content-card">
                <div className="table-toolbar">
                  <div>
                    <h2 className="table-title">Generated reports</h2>
                    <p className="table-subtitle">Review saved reports and their reporting periods.</p>
                  </div>
                  <span className="table-hint">{reportsPagination.total} total</span>
                </div>
                <div className="table-scroll desktop-table-scroll reports-desktop-table">
                <table className="reports-table">
                  <thead>
                    <tr>
                      <th scope="col">Report</th>
                      <th scope="col">Category</th>
                      <th scope="col">Period</th>
                      <th scope="col">Completeness</th>
                      <th scope="col">Generated</th>
                      <th scope="col">By</th>
                      <th scope="col"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {reports.map((report) => {
                      const generator = reportGenerator(report);
                      return (
                      <tr key={report.id}>
                        <td className="report-title-cell">
                          <strong>{report.title}</strong>
                          {report.summary && <span className="report-summary">{report.summary}</span>}
                          <span className={`method-badge ${report.generation_method}`}>{report.generation_method}</span>
                        </td>
                        <td>{formatCategory(report.category)}</td>
                        <td>
                          <span className="date-range">
                            {shortDate(report.reporting_period_start)} – {shortDate(report.reporting_period_end)}
                          </span>
                        </td>
                        <td>{getCompletenessBadge(report.data_completeness)}</td>
                        <td>{shortDate(report.generated_at)}</td>
                        <td className="reports-generator-cell"><strong>{generator.name}</strong><small>{generator.role}</small></td>
                        <td>{renderReportActions(report)}</td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="mobile-list reports-mobile-list">
                {reports.map((report) => {
                  const generator = reportGenerator(report);
                  return (
                  <article className="mobile-list-card" key={report.id}>
                    <div className="mobile-list-card-top">
                      <span><strong>{report.title}</strong><small>{formatCategory(report.category)}</small></span>
                      {getCompletenessBadge(report.data_completeness)}
                    </div>
                    <div className="mobile-list-values">
                      <span><small>Period</small><strong>{shortDate(report.reporting_period_start)} – {shortDate(report.reporting_period_end)}</strong></span>
                      <span><small>Generated</small><strong>{shortDate(report.generated_at)}</strong></span>
                      <span className="reports-generator-mobile"><small>Created by</small><strong>{generator.name} · {generator.role}</strong></span>
                      <span><small>Method</small><strong>{report.generation_method}</strong></span>
                    </div>
                    <div className="mobile-list-actions">
                      <button className="button button-secondary report-open-button" type="button" onClick={() => setSelectedReport(report)}>View report</button>
                      <button className="button button-secondary" type="button" onClick={() => handleDeleteReport(report.id, report.title)}>Delete</button>
                    </div>
                  </article>
                  );
                })}
              </div>

              {reportsPagination.hasMore && (
                <div className="pagination">
                  <button
                    className="button button-secondary"
                    type="button"
                    onClick={() => fetchReports(reportsPagination.page + 1, true)}
                    disabled={reportsLoading}
                  >
                    Load more
                  </button>
                </div>
              )}
              </section>
            </>
          )}
        </>
      ) : (
        // Schedules list (visible when schedule dialog is open or via tab)
        <>
          {schedulesLoading ? (
            <div className="empty-inline">Loading schedules…</div>
          ) : schedulesError ? (
            <div className="empty-inline error"><p>{schedulesError}</p></div>
          ) : schedules.length === 0 ? (
            <div className="empty-inline">
              <Icon name="batch" className="empty-icon" />
              <p>No report schedules configured.</p>
              <button className="button button-primary" type="button" onClick={openScheduleDialog} style={{ marginTop: "1rem" }}>
                Create a schedule
              </button>
            </div>
          ) : (
            <>
              <section className="content-card table-card reports-content-card">
                <div className="table-toolbar">
                  <div>
                    <h2 className="table-title">Report schedules</h2>
                    <p className="table-subtitle">Monitor scheduled report delivery and status.</p>
                  </div>
                  <span className="table-hint">{schedulesPagination.total} total</span>
                </div>
                <div className="table-scroll desktop-table-scroll reports-desktop-table">
                <table className="reports-table reports-schedules-table">
                  <thead>
                    <tr>
                      <th scope="col">Schedule</th>
                      <th scope="col">Category</th>
                      <th scope="col">Frequency</th>
                      <th scope="col">Next Run</th>
                      <th scope="col">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {schedules.map((schedule) => (
                      <tr key={schedule.id}>
                        <td>
                          <strong>{schedule.schedule_name}</strong>
                          {schedule.recipients.length > 0 && (
                            <span className="schedule-recipients">
                              {schedule.recipients.join(", ")}
                            </span>
                          )}
                        </td>
                        <td>{formatCategory(schedule.category)}</td>
                        <td>{formatFrequency(schedule.frequency)}</td>
                        <td>{schedule.next_run_at ? shortDate(schedule.next_run_at) : "—"}</td>
                        <td>
                          <span className={`status-badge ${schedule.active ? "active" : "inactive"}`}>
                            {schedule.active ? "Active" : "Inactive"}
                          </span>
                          {schedule.last_run_status && (
                            <span className={`run-status ${schedule.last_run_status}`}>
                              Last: {schedule.last_run_status}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mobile-list reports-mobile-list">
                {schedules.map((schedule) => (
                  <article className="mobile-list-card" key={schedule.id}>
                    <div className="mobile-list-card-top">
                      <span><strong>{schedule.schedule_name}</strong><small>{formatCategory(schedule.category)} · {formatFrequency(schedule.frequency)}</small></span>
                      <span className={`status-badge ${schedule.active ? "active" : "inactive"}`}>{schedule.active ? "Active" : "Inactive"}</span>
                    </div>
                    {schedule.recipients.length > 0 && <p className="schedule-recipients">{schedule.recipients.join(", ")}</p>}
                    <div className="mobile-list-values">
                      <span><small>Next run</small><strong>{schedule.next_run_at ? shortDate(schedule.next_run_at) : "—"}</strong></span>
                      <span><small>Last run</small><strong>{schedule.last_run_status ?? "Not run"}</strong></span>
                    </div>
                  </article>
                ))}
              </div>

              {schedulesPagination.hasMore && (
                <div className="pagination">
                  <button
                    className="button button-secondary"
                    type="button"
                    onClick={() => fetchSchedules(schedulesPagination.page + 1, true)}
                    disabled={schedulesLoading}
                  >
                    Load more
                  </button>
                </div>
              )}
              </section>
            </>
          )}
        </>
      )}

      {selectedReport && (
        <dialog ref={reportDetailDialogRef} className="dialog report-detail-dialog" aria-labelledby="report-detail-heading" onClose={() => setSelectedReport(null)}>
          <div className="dialog-form">
            <header className="dialog-header">
              <div><p className="eyebrow">{formatCategory(selectedReport.category)}</p><h2 id="report-detail-heading">{selectedReport.title}</h2></div>
              <button type="button" className="dialog-close" aria-label="Close report" onClick={() => setSelectedReport(null)}>×</button>
            </header>
            <div className="report-detail-meta"><span>{shortDate(selectedReport.reporting_period_start)} – {shortDate(selectedReport.reporting_period_end)}</span><span>Generated {shortDate(selectedReport.generated_at)}</span>{getCompletenessBadge(selectedReport.data_completeness)}</div>
            {selectedReport.summary && <p className="report-detail-summary">{selectedReport.summary}</p>}
            <div className="report-detail-data"><ReportDataView data={selectedReport.data ?? {}}/></div>
            <footer className="dialog-footer">{selectedReport.file_url && <a className="button button-primary" href={selectedReport.file_url} target="_blank" rel="noreferrer">Open report file</a>}<button type="button" className="button button-secondary" onClick={() => setSelectedReport(null)}>Close</button></footer>
          </div>
        </dialog>
      )}

      {/* Generate Report Dialog */}
      <dialog ref={generateDialogRef} className="dialog" onClose={closeDialog}>
        <form onSubmit={handleGenerateSubmit} className="dialog-form">
          <header className="dialog-header">
            <h2>Generate Report</h2>
            <button type="button" className="dialog-close" onClick={closeDialog} aria-label="Close">×</button>
          </header>

          {dialogError && <div className="dialog-error">{dialogError}</div>}

          <div className="form-field">
            <label htmlFor="generate-category">Category <span className="required" aria-hidden="true">*</span></label>
            <select
              id="generate-category"
              ref={firstGenerateFocusRef}
              value={generateForm.category}
              onChange={(e) => setGenerateForm({ ...generateForm, category: e.target.value as ReportCategory })}
              required
            >
              <option value="executive">Executive</option>
              <option value="batch_performance">Batch Performance</option>
              <option value="daily_operations">Daily Operations</option>
              <option value="growth_flock_performance">Growth / Flock Performance</option>
              <option value="feed_inventory">Feed / Inventory</option>
              <option value="poultry_health">Poultry Health</option>
              <option value="financial_performance">Financial Performance</option>
              <option value="employee_activity">Employee Activity</option>
              <option value="general">General Farm Report</option>
            </select>
          </div>

          <div className="form-row">
            <div className="form-field">
              <label htmlFor="generate-period-start">Period Start <span className="required" aria-hidden="true">*</span></label>
              <input
                id="generate-period-start"
                type="date"
                value={generateForm.periodStart}
                onChange={(e) => setGenerateForm({ ...generateForm, periodStart: e.target.value })}
                required
                max={new Date().toISOString().split("T")[0]}
              />
            </div>
            <div className="form-field">
              <label htmlFor="generate-period-end">Period End <span className="required" aria-hidden="true">*</span></label>
              <input
                id="generate-period-end"
                type="date"
                value={generateForm.periodEnd}
                onChange={(e) => setGenerateForm({ ...generateForm, periodEnd: e.target.value })}
                required
                max={new Date().toISOString().split("T")[0]}
              />
            </div>
          </div>

          <div className="form-field">
            <label htmlFor="generate-title">Title (optional)</label>
            <input
              id="generate-title"
              type="text"
              value={generateForm.title}
              onChange={(e) => setGenerateForm({ ...generateForm, title: e.target.value })}
              placeholder="Custom report title"
              maxLength={256}
            />
          </div>

          <footer className="dialog-footer">
            <button type="button" className="button button-secondary" onClick={closeDialog}>Cancel</button>
            <button type="submit" className="button button-primary" disabled={generating}>
              {generating ? "Generating…" : "Generate Report"}
            </button>
          </footer>
        </form>
      </dialog>

      {/* Create Schedule Dialog */}
      <dialog ref={scheduleDialogRef} className="dialog" onClose={closeDialog}>
        <form onSubmit={handleScheduleSubmit} className="dialog-form">
          <header className="dialog-header">
            <h2>Create Report Schedule</h2>
            <button type="button" className="dialog-close" onClick={closeDialog} aria-label="Close">×</button>
          </header>

          {dialogError && <div className="dialog-error">{dialogError}</div>}

          <div className="form-field">
            <label htmlFor="schedule-name">Schedule Name <span className="required" aria-hidden="true">*</span></label>
            <input
              id="schedule-name"
              ref={firstScheduleFocusRef}
              type="text"
              value={scheduleForm.scheduleName}
              onChange={(e) => setScheduleForm({ ...scheduleForm, scheduleName: e.target.value })}
              required
              maxLength={128}
              placeholder="e.g., Weekly Executive Report"
            />
          </div>

          <div className="form-field">
            <label htmlFor="schedule-category">Category <span className="required" aria-hidden="true">*</span></label>
            <select
              id="schedule-category"
              value={scheduleForm.category}
              onChange={(e) => setScheduleForm({ ...scheduleForm, category: e.target.value as ReportCategory })}
              required
            >
              <option value="executive">Executive</option>
              <option value="batch_performance">Batch Performance</option>
              <option value="daily_operations">Daily Operations</option>
              <option value="growth_flock_performance">Growth / Flock Performance</option>
              <option value="feed_inventory">Feed / Inventory</option>
              <option value="poultry_health">Poultry Health</option>
              <option value="financial_performance">Financial Performance</option>
              <option value="employee_activity">Employee Activity</option>
              <option value="general">General Farm Report</option>
            </select>
          </div>

          <div className="form-field">
            <label htmlFor="schedule-frequency">Frequency <span className="required" aria-hidden="true">*</span></label>
            <select
              id="schedule-frequency"
              value={scheduleForm.frequency}
              onChange={(e) => setScheduleForm({ ...scheduleForm, frequency: e.target.value as "daily" | "weekly" | "monthly" | "quarterly" | "yearly" })}
              required
            >
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly</option>
              <option value="yearly">Yearly</option>
            </select>
          </div>

          <div className="form-field">
            <label htmlFor="schedule-recipients">In-app recipients (optional)</label>
            <input
              id="schedule-recipients"
              type="text"
              value={scheduleForm.recipients}
              onChange={(e) => setScheduleForm({ ...scheduleForm, recipients: e.target.value })}
              placeholder="Comma-separated farm member user IDs"
            />
            <p className="form-hint">Add farm member user IDs to receive an in-app notification when the report is ready. Email delivery is not configured.</p>
          </div>

          <div className="form-row">
            <div className="form-field">
              <label htmlFor="schedule-offset">Reporting Period Offset (days) <span className="required" aria-hidden="true">*</span></label>
              <input
                id="schedule-offset"
                type="number"
                min="1"
                max="30"
                value={scheduleForm.reporting_period_offset}
                onChange={(e) => setScheduleForm({ ...scheduleForm, reporting_period_offset: parseInt(e.target.value, 10) })}
                required
              />
              <p className="form-hint">How many days back the report period should cover (1–30).</p>
            </div>
            <div className="form-field checkbox-field">
              <label>
                <input
                  type="checkbox"
                  checked={scheduleForm.is_active}
                  onChange={(e) => setScheduleForm({ ...scheduleForm, is_active: e.target.checked })}
                />
                <span>Active</span>
              </label>
            </div>
          </div>

          <footer className="dialog-footer">
            <button type="button" className="button button-secondary" onClick={closeDialog}>Cancel</button>
            <button type="submit" className="button button-primary" disabled={scheduling}>
              {scheduling ? "Creating…" : "Create Schedule"}
            </button>
          </footer>
        </form>
      </dialog>
      <ConfirmationDialog />
    </section>
  );
}
