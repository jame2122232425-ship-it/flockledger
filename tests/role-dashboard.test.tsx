/* @vitest-environment jsdom */

import type { ReactNode } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RoleDashboard } from "@/components/dashboards/role-dashboard";
import type { DashboardPayload, DashboardRole } from "@/lib/dashboards/types";

const { requestMock } = vi.hoisted(() => ({ requestMock: vi.fn() }));

vi.mock("@/lib/client/request", () => ({
  request: requestMock,
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children: ReactNode;
    className?: string;
    onClick?: () => void;
  }) => <a href={href} {...props}>{children}</a>,
}));

const farmId = "11111111-1111-4111-8111-111111111111";

function makePayload(
  role: DashboardRole,
  overrides: Partial<DashboardPayload> = {},
): DashboardPayload {
  return {
    role,
    farmId: role === "platform_admin" ? null : farmId,
    generatedAt: "2026-11-28T09:00:00Z",
    summary: {},
    series: [],
    tables: [],
    alerts: [],
    tasks: [],
    activity: [],
    unavailable: [],
    ...overrides,
  };
}

beforeEach(() => {
  requestMock.mockReset();
});

afterEach(cleanup);

describe("role dashboards", () => {
  it("renders owner metrics and visibility notes from the role payload", async () => {
    requestMock.mockResolvedValue(makePayload("owner", {
      summary: {
        live_birds: 120,
        active_batches: 2,
        revenue_kes: 125000,
        expenses_kes: 40000,
        mortality_percent: 3.2,
        accounts_receivable_kes: 10000,
        feed_on_hand_kg: 75,
      },
      unavailable: [
        "Tagged batch profit is not shown: the source view reports cost under a profit-named column.",
      ],
    }));

    render(<RoleDashboard role="owner" farmId={farmId} farmName="Kamau Farm" />);

    expect(await screen.findByRole("heading", { name: "Good day, Kamau Farm" })).toBeTruthy();
    expect(screen.getByText("Ksh 125,000")).toBeTruthy();
    expect(screen.getByText("Data visibility notes")).toBeTruthy();
    expect(screen.getByText(/Tagged batch profit is not shown/)).toBeTruthy();
    expect(requestMock).toHaveBeenCalledWith(
      `/api/dashboards/owner?farmId=${farmId}`,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it("does not render finance values that the manager payload omits", async () => {
    requestMock.mockResolvedValue(makePayload("manager", {
      summary: {
        active_batches: 2,
        live_birds: 100,
        today_mortality: 1,
        feed_consumed_today_kg: 20,
        action_queue_count: 3,
        sales_count: 4,
        revenue_kes: 999999,
        cash_balance_kes: 88888,
      },
      unavailable: [
        "Financial totals are restricted for the Farm Manager role. Amounts are not displayed as zero.",
      ],
    }));

    render(<RoleDashboard role="manager" farmId={farmId} farmName="Kamau Farm" />);

    expect(await screen.findByRole("heading", { name: "Kamau Farm operations" })).toBeTruthy();
    expect(screen.getByText(/Financial totals are restricted/)).toBeTruthy();
    expect(screen.queryByLabelText(/Cash balance:/)).toBeNull();
    expect(screen.queryByLabelText(/Sales revenue:/)).toBeNull();
    expect(screen.queryByText("999,999")).toBeNull();
    expect(screen.queryByText("88,888")).toBeNull();
  });

  it("renders KPI cards without icons", async () => {
    requestMock.mockResolvedValue(makePayload("manager", {
      summary: { active_batches: 2 },
    }));

    const { container } = render(
      <RoleDashboard role="manager" farmId={farmId} farmName="Kamau Farm" />,
    );

    expect(await screen.findByText("Active batches")).toBeTruthy();
    expect(container.querySelector(".dash-kpi-icon")).toBeNull();
  });

  it("does not render the dashboard section sidebar", async () => {
    requestMock.mockResolvedValue(makePayload("manager"));

    render(<RoleDashboard role="manager" farmId={farmId} farmName="Kamau Farm" />);

    expect(await screen.findByRole("heading", { name: "Kamau Farm operations" })).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Dashboard sections" })).toBeNull();
  });

  it("shows explicit empty states instead of invented values", async () => {
    requestMock.mockResolvedValue(makePayload("attendant", {
      tables: [{
        key: "daily_checklist",
        title: "Today’s checklist",
        columns: [
          { key: "batch", label: "Assigned batch" },
          { key: "status", label: "Status" },
        ],
        rows: [],
      }],
    }));

    render(<RoleDashboard role="attendant" farmId={farmId} farmName="Kamau Farm" />);

    expect(await screen.findByText("No analytics yet")).toBeTruthy();
    expect(screen.getByText("No records yet")).toBeTruthy();
  });

  it("reports a load error and retries successfully", async () => {
    requestMock
      .mockRejectedValueOnce(new Error("Dashboard access is restricted for your role."))
      .mockResolvedValueOnce(makePayload("accountant", {
        summary: { sales_revenue_kes: 250000 },
      }));

    render(<RoleDashboard role="accountant" farmId={farmId} farmName="Kamau Farm" />);

    expect(await screen.findByText("Dashboard access is restricted for your role.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("heading", { name: "Financial control centre" })).toBeTruthy();
    expect(requestMock).toHaveBeenCalledTimes(2);
  });

  it("keeps tenant metrics off the platform dashboard", async () => {
    requestMock.mockResolvedValue(makePayload("platform_admin", {
      summary: {
        registered_farms: 12,
        active_farms: 9,
        pending_applications: 2,
        suspended_farms: 1,
        registered_users: 34,
        governance_events_7d: 5,
      },
      unavailable: [
        "Tenant financial, production and clinical data are deliberately excluded from platform administration.",
      ],
    }));

    render(<RoleDashboard role="platform_admin" farmId={null} farmName="Platform" />);

    expect(await screen.findByRole("heading", { name: "Platform control centre" })).toBeTruthy();
    expect(screen.getByText(/Tenant financial, production and clinical data are deliberately excluded/)).toBeTruthy();
    expect(screen.queryByLabelText(/Cash balance:/)).toBeNull();
    expect(screen.queryByLabelText(/Revenue:/)).toBeNull();
    expect(requestMock).toHaveBeenCalledWith(
      "/api/dashboards/platform_admin",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });
});
