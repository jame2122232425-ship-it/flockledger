import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  supabase: {
    auth: { getUser: vi.fn() },
    rpc: vi.fn(),
  },
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(async () => mocks.supabase),
}));

import { GET } from "@/app/api/dashboards/[role]/route";

const farmId = "11111111-1111-4111-8111-111111111111";
const dashboard = {
  role: "owner",
  farmId,
  generatedAt: "2026-11-28T09:00:00Z",
  summary: { live_birds: 120 },
  series: [],
  tables: [],
  alerts: [],
  tasks: [],
  activity: [],
  unavailable: [],
};

function call(role: string, query = "") {
  const url = `http://localhost/api/dashboards/${role}${query}`;
  return GET(new NextRequest(url), { params: Promise.resolve({ role }) });
}

beforeEach(() => {
  mocks.supabase.auth.getUser.mockReset().mockResolvedValue({
    data: { user: { id: "22222222-2222-4222-8222-222222222222" } },
    error: null,
  });
  mocks.supabase.rpc.mockReset().mockResolvedValue({ data: dashboard, error: null });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("role dashboard API", () => {
  it("rejects an unknown role before touching Supabase", async () => {
    const response = await call("super_admin", `?farmId=${farmId}`);

    expect(response.status).toBe(400);
    expect(mocks.supabase.auth.getUser).not.toHaveBeenCalled();
    expect(mocks.supabase.rpc).not.toHaveBeenCalled();
  });

  it("requires a valid farm id for farm roles", async () => {
    expect((await call("owner")).status).toBe(400);
    expect((await call("owner", "?farmId=not-a-uuid")).status).toBe(400);
    expect(mocks.supabase.rpc).not.toHaveBeenCalled();
  });

  it("requires authentication", async () => {
    mocks.supabase.auth.getUser.mockResolvedValueOnce({
      data: { user: null },
      error: new Error("Not authenticated"),
    });

    const response = await call("owner", `?farmId=${farmId}`);

    expect(response.status).toBe(401);
    expect(mocks.supabase.rpc).not.toHaveBeenCalled();
  });

  it("calls the role-scoped RPC and marks the response private", async () => {
    const response = await call("owner", `?farmId=${farmId}`);

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.supabase.rpc).toHaveBeenCalledWith("get_role_dashboard", {
      p_role: "owner",
      p_farm_id: farmId,
    });
    await expect(response.json()).resolves.toEqual(dashboard);
  });

  it("maps a database permission error to 403", async () => {
    mocks.supabase.rpc.mockResolvedValueOnce({
      data: null,
      error: { code: "42501", message: "Dashboard role does not match your farm membership." },
    });

    const response = await call("manager", `?farmId=${farmId}`);

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({
      error: "Dashboard access is restricted for your role.",
    });
  });

  it("calls the platform RPC without a farm id", async () => {
    const platformDashboard = { ...dashboard, role: "platform_admin", farmId: null };
    mocks.supabase.rpc.mockResolvedValueOnce({ data: platformDashboard, error: null });

    const response = await call("platform_admin", `?farmId=${farmId}`);

    expect(response.status).toBe(200);
    expect(mocks.supabase.rpc).toHaveBeenCalledWith("get_platform_dashboard");
    await expect(response.json()).resolves.toEqual(platformDashboard);
  });

  it("maps a platform permission error to 403", async () => {
    mocks.supabase.rpc.mockResolvedValueOnce({
      data: null,
      error: { code: "42501", message: "Platform administrator permission required." },
    });

    const response = await call("platform_admin");

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({
      error: "Platform administrator permission required.",
    });
  });

  it("hides database errors behind a generic 500", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.supabase.rpc.mockResolvedValueOnce({
      data: null,
      error: { code: "P0001", message: "relation does not exist" },
    });

    const response = await call("owner", `?farmId=${farmId}`);

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({ error: "Could not load dashboard." });
  });
});
