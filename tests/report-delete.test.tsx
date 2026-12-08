/* @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConfirmationProvider } from "@/contexts/confirmation-context";
import { ReportsPage } from "@/components/reports-page";

const { requestMock } = vi.hoisted(() => ({ requestMock: vi.fn() }));

vi.mock("@/lib/client/request", () => ({
  request: requestMock,
}));

const farmId = "11111111-1111-4111-8111-111111111111";
const reportId = "22222222-2222-4222-8222-222222222222";
const report = {
  id: reportId,
  farm_id: farmId,
  category: "executive",
  reporting_period_start: "2026-12-01",
  reporting_period_end: "2026-12-07",
  title: "Weekly farm report",
  summary: null,
  data: {},
  data_completeness: "complete",
  generated_at: "2026-12-07T10:00:00Z",
  generated_by: null,
  generation_method: "manual",
  file_url: null,
  report_version: 1,
};

beforeEach(() => {
  requestMock.mockReset();
  requestMock.mockImplementation((url: string, init?: RequestInit) => {
    if (init?.method === "DELETE") return Promise.resolve({ data: { id: reportId } });
    if (url.includes("/report-schedules")) {
      return Promise.resolve({
        data: [],
        pagination: { page: 1, pageSize: 20, total: 0, hasMore: false },
      });
    }
    return Promise.resolve({
      data: [report],
      pagination: { page: 1, pageSize: 20, total: 1, hasMore: false },
    });
  });

  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.setAttribute("open", "");
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.removeAttribute("open");
    },
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("report deletion", () => {
  it("hides report management actions from report viewers", async () => {
    render(
      <ConfirmationProvider>
        <ReportsPage farmId={farmId} canManageReports={false} />
      </ConfirmationProvider>,
    );

    await screen.findAllByText(report.title);
    expect(screen.queryByRole("button", { name: "Generate Report" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Schedule Report" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: `Actions for ${report.title}` }));
    expect(screen.getAllByRole("link", { name: "View report" })).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Delete report" })).toBeNull();
  });

  it("links View report directly to the formatted report page", async () => {
    render(
      <ConfirmationProvider>
        <ReportsPage farmId={farmId} canManageReports />
      </ConfirmationProvider>,
    );

    await screen.findAllByText(report.title);
    fireEvent.click(screen.getByRole("button", { name: `Actions for ${report.title}` }));

    const viewLinks = screen.getAllByRole("link", { name: "View report" });
    expect(viewLinks).toHaveLength(2);
    for (const link of viewLinks) {
      expect(link.getAttribute("href")).toBe(
        `/api/farms/${farmId}/reports/${reportId}/template`,
      );
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    }
    expect(screen.queryByRole("button", { name: "Open formatted report" })).toBeNull();
  });

  it("confirms deletion and calls the same-origin farm reports endpoint", async () => {
    render(
      <ConfirmationProvider>
        <ReportsPage farmId={farmId} canManageReports />
      </ConfirmationProvider>,
    );

    await screen.findAllByText(report.title);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));

    const confirmation = await screen.findByRole("dialog");
    expect(within(confirmation).getByText("Delete report")).toBeTruthy();
    fireEvent.click(within(confirmation).getByRole("button", { name: "Delete" }));

    await waitFor(() => {
      expect(requestMock).toHaveBeenCalledWith(
        `/api/farms/${farmId}/reports/${reportId}`,
        { method: "DELETE" },
      );
      expect(screen.queryByText(report.title)).toBeNull();
    });
  });
});
