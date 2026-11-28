import { formatKes, formatNumber } from "@/lib/format";

export type DashboardFormat = "number" | "kes" | "kg" | "percent" | "text";

export function dashboardNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function formatDashboardValue(value: unknown, format: DashboardFormat = "number", digits = 0): string {
  const numeric = dashboardNumber(value);
  if (numeric === null) {
    return typeof value === "string" && value.trim() ? value : "—";
  }
  if (format === "kes") return formatKes(numeric);
  if (format === "kg") return `${formatNumber(numeric, 1)} kg`;
  if (format === "percent") return `${formatNumber(numeric, 1)}%`;
  if (format === "number") return formatNumber(numeric, digits);
  return String(value ?? "—");
}

export function hasValue(value: unknown): boolean {
  return dashboardNumber(value) !== null || (typeof value === "string" && value.trim().length > 0);
}
