import { readJsonBody } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireIdempotencyKey } from "@/lib/security";
import {
  paginationMetadata,
  paginationRange,
  parsePagination,
} from "@/lib/api/pagination";

const createFarmSchema = z.object({
  name: z.string().trim().min(1).max(128),
  openingCashBalanceKes: z.number().min(0).default(0),
});

export async function GET(request: NextRequest) {
  const pagination = parsePagination(request.nextUrl.searchParams);
  if (!pagination) return apiError("Provide valid page and pageSize values (1-100).", 400);
  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);

    const { from, to } = paginationRange(pagination);
    const { data, error, count } = await supabase
      .from("farm_memberships")
      .select("farm_id, role, farms(id, name, currency, timezone, lifecycle_status)", { count: "exact" })
      .eq("user_id", user.id)
      .order("created_at", { ascending: true })
      .order("farm_id", { ascending: true })
      .range(from, to);

    if (error) {
      console.error("Failed to load farm memberships:", error.code);
      return apiError("Could not load farms.", 500);
    }
    return NextResponse.json({
      data,
      pagination: paginationMetadata(count ?? 0, pagination),
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
      return apiError(error.message, 503);
    }
    console.error("Unexpected farm list error:", error);
    return apiError("Could not load farms.", 500);
  }
}

export async function POST(request: NextRequest) {
  const bodyResult = await readJsonBody(request, 64 * 1024);
  if (!bodyResult.ok) return apiError(bodyResult.message, bodyResult.status);
  const body: unknown = bodyResult.value;

  const parsedBody = createFarmSchema.safeParse(body);
  if (!parsedBody.success) {
    return apiError("Provide a farm name between 1 and 128 characters.", 400);
  }
  const idempotencyKey = requireIdempotencyKey(request);
  if (!idempotencyKey) return apiError("Provide an Idempotency-Key header.", 400);

  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);

    const { data: memberships, error: membershipError } = await supabase
      .from("farm_memberships")
      .select("role")
      .eq("user_id", user.id);
    if (membershipError) {
      console.error("Failed to verify farm creation access:", membershipError.code);
      return apiError("Could not verify farm access.", 500);
    }
    if (memberships?.length && !memberships.some((membership) => membership.role === "owner")) {
      return apiError("Only a farm owner can create or add another farm.", 403);
    }

    const { data: farm, error } = await supabase.rpc("register_farm_as_owner", {
      p_farm_name: parsedBody.data.name,
      p_opening_cash_balance_kes: parsedBody.data.openingCashBalanceKes,
      p_idempotency_key: idempotencyKey,
    });
    if (error) {
      if (error.code === "42501") return apiError(error.message, 403);
      if (error.code === "22023") return apiError(error.message, 400);
      if (error.code === "P0001") return apiError(error.message, 409);
      console.error("Failed to register farm:", error.code);
      return apiError("Could not register farm.", 500);
    }
    const farmData = z.object({
      id: z.string().uuid(),
      farmId: z.string().uuid(),
      status: z.string(),
      role: z.literal("owner"),
    }).safeParse(farm);
    if (!farmData.success) {
      console.error("Farm registration RPC returned an invalid shape.");
      return apiError("Could not register farm.", 500);
    }
    return NextResponse.json({ data: farmData.data }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
      return apiError(error.message, 503);
    }
    console.error("Unexpected farm registration error:", error);
    return apiError("Could not register farm.", 500);
  }
}
