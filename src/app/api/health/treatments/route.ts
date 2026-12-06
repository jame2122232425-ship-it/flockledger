import { readJsonBody } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { apiError, isUuid } from "@/lib/api";
import { parsePagination, paginationMetadata, paginationRange } from "@/lib/api/pagination";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const treatmentSchema = z.object({
  farmId: z.string().uuid(),
  batchId: z.string().uuid().nullable().optional(),
  incidentId: z.string().uuid().nullable().optional(),
  treatmentDate: z.iso.date(),
  diseaseReason: z.string().trim().max(128),
  productName: z.string().trim().max(128),
  inventoryItemId: z.string().uuid().nullable().optional(),
  quantityUsed: z.number().min(0).optional(),
  unit: z.string().trim().max(32).optional(),
  doseRoute: z.string().trim().max(64).optional(),
  durationDays: z.number().int().min(1),
  withdrawalDays: z.number().int().min(0).default(0),
  costKes: z.number().min(0).default(0),
  givenBy: z.string().trim().max(128).nullable().optional(),
  veterinarianConsulted: z.boolean().default(false),
  remarks: z.string().trim().max(500).nullable().optional(),
});

const selectFields =
  "id, farm_id, batch_id, incident_id, treatment_date, disease_reason, product_name, inventory_item_id, quantity_used, unit, dose_route, duration_days, withdrawal_days, earliest_sale_date, cost_kes, given_by, veterinarian_consulted, remarks, created_at";

export async function GET(request: NextRequest) {
  const pagination = parsePagination(request.nextUrl.searchParams);
  const farmId = request.nextUrl.searchParams.get("farmId");
  if (!pagination) return apiError("Provide valid page and pageSize values (1-100).", 400);
  if (!farmId || !isUuid(farmId)) return apiError("Provide a valid farm ID.", 400);

  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);

    const { from, to } = paginationRange(pagination);
    const { data, error, count } = await supabase
      .from("treatments")
      .select(`${selectFields}, inventory_item:public.inventory_items(name)`, { count: "exact" })
      .eq("farm_id", farmId)
      .order("treatment_date", { ascending: false })
      .range(from, to);
    if (error) {
      if (error.code === "42501") return apiError("Health records access is restricted.", 403);
      console.error("Failed to load treatments:", error.code);
      return apiError("Could not load treatments.", 500);
    }

    return NextResponse.json({
      data,
      pagination: paginationMetadata(count ?? 0, pagination),
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
      return apiError(error.message, 503);
    }
    console.error("Unexpected treatment list error:", error);
    return apiError("Could not load treatments.", 500);
  }
}

export async function POST(request: NextRequest) {
  const bodyResult = await readJsonBody(request, 64 * 1024);
  if (!bodyResult.ok) return apiError(bodyResult.message, bodyResult.status);
  const body: unknown = bodyResult.value;
  const parsed = treatmentSchema.safeParse(body);
  if (!parsed.success) return apiError("Provide valid treatment details.", 400);

  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);

    const { data, error } = await supabase
      .from("treatments")
      .insert({
        farm_id: parsed.data.farmId,
        batch_id: parsed.data.batchId ?? null,
        incident_id: parsed.data.incidentId ?? null,
        treatment_date: parsed.data.treatmentDate,
        disease_reason: parsed.data.diseaseReason,
        product_name: parsed.data.productName,
        inventory_item_id: parsed.data.inventoryItemId ?? null,
        quantity_used: parsed.data.quantityUsed ?? null,
        unit: parsed.data.unit ?? null,
        dose_route: parsed.data.doseRoute ?? null,
        duration_days: parsed.data.durationDays,
        withdrawal_days: parsed.data.withdrawalDays,
        cost_kes: parsed.data.costKes,
        given_by: parsed.data.givenBy ?? null,
        veterinarian_consulted: parsed.data.veterinarianConsulted,
        remarks: parsed.data.remarks ?? null,
      })
      .select(`${selectFields}, inventory_item:public.inventory_items(name)`)
      .single();
    if (error) {
      if (error.code === "42501") return apiError("Health records access is restricted.", 403);
      if (error.code === "23503" || error.code === "23514") return apiError("The treatment does not match this farm or batch.", 400);
      console.error("Failed to create treatment:", error.code);
      return apiError("Could not create treatment.", 500);
    }

    return NextResponse.json({ data }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
      return apiError(error.message, 503);
    }
    console.error("Unexpected treatment creation error:", error);
    return apiError("Could not create treatment.", 500);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json();
    const { treatmentId, farmId, withdrawalDays } = body;

    if (!treatmentId || !farmId) return apiError("Missing treatmentId or farmId.", 400);

    try {
      const supabase = await createSupabaseServerClient();
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user) return apiError("Authentication required.", 401);

      const updates: Record<string, unknown> = {};
      if (withdrawalDays !== undefined) updates.withdrawal_days = withdrawalDays;

      const { error } = await supabase
        .from("treatments")
        .update(updates)
        .eq("id", treatmentId)
        .eq("farm_id", farmId);

      if (error) {
        if (error.code === "42501") return apiError("Health records access is restricted.", 403);
        console.error("Failed to update treatment:", error.code);
        return apiError("Could not update treatment.", 500);
      }

      return NextResponse.json({ success: true });
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
        return apiError(error.message, 503);
      }
      console.error("Unexpected treatment update error:", error);
      return apiError("Could not update treatment.", 500);
    }
  } catch (error) {
    console.error("Unexpected error parsing patch body:", error);
    return apiError("Invalid request body.", 400);
  }
}