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
  batchId: z.string().uuid(),
  itemId: z.string().uuid(),
  consumptionDate: z.iso.date(),
  quantityKg: z.number().positive().max(999999.999)
    .refine((value) => Number.isInteger(value * 1000), "Quantity supports up to three decimal places."),
});

const fields =
  "id, farm_id, batch_id, item_id, consumption_date, quantity_kg, recorded_by, created_at";

export async function GET(request: NextRequest) {
  const pagination = parsePagination(request.nextUrl.searchParams);
  if (!pagination) return apiError("Provide valid page and pageSize values (1-100).", 400);
  const parsed = z.object({
    farmId: z.string().uuid(),
    batchId: z.string().uuid().optional(),
    itemId: z.string().uuid().optional(),
  }).safeParse({
    farmId: request.nextUrl.searchParams.get("farmId"),
    batchId: request.nextUrl.searchParams.get("batchId") ?? undefined,
    itemId: request.nextUrl.searchParams.get("itemId") ?? undefined,
  });
  if (!parsed.success) return apiError("Provide valid farmId, optional batchId and itemId.", 400);

  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);

    const { data: permissions, error: permError } = await supabase.rpc(
      "get_my_farm_permissions",
      { p_farm_id: parsed.data.farmId },
    );
    if (permError || !(permissions ?? []).includes("inventory.view")) {
      return apiError("Feed consumption access is restricted.", 403);
    }

    let query = supabase.from("feed_consumption_logs").select(fields, { count: "exact" })
      .eq("farm_id", parsed.data.farmId)
      .order("consumption_date", { ascending: false })
      .order("id", { ascending: false });
    if (parsed.data.batchId) query = query.eq("batch_id", parsed.data.batchId);
    if (parsed.data.itemId) query = query.eq("item_id", parsed.data.itemId);

    const { from, to } = paginationRange(pagination);
    const { data, error, count } = await query.range(from, to);
    if (error) {
      console.error("Failed to load feed consumption logs:", error.code);
      return apiError("Could not load feed consumption logs.", 500);
    }

    return NextResponse.json({
      data,
      pagination: paginationMetadata(count ?? 0, pagination),
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
      return apiError(error.message, 503);
    }
    console.error("Unexpected feed consumption list error:", error);
    return apiError("Could not load feed consumption logs.", 500);
  }
}

export async function POST(request: NextRequest) {
  const bodyResult = await readJsonBody(request, 64 * 1024);
  if (!bodyResult.ok) return apiError(bodyResult.message, bodyResult.status);
  const body: unknown = bodyResult.value;
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid feed consumption log.", details: parsed.error.flatten() }, { status: 400 });
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);

    const { data: permissions, error: permError } = await supabase.rpc(
      "get_my_farm_permissions",
      { p_farm_id: parsed.data.farmId },
    );
    if (permError || !(permissions ?? []).includes("inventory.manage")) {
      return apiError("Feed consumption management permission required.", 403);
    }

    const log = parsed.data;
    const { data, error } = await supabase.from("feed_consumption_logs").insert({
      farm_id: log.farmId,
      batch_id: log.batchId,
      item_id: log.itemId,
      consumption_date: log.consumptionDate,
      quantity_kg: log.quantityKg,
      recorded_by: user.id,
    }).select(fields).single();

    if (error) {
      if (error.code === "42501") return apiError("You cannot record feed consumption for this farm.", 403);
      if (error.code === "23503") return apiError("Invalid batch or item for this farm.", 400);
      console.error("Failed to create feed consumption log:", error.code);
      return apiError("Could not create feed consumption log.", 500);
    }

    return NextResponse.json({ data }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
      return apiError(error.message, 503);
    }
    console.error("Unexpected feed consumption creation error:", error);
    return apiError("Could not create feed consumption log.", 500);
  }
}