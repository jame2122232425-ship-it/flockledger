import { readJsonBody } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { apiError, isUuid } from "@/lib/api";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  paginationMetadata,
  paginationRange,
  parsePagination,
} from "@/lib/api/pagination";

const requestSchema = z.object({
  farmId: z.string().uuid(),
  itemId: z.string().uuid(),
  batchId: z.string().uuid().nullable().optional(),
  requestType: z.enum(["receipt", "usage"]),
  requestDate: z.iso.date(),
  quantity: z.number()
    .positive()
    .max(999999999.999)
    .refine((value) => Number.isInteger(value * 1000), "Quantity supports up to three decimal places."),
  reason: z.string().trim().min(1).max(2000),
  lotNumber: z.string().trim().max(128).nullable().optional(),
  expiryDate: z.iso.date().nullable().optional(),
  requestKey: z.string().uuid(),
});

export async function GET(request: NextRequest) {
  const pagination = parsePagination(request.nextUrl.searchParams);
  if (!pagination) return apiError("Provide valid page and pageSize values (1-100).", 400);
  const farmId = request.nextUrl.searchParams.get("farmId");
  if (!farmId || !isUuid(farmId)) return apiError("Provide a valid farm ID.", 400);

  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);
    const { data: permissions, error: permissionError } = await supabase.rpc(
      "get_my_farm_permissions",
      { p_farm_id: farmId },
    );
    if (permissionError) {
      if (permissionError.code === "42501") return apiError("Inventory adjustment access is restricted.", 403);
      console.error("Failed to verify adjustment request access:", permissionError.code);
      return apiError("Could not verify inventory adjustment access.", 500);
    }
    if (!(permissions ?? []).includes("inventory.view")) {
      return apiError("Inventory adjustment access is restricted.", 403);
    }
    const { from, to } = paginationRange(pagination);
    const { data, error, count } = await supabase
      .from("inventory_adjustment_requests")
      .select("id, farm_id, item_id, batch_id, request_type, request_date, quantity, reason, lot_number, expiry_date, requested_by, status, decided_by, decided_at, decision_note, stock_movement_id, created_at, inventory_items(name, unit)", { count: "exact" })
      .eq("farm_id", farmId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to);
    if (error) {
      if (error.code === "42501") return apiError("Inventory adjustment access is restricted.", 403);
      console.error("Failed to load inventory adjustment requests:", error.code);
      return apiError("Could not load inventory adjustment requests.", 500);
    }

    return NextResponse.json({
      data: data.map((adjustment) => ({
        ...adjustment,
        can_decide: adjustment.requested_by !== user.id,
      })),
      pagination: paginationMetadata(count ?? 0, pagination),
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
      return apiError(error.message, 503);
    }
    console.error("Unexpected inventory adjustment request list error:", error);
    return apiError("Could not load inventory adjustment requests.", 500);
  }
}

export async function POST(request: NextRequest) {
  const bodyResult = await readJsonBody(request, 64 * 1024);
  if (!bodyResult.ok) return apiError(bodyResult.message, bodyResult.status);
  const body: unknown = bodyResult.value;
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid inventory adjustment request.", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);
    const input = parsed.data;
    const { data, error } = await supabase.rpc("create_inventory_adjustment_request_with_lot", {
      p_farm_id: input.farmId,
      p_item_id: input.itemId,
      p_batch_id: input.batchId ?? null,
      p_request_type: input.requestType,
      p_request_date: input.requestDate,
      p_quantity: input.quantity,
      p_reason: input.reason,
      p_request_key: input.requestKey,
      p_lot_number: input.lotNumber ?? null,
      p_expiry_date: input.expiryDate ?? null,
    });
    if (error) {
      if (error.code === "42501") return apiError("Inventory adjustment request permission required.", 403);
      if (error.code === "22023") return apiError(error.message, 400);
      if (error.code === "23503" || error.code === "23514") return apiError("The item or batch does not match this farm.", 400);
      console.error("Failed to create inventory adjustment request:", error.code);
      return apiError("Could not create inventory adjustment request.", 500);
    }

    return NextResponse.json({ data }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
      return apiError(error.message, 503);
    }
    console.error("Unexpected inventory adjustment request creation error:", error);
    return apiError("Could not create inventory adjustment request.", 500);
  }
}
