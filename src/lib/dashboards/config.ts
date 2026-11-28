import type { DashboardFormat } from "@/lib/dashboards/format";
import type { DashboardRole, DashboardTab } from "@/lib/dashboards/types";

export type MetricSpec = {
  key: string;
  label: string;
  format: DashboardFormat;
  note?: string;
  icon: "bird" | "cash" | "feed" | "sales";
  tone: "green" | "blue" | "gold" | "lilac";
  tab?: DashboardTab;
};

export type QuickActionSpec = {
  label: string;
  tab?: DashboardTab;
  href?: string;
  primary?: boolean;
};

export type DashboardConfig = {
  eyebrow: string;
  title: (farmName: string) => string;
  subtitle: string;
  bannerTitle: (summary: Record<string, unknown>) => string;
  bannerDetail: string;
  bannerAction?: QuickActionSpec;
  metrics: MetricSpec[];
  quickActions: QuickActionSpec[];
  seriesOrder: string[];
  tableOrder: string[];
};

const metric = (spec: MetricSpec): MetricSpec => spec;

export const DASHBOARD_CONFIG: Record<DashboardRole, DashboardConfig> = {
  owner: {
    eyebrow: "FARM OWNER WORKSPACE",
    title: (farmName) => `Good day, ${farmName}`,
    subtitle: "Flock performance, farm finances and operating alerts in one view.",
    bannerTitle: (summary) => {
      const count = Number(summary.active_batches ?? 0);
      return count ? `${count} active ${count === 1 ? "batch" : "batches"} in progress` : "Your next batch starts here";
    },
    bannerDetail: "Monitor production, cash position and the alerts that need your attention.",
    bannerAction: { label: "View batches", tab: "batches" },
    metrics: [
      metric({ key: "live_birds", label: "Live birds", format: "number", note: "Across active batches", icon: "bird", tone: "green", tab: "batches" }),
      metric({ key: "active_batches", label: "Active batches", format: "number", note: "Currently running", icon: "bird", tone: "lilac", tab: "batches" }),
      metric({ key: "revenue_kes", label: "Revenue", format: "kes", note: "Recorded sales", icon: "sales", tone: "gold", tab: "revenue" }),
      metric({ key: "expenses_kes", label: "Expenses", format: "kes", note: "Cash paid out", icon: "cash", tone: "blue", tab: "revenue" }),
      metric({ key: "mortality_percent", label: "Mortality", format: "percent", note: "Across recorded batches", icon: "bird", tone: "gold", tab: "batches" }),
      metric({ key: "accounts_receivable_kes", label: "Outstanding", format: "kes", note: "Sales awaiting payment", icon: "cash", tone: "blue", tab: "revenue" }),
      metric({ key: "feed_on_hand_kg", label: "Feed on hand", format: "kg", note: "Stock balance", icon: "feed", tone: "lilac", tab: "inventory" }),
    ],
    quickActions: [
      { label: "Add daily record", primary: true },
      { label: "Batches", tab: "batches" },
      { label: "Revenue", tab: "revenue" },
      { label: "Inventory", tab: "inventory" },
      { label: "Audit", tab: "audit" },
    ],
    seriesOrder: ["batch_mortality", "cashflow", "livability"],
    tableOrder: ["active_batches", "inventory_alerts", "veterinary_alerts", "workforce"],
  },
  manager: {
    eyebrow: "FARM MANAGER WORKSPACE",
    title: (farmName) => `${farmName} operations`,
    subtitle: "Run the flock day to day. Financial totals are intentionally restricted.",
    bannerTitle: (summary) => {
      const count = Number(summary.active_batches ?? 0);
      return count ? `${count} active ${count === 1 ? "batch" : "batches"} to manage` : "No active batches to manage";
    },
    bannerDetail: "Use the operational queue to keep records, stock and health work on track.",
    bannerAction: { label: "Open batches", tab: "batches" },
    metrics: [
      metric({ key: "active_batches", label: "Active batches", format: "number", note: "Running now", icon: "bird", tone: "green", tab: "batches" }),
      metric({ key: "live_birds", label: "Birds in flock", format: "number", note: "Estimated live birds", icon: "bird", tone: "lilac", tab: "batches" }),
      metric({ key: "today_mortality", label: "Today’s losses", format: "number", note: "Nairobi day", icon: "bird", tone: "gold", tab: "daily" }),
      metric({ key: "feed_consumed_today_kg", label: "Feed today", format: "kg", note: "Consumed today", icon: "feed", tone: "green", tab: "daily" }),
      metric({ key: "action_queue_count", label: "Action queue", format: "number", note: "Items needing follow-up", icon: "cash", tone: "gold" }),
      metric({ key: "sales_count", label: "Sales recorded", format: "number", note: "Operational count only", icon: "sales", tone: "blue", tab: "revenue" }),
    ],
    quickActions: [
      { label: "Add daily record", primary: true },
      { label: "Batches", tab: "batches" },
      { label: "Daily records", tab: "daily" },
      { label: "Inventory", tab: "inventory" },
      { label: "Health", tab: "health" },
    ],
    seriesOrder: ["batch_mortality", "feed_by_batch", "sales_activity"],
    tableOrder: ["batch_performance", "sales_activity", "staff_activity", "operational_corrections"],
  },
  accountant: {
    eyebrow: "ACCOUNTANT WORKSPACE",
    title: () => "Financial control centre",
    subtitle: "Receipts, payments, cashbook position and reconciliation work.",
    bannerTitle: (summary) => {
      const outstanding = Number(summary.outstanding_kes ?? 0);
      return outstanding ? `${formatMoney(outstanding)} awaiting payment` : "No outstanding sales balances";
    },
    bannerDetail: "Review revenue trends and resolve pending financial corrections.",
    bannerAction: { label: "Open revenue ledger", tab: "revenue" },
    metrics: [
      metric({ key: "sales_revenue_kes", label: "Sales revenue", format: "kes", note: "Recorded sales", icon: "sales", tone: "gold", tab: "revenue" }),
      metric({ key: "payments_received_kes", label: "Payments received", format: "kes", note: "Cash-in from sales", icon: "cash", tone: "green", tab: "revenue" }),
      metric({ key: "outstanding_kes", label: "Outstanding", format: "kes", note: "Sales balances", icon: "cash", tone: "gold", tab: "revenue" }),
      metric({ key: "expenses_kes", label: "Expenses", format: "kes", note: "Cash paid out", icon: "cash", tone: "blue" }),
      metric({ key: "cashbook_balance_kes", label: "Cashbook balance", format: "kes", note: "Opening + cash activity", icon: "cash", tone: "green" }),
      metric({ key: "pending_corrections", label: "Pending corrections", format: "number", note: "Awaiting a decision", icon: "cash", tone: "gold" }),
    ],
    quickActions: [
      { label: "Revenue ledger", tab: "revenue", primary: true },
      { label: "Audit", tab: "audit" },
    ],
    seriesOrder: ["revenue_trend", "expense_breakdown"],
    tableOrder: ["payment_history", "pending_corrections", "financial_audit"],
  },
  attendant: {
    eyebrow: "POULTRY ATTENDANT WORKSPACE",
    title: () => "Today’s flock care",
    subtitle: "Your assigned batches and fast daily record entry.",
    bannerTitle: (summary) => {
      const total = Number(summary.checklist_total ?? 0);
      const done = Number(summary.checklist_complete ?? 0);
      return total ? `${done} of ${total} assigned batches logged today` : "No batches assigned to you today";
    },
    bannerDetail: "Record each assigned batch once per Nairobi day.",
    metrics: [
      metric({ key: "assigned_batches", label: "Assigned batches", format: "number", note: "Under your care", icon: "bird", tone: "green", tab: "batches" }),
      metric({ key: "birds_in_care", label: "Birds under care", format: "number", note: "Estimated live birds", icon: "bird", tone: "lilac", tab: "batches" }),
      metric({ key: "today_mortality", label: "Today’s mortality", format: "number", note: "Dead + culled", icon: "bird", tone: "gold", tab: "daily" }),
      metric({ key: "feed_consumed_today_kg", label: "Feed consumed", format: "kg", note: "Today", icon: "feed", tone: "green", tab: "daily" }),
    ],
    quickActions: [
      { label: "Add daily record", primary: true },
      { label: "My batches", tab: "batches" },
      { label: "Report health incident", tab: "health" },
    ],
    seriesOrder: ["daily_mortality", "daily_feed"],
    tableOrder: ["daily_checklist", "assigned_batches", "recent_submissions"],
  },
  veterinarian: {
    eyebrow: "VETERINARIAN WORKSPACE",
    title: () => "Flock health & biosecurity",
    subtitle: "Clinical workload, incident response and preventive care.",
    bannerTitle: (summary) => {
      const incidents = Number(summary.active_incidents ?? 0);
      return incidents ? `${incidents} active health ${incidents === 1 ? "incident" : "incidents"}` : "No active health incidents";
    },
    bannerDetail: "Coordinate treatment and follow up on health records.",
    bannerAction: { label: "Health records", tab: "health" },
    metrics: [
      metric({ key: "monitored_batches", label: "Batches monitored", format: "number", note: "Visible batches", icon: "bird", tone: "green", tab: "batches" }),
      metric({ key: "active_incidents", label: "Active incidents", format: "number", note: "Open reports", icon: "bird", tone: "gold", tab: "health" }),
      metric({ key: "vaccinations_due", label: "Vaccinations due", format: "number", note: "Scheduled records", icon: "feed", tone: "lilac", tab: "health" }),
      metric({ key: "treatments_due", label: "Treatments due", format: "number", note: "Within withdrawal window", icon: "feed", tone: "blue", tab: "health" }),
      metric({ key: "biosecurity_visits_7d", label: "Biosecurity visits", format: "number", note: "Last 7 days", icon: "bird", tone: "green" }),
    ],
    quickActions: [
      { label: "Health incidents", tab: "health", primary: true },
      { label: "Batches", tab: "batches" },
    ],
    seriesOrder: ["incidents_trend", "health_record_types"],
    tableOrder: ["active_incidents", "vaccination_due", "clinical_records", "biosecurity"],
  },
  inventory_officer: {
    eyebrow: "INVENTORY OFFICER WORKSPACE",
    title: () => "Stock control centre",
    subtitle: "On-hand balances, expiry risk and stock movement requests.",
    bannerTitle: (summary) => {
      const low = Number(summary.low_stock_items ?? 0);
      const out = Number(summary.out_of_stock_items ?? 0);
      return low || out ? `${low} low-stock · ${out} out-of-stock items` : "All stock levels are above reorder point";
    },
    bannerDetail: "Review movements and submit adjustment requests where needed.",
    bannerAction: { label: "Open inventory", tab: "inventory" },
    metrics: [
      metric({ key: "inventory_items", label: "Inventory items", format: "number", note: "Tracked items", icon: "feed", tone: "green", tab: "inventory" }),
      metric({ key: "low_stock_items", label: "Low stock", format: "number", note: "At or below reorder", icon: "feed", tone: "gold", tab: "inventory" }),
      metric({ key: "out_of_stock_items", label: "Out of stock", format: "number", note: "Zero balance", icon: "feed", tone: "gold", tab: "inventory" }),
      metric({ key: "expiring_medicines", label: "Expiring medicines", format: "number", note: "Within 30 days", icon: "feed", tone: "gold", tab: "inventory" }),
      metric({ key: "stock_movements_7d", label: "Movements", format: "number", note: "Last 7 days", icon: "feed", tone: "lilac", tab: "inventory" }),
      metric({ key: "pending_adjustments", label: "Pending requests", format: "number", note: "Adjustment decisions", icon: "cash", tone: "blue", tab: "inventory" }),
    ],
    quickActions: [
      { label: "Inventory", tab: "inventory", primary: true },
      { label: "Stock movements", tab: "inventory" },
    ],
    seriesOrder: ["stock_movement_trend", "stock_by_category"],
    tableOrder: ["low_stock", "expiring_stock", "stock_movements", "pending_adjustments"],
  },
  platform_admin: {
    eyebrow: "PLATFORM ADMINISTRATION",
    title: () => "Platform control centre",
    subtitle: "Farm lifecycle, onboarding and governance only. Tenant operational data is excluded.",
    bannerTitle: (summary) => {
      const pending = Number(summary.pending_applications ?? 0);
      return pending ? `${pending} farm application${pending === 1 ? "" : "s"} awaiting review` : "No farm applications awaiting review";
    },
    bannerDetail: "Review controlled onboarding and platform governance activity.",
    bannerAction: { label: "Review applications", href: "/platform#applications" },
    metrics: [
      metric({ key: "registered_farms", label: "Registered farms", format: "number", note: "All farms", icon: "bird", tone: "green" }),
      metric({ key: "active_farms", label: "Active farms", format: "number", note: "Operational", icon: "bird", tone: "green" }),
      metric({ key: "pending_applications", label: "Pending applications", format: "number", note: "Awaiting decision", icon: "cash", tone: "gold" }),
      metric({ key: "suspended_farms", label: "Suspended farms", format: "number", note: "Access restricted", icon: "cash", tone: "gold" }),
      metric({ key: "registered_users", label: "Registered users", format: "number", note: "Platform profiles", icon: "bird", tone: "lilac" }),
      metric({ key: "governance_events_7d", label: "Governance events", format: "number", note: "Last 7 days", icon: "cash", tone: "blue" }),
    ],
    quickActions: [
      { label: "Applications", href: "/platform#applications", primary: true },
      { label: "Governance activity", href: "/platform#governance" },
    ],
    seriesOrder: ["farms_by_status", "application_trend"],
    tableOrder: ["farm_applications", "lifecycle_events", "governance_activity"],
  },
};

function formatMoney(value: number) {
  return new Intl.NumberFormat("en-KE", {
    style: "currency",
    currency: "KES",
    maximumFractionDigits: 0,
  }).format(value);
}
