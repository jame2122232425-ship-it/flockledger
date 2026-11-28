import { describe, expect, it } from "vitest";
import { DASHBOARD_CONFIG } from "@/lib/dashboards/config";
import {
  dashboardNumber,
  formatDashboardValue,
  hasValue,
} from "@/lib/dashboards/format";
import {
  DASHBOARD_ROLES,
  farmRoleToDashboardRole,
  isDashboardRole,
} from "@/lib/dashboards/types";

describe("dashboard formatting", () => {
  it("parses only finite numbers", () => {
    expect(dashboardNumber("12.5")).toBe(12.5);
    expect(dashboardNumber(null)).toBeNull();
    expect(dashboardNumber("")).toBeNull();
    expect(dashboardNumber("unknown")).toBeNull();
  });

  it("formats money, weight and percentages", () => {
    expect(formatDashboardValue(125000, "kes")).toContain("125,000");
    expect(formatDashboardValue(12.34, "kg")).toBe("12.3 kg");
    expect(formatDashboardValue(7.25, "percent")).toBe("7.3%");
    expect(formatDashboardValue(1000)).toBe("1,000");
  });

  it("renders missing values as an em dash and preserves text", () => {
    expect(formatDashboardValue(null, "kes")).toBe("—");
    expect(formatDashboardValue(undefined)).toBe("—");
    expect(formatDashboardValue("Logged", "text")).toBe("Logged");
    expect(hasValue("Logged")).toBe(true);
    expect(hasValue(null)).toBe(false);
  });
});

describe("dashboard role boundaries", () => {
  it("recognizes exactly the six farm roles plus platform admin", () => {
    expect(DASHBOARD_ROLES).toEqual([
      "owner",
      "manager",
      "accountant",
      "attendant",
      "veterinarian",
      "inventory_officer",
      "platform_admin",
    ]);
    expect(isDashboardRole("owner")).toBe(true);
    expect(isDashboardRole("platform_admin")).toBe(true);
    expect(isDashboardRole("master_admin")).toBe(false);
  });

  it("never maps a platform admin into a farm dashboard", () => {
    expect(farmRoleToDashboardRole("inventory_officer")).toBe("inventory_officer");
    expect(farmRoleToDashboardRole("platform_admin")).toBeNull();
  });

  it("keeps tenant finance and clinical data off the platform dashboard", () => {
    const config = DASHBOARD_CONFIG.platform_admin;
    const metricKeys = config.metrics.map((metric) => metric.key);

    expect(metricKeys).not.toContain("revenue_kes");
    expect(metricKeys).not.toContain("cash_balance_kes");
    expect(metricKeys).not.toContain("mortality_percent");
    expect(config.tableOrder).not.toContain("payment_history");
    expect(config.tableOrder).not.toContain("clinical_records");
    expect(config.tableOrder).not.toContain("financial_audit");
  });
});
