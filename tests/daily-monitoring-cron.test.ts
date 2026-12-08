import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { adminClientMock, rpcMock } = vi.hoisted(() => ({
  adminClientMock: vi.fn(),
  rpcMock: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: adminClientMock,
}));

import { GET } from "@/app/api/cron/daily-record-monitoring/route";

const secret = "daily-monitoring-cron-test-secret-long-enough";

function createRequest() {
  return new NextRequest("https://flockledger.example/api/cron/daily-record-monitoring", {
    headers: { authorization: `Bearer ${secret}` },
  });
}

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", secret);
  rpcMock.mockReset();
  adminClientMock.mockReturnValue({ rpc: rpcMock });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("daily monitoring cron", () => {
  it("runs monitoring before deadline notices and returns both results", async () => {
    rpcMock
      .mockResolvedValueOnce({ data: { generatedExpectations: 1, remindersCreated: 2 }, error: null })
      .mockResolvedValueOnce({ data: { deadlineNotificationsCreated: 3 }, error: null });

    const response = await GET(createRequest());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      data: {
        generatedExpectations: 1,
        remindersCreated: 2,
        deadlineNotificationsCreated: 3,
      },
    });
    expect(rpcMock).toHaveBeenNthCalledWith(1, "run_daily_record_monitoring", { p_batch_limit: 200 });
    expect(rpcMock).toHaveBeenNthCalledWith(2, "run_daily_record_deadline_notifications", { p_batch_limit: 200 });
  });

  it("returns an error when deadline notifications fail", async () => {
    rpcMock
      .mockResolvedValueOnce({ data: { generatedExpectations: 1 }, error: null })
      .mockResolvedValueOnce({ data: null, error: { code: "XX000" } });

    const response = await GET(createRequest());

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Daily monitoring could not be completed." });
  });
});
