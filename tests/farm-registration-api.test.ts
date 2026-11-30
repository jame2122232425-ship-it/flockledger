import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  rpc: vi.fn(),
  membershipSelect: vi.fn(),
  membershipEq: vi.fn(),
  from: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(async () => ({
    auth: { getUser: mocks.getUser },
    rpc: mocks.rpc,
    from: mocks.from,
  })),
}));

import { POST } from "@/app/api/farms/route";

const userId = "22222222-2222-4222-8222-222222222222";
const farmId = "11111111-1111-4111-8111-111111111111";

function request() {
  return new NextRequest("https://flockledger.test/api/farms", {
    method: "POST",
    headers: { "Idempotency-Key": "first-farm-request-0001" },
    body: JSON.stringify({ name: "Green Valley Poultry", openingCashBalanceKes: 2500 }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getUser.mockResolvedValue({ data: { user: { id: userId } }, error: null });
  mocks.membershipSelect.mockReturnThis();
  mocks.membershipEq.mockResolvedValue({ data: [], error: null });
  mocks.from.mockReturnValue({ select: mocks.membershipSelect, eq: mocks.membershipEq });
  mocks.rpc.mockResolvedValue({
    data: { id: farmId, farmId, status: "active", role: "owner" },
    error: null,
  });
});

describe("self-service farm registration", () => {
  it("creates an active farm and returns owner access", async () => {
    const response = await POST(request());
    const payload = await response.json();

    expect(response.status).toBe(201);
    expect(payload.data).toEqual({ id: farmId, farmId, status: "active", role: "owner" });
    expect(mocks.rpc).toHaveBeenCalledWith("register_farm_as_owner", {
      p_farm_name: "Green Valley Poultry",
      p_opening_cash_balance_kes: 2500,
      p_idempotency_key: "first-farm-request-0001",
    });
  });

  it("does not let a non-owner farm member register another farm", async () => {
    mocks.membershipEq.mockResolvedValue({ data: [{ role: "attendant" }], error: null });

    const response = await POST(request());
    const payload = await response.json();

    expect(response.status).toBe(403);
    expect(payload.error).toContain("farm owner");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
