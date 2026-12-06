import { readJsonBody } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  paginationMetadata,
  paginationRange,
  parsePagination,
} from "@/lib/api/pagination";

const createSchema = z.object({
  farmId: z.string().uuid(),
  itemId: z.string().uuid(),
  batchId: z.string().uuid().nullable().optional(),
  movementType: z.enum(["receipt", "issue", "return", "damaged", "expired"]),
  movementDate: z.iso.date(),
  quantity: z.number()
    .positive()
    .max(999999999.999)
    .refine((value) => Number.isInteger(value * 1000), "Quantity supports up to three decimal places."),
  supplier: z.string().trim().max(128).nullable().optional(),
  invoiceNumber: z.string().trim().max(64).nullable().optional(),
  lotNumber: z.string().trim().max(128).nullable().optional(),
  expiryDate: z.iso.date().nullable().optional(),
  destination: z.string().trim().max(128).nullable().optional(),
  remarks: z.string().trim().max(2000).nullable().optional(),
  requestKey: z.string().uuid(),
});

const fields =
  "id, farm_id, item_id, batch_id, movement_date, received, used, supplier, invoice_number, expiry_date, remarks, created_at, movement_type, lot_number, destination";

export async function GET(request: NextRequest) {
  const pagination = parsePagination(request.nextUrl.searchParams);
  if (!pagination) return apiError("Provide valid page and pageSize values (1-100).", 400);
  const parsed = z.object({ farmId: z.string().uuid(), itemId: z.string().uuid().optional() })
    .safeParse({
      farmId: request.nextUrl.searchParams.get("farmId"),
      itemId: request.nextUrl.searchParams.get("itemId") ?? undefined,
    });
  if (!parsed.success) return apiError("Provide a valid farmId and optional itemId.", 400);
  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);
    const { data: permissions, error: permissionError } = await supabase.rpc(
      "get_my_farm_permissions",
      { p_farm_id: parsed.data.farmId },
    );
    if (permissionError) {
      if (permissionError.code === "42501") return apiError("Inventory view permission required.", 403);
      console.error("Failed to verify stock movement access:", permissionError.code);
      return apiError("Could not verify stock movement access.", 500);
    }
    if (!(permissions ?? []).includes("inventory.view")) {
      return apiError("Inventory view permission required.", 403);
    }
    let query = supabase.from("stock_movements").select(fields, { count: "exact" })
      .eq("farm_id", parsed.data.farmId)
      .order("movement_date", { ascending: false })
      .order("id", { ascending: false });
    if (parsed.data.itemId) query = query.eq("item_id", parsed.data.itemId);
    const { from, to } = paginationRange(pagination);
    const { data, error, count } = await query.range(from, to);
    if (error) {
      console.error("Failed to load stock movements:", error.code);
      return apiError("Could not load stock movements.", 500);
    }
    return NextResponse.json({
      data,
      pagination: paginationMetadata(count ?? 0, pagination),
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) return apiError(error.message, 503);
    console.error("Unexpected stock movement list error:", error);
    return apiError("Could not load stock movements.", 500);
  }
}

export async function POST(request: NextRequest) {
  const bodyResult = await readJsonBody(request, 64 * 1024);
  if (!bodyResult.ok) return apiError(bodyResult.message, bodyResult.status);
  const body: unknown = bodyResult.value;
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid stock movement.", details: parsed.error.flatten() }, { status: 400 });
  }
  const movement = parsed.data;
  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);
    const { data: permissions, error: permissionError } = await supabase.rpc(
      "get_my_farm_permissions",
      { p_farm_id: movement.farmId },
    );
    if (permissionError) {
      if (permissionError.code === "42501") return apiError("Inventory management permission required.", 403);
      console.error("Failed to verify inventory management access:", permissionError.code);
      return apiError("Could not verify inventory management access.", 500);
    }
    if (!(permissions ?? []).includes("inventory.manage")) {
      return apiError("Inventory management permission required.", 403);
    }
    const { data, error } = await supabase.rpc("record_inventory_movement", {
      p_farm_id: movement.farmId,
      p_item_id: movement.itemId,
      p_batch_id: movement.batchId ?? null,
      p_movement_type: movement.movementType,
      p_movement_date: movement.movementDate,
      p_quantity: movement.quantity,
      p_supplier: movement.supplier ?? null,
      p_invoice_number: movement.invoiceNumber ?? null,
      p_lot_number: movement.lotNumber ?? null,
      p_expiry_date: movement.expiryDate ?? null,
      p_destination: movement.destination ?? null,
      p_remarks: movement.remarks ?? null,
      p_request_key: movement.requestKey,
    });
    if (error) {
      if (error.code === "42501") return apiError("You cannot manage inventory for this farm.", 403);
      if (error.code === "22023") return apiError(error.message, 400);
      if (error.code === "23503") return apiError("The item or batch does not match this farm.", 400);
      if (error.code === "P0001") return apiError(error.message, 409);
      console.error("Failed to create stock movement:", error.code);
      return apiError("Could not create stock movement.", 500);
    }
    return NextResponse.json({ data }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) return apiError(error.message, 503);
    console.error("Unexpected stock movement creation error:", error);
    return apiError("Could not create stock movement.", 500);
  }
}
