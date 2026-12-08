import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  supabase: {
    auth: { getUser: vi.fn() },
    rpc: vi.fn(),
    from: vi.fn(),
  },
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(async () => mocks.supabase),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: vi.fn(),
}));

import { GET as getReports, POST as createReport } from "@/app/api/farms/[farmId]/reports/route";
import { DELETE as deleteReport } from "@/app/api/farms/[farmId]/reports/[reportId]/route";
import { GET as getFormattedReport } from "@/app/api/farms/[farmId]/reports/[reportId]/template/route";
import {
  GET as getSchedules,
  POST as createSchedule,
} from "@/app/api/farms/[farmId]/report-schedules/route";

const farmId = "11111111-1111-4111-8111-111111111111";
const reportId = "22222222-2222-4222-8222-222222222222";
const userId = "33333333-3333-4333-8333-333333333333";
const farmParams = { params: Promise.resolve({ farmId }) };
const reportParams = { params: Promise.resolve({ farmId, reportId }) };

function postRequest(path: string, body: Record<string, unknown>) {
  return new NextRequest(`http://localhost${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  mocks.supabase.auth.getUser.mockReset().mockResolvedValue({
    data: { user: { id: userId } },
    error: null,
  });
  mocks.supabase.rpc.mockReset().mockResolvedValue({ data: false, error: null });
  mocks.supabase.from.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("farm report RBAC", () => {
  it("requires reports.view to list reports and schedules or open a formatted report", async () => {
    const reportListResponse = await getReports(
      new NextRequest(`http://localhost/api/farms/${farmId}/reports`),
      farmParams,
    );
    const scheduleListResponse = await getSchedules(
      new NextRequest(`http://localhost/api/farms/${farmId}/report-schedules`),
      farmParams,
    );
    const formattedReportResponse = await getFormattedReport(
      new NextRequest(`http://localhost/api/farms/${farmId}/reports/${reportId}/template`),
      reportParams,
    );

    expect(reportListResponse.status).toBe(403);
    expect(scheduleListResponse.status).toBe(403);
    expect(formattedReportResponse.status).toBe(403);
    expect(mocks.supabase.rpc.mock.calls).toEqual([
      ["has_farm_permission", { target_farm_id: farmId, required_permission: "reports.view" }],
      ["has_farm_permission", { target_farm_id: farmId, required_permission: "reports.view" }],
      ["has_farm_permission", { target_farm_id: farmId, required_permission: "reports.view" }],
    ]);
  });

  it("only exposes the print/export control when reports.export is granted", async () => {
    const report = {
      id: reportId,
      farm_id: farmId,
      title: "Weekly farm report",
      category: "executive",
      reporting_period_start: "2026-12-01",
      reporting_period_end: "2026-12-02",
      data: {},
      data_completeness: "complete",
      generated_at: "2026-12-02T00:00:00.000Z",
      generated_by: null,
      generation_method: "manual",
      report_version: 1,
    };
    const query = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: report, error: null }),
    };
    mocks.supabase.rpc
      .mockResolvedValueOnce({ data: true, error: null })
      .mockResolvedValueOnce({ data: false, error: null });
    mocks.supabase.from.mockReturnValue(query);

    const response = await getFormattedReport(
      new NextRequest(`http://localhost/api/farms/${farmId}/reports/${reportId}/template`),
      reportParams,
    );
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(mocks.supabase.rpc).toHaveBeenNthCalledWith(2, "has_farm_permission", {
      target_farm_id: farmId,
      required_permission: "reports.export",
    });
    expect(html).toContain("window.FLOCKLEDGER_REPORT_CAN_EXPORT = false;");
    expect(html).toContain("printButton.hidden = true;");
  });

  it("requires reports.manage to generate, schedule, or delete reports", async () => {
    const generatedReportResponse = await createReport(
      postRequest(`/api/farms/${farmId}/reports`, {
        category: "executive",
        periodStart: "2026-12-01T00:00:00.000Z",
        periodEnd: "2026-12-02T00:00:00.000Z",
      }),
      farmParams,
    );
    const scheduleResponse = await createSchedule(
      postRequest(`/api/farms/${farmId}/report-schedules`, {
        scheduleName: "Weekly report",
        category: "executive",
        frequency: "weekly",
      }),
      farmParams,
    );
    const deleteResponse = await deleteReport(
      new NextRequest(`http://localhost/api/farms/${farmId}/reports/${reportId}`, {
        method: "DELETE",
      }),
      reportParams,
    );

    expect(generatedReportResponse.status).toBe(403);
    expect(scheduleResponse.status).toBe(403);
    expect(deleteResponse.status).toBe(403);
    expect(mocks.supabase.rpc.mock.calls).toEqual([
      ["has_farm_permission", { target_farm_id: farmId, required_permission: "reports.manage" }],
      ["has_farm_permission", { target_farm_id: farmId, required_permission: "reports.manage" }],
      ["has_farm_permission", { target_farm_id: farmId, required_permission: "reports.manage" }],
    ]);
  });
});
