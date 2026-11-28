export const DASHBOARD_ROLES = [
  "owner",
  "manager",
  "accountant",
  "attendant",
  "veterinarian",
  "inventory_officer",
  "platform_admin",
] as const;

export type DashboardRole = (typeof DASHBOARD_ROLES)[number];

export type DashboardTab =
  | "overview"
  | "batches"
  | "daily"
  | "health"
  | "inventory"
  | "revenue"
  | "audit"
  | "platform";

export type DashboardValue = number | string | null;

export type DashboardSummary = Record<string, DashboardValue>;

export type DashboardPoint = {
  label: string;
  value: number | null;
  secondary?: number | null;
};

export type DashboardSeries = {
  key: string;
  title: string;
  type: "bar" | "line" | "donut";
  unit?: "number" | "kes" | "kg" | "percent";
  points: DashboardPoint[];
};

export type DashboardColumn = {
  key: string;
  label: string;
  format?: "number" | "kes" | "kg" | "percent" | "text";
};

export type DashboardTable = {
  key: string;
  title: string;
  columns: DashboardColumn[];
  rows: Array<Record<string, DashboardValue>>;
};

export type DashboardAlert = {
  id: string;
  tone: "info" | "success" | "warning" | "danger";
  title: string;
  detail?: string | null;
  tab?: DashboardTab;
};

export type DashboardTask = {
  id: string;
  title: string;
  detail?: string | null;
  due?: string | null;
  complete?: boolean;
  tab?: DashboardTab;
};

export type DashboardActivity = {
  id: string;
  title: string;
  detail?: string | null;
  at?: string | null;
  tab?: DashboardTab;
};

export type DashboardPayload = {
  role: DashboardRole;
  farmId: string | null;
  generatedAt: string;
  summary: DashboardSummary;
  series: DashboardSeries[];
  tables: DashboardTable[];
  alerts: DashboardAlert[];
  tasks: DashboardTask[];
  activity: DashboardActivity[];
  unavailable: string[];
};

export function isDashboardRole(value: string): value is DashboardRole {
  return (DASHBOARD_ROLES as readonly string[]).includes(value);
}

export function farmRoleToDashboardRole(value: string): DashboardRole | null {
  if (isDashboardRole(value) && value !== "platform_admin") return value;
  return null;
}
