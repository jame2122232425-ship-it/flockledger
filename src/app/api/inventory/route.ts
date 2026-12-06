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
  name: z.string().trim().min(1).max(128),
  itemType: z.string().trim().min(1).max(64).optional(),
  category: z.enum([
    "feed",
    "medicine_vaccine",
    "vitamin_supplement",
    "disinfectant_cleaning",
    "equipment_tools",
    "packaging_miscellaneous",
  ]).nullable().optional(),
  unit: z.string().trim().min(1).max(32),
  reorderLevel: z.number().min(0).default(0),
  minimumStockLevel: z.number().min(0).default(0),
  sku: z.string().trim().max(64).nullable().optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  preferredSupplier: z.string().trim().max(128).nullable().optional(),
  storageInstructions: z.string().trim().max(1000).nullable().optional(),
  manufacturer: z.string().trim().max(128).nullable().optional(),
  expiryDate: z.iso.date().nullable().optional(),
});

export async function GET(request: NextRequest) {
  const pagination = parsePagination(request.nextUrl.searchParams);
  if (!pagination) return apiError("Provide valid page and pageSize values (1-100).", 400);
  const parsed = z.object({ farmId: z.string().uuid() }).safeParse({
    farmId: request.nextUrl.searchParams.get("farmId"),
  });
  if (!parsed.success) return apiError("Provide a valid farmId.", 400);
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
      console.error("Failed to verify inventory access:", permissionError.code);
      return apiError("Could not verify inventory access.", 500);
    }
    if (!(permissions ?? []).includes("inventory.view")) {
      return apiError("Inventory view permission required.", 403);
    }
    const { from, to } = paginationRange(pagination);
    const { data, error, count } = await supabase.from("inventory_balances")
      .select("item_id, name, item_type, unit, reorder_level, expiry_date, total_received, total_used, balance, category, sku, description, minimum_stock_level, preferred_supplier, storage_instructions, manufacturer, is_active", { count: "exact" })
      .eq("farm_id", parsed.data.farmId)
      .order("name", { ascending: true })
      .order("item_id", { ascending: true })
      .range(from, to);
    if (error) {
      console.error("Failed to load inventory:", error.code);
      return apiError("Could not load inventory.", 500);
    }
    const itemIds = data.map((item) => item.item_id);
    const { data: lots, error: lotError } = itemIds.length
      ? await supabase.from("inventory_lot_balances")
        .select("item_id, lot_number, expiry_date, balance")
        .eq("farm_id", parsed.data.farmId)
        .in("item_id", itemIds)
      : { data: [], error: null };
    if (lotError) {
      console.error("Failed to load inventory lot balances:", lotError.code);
      return apiError("Could not load inventory expiry details.", 500);
    }

    const lotsByItem = new Map<string, typeof lots>();
    for (const lot of lots ?? []) {
      const current = lotsByItem.get(lot.item_id) ?? [];
      current.push(lot);
      lotsByItem.set(lot.item_id, current);
    }
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const expiryWarningDate = new Date(today);
    expiryWarningDate.setUTCDate(expiryWarningDate.getUTCDate() + 30);
    return NextResponse.json({
      data: data.map((item) => {
        const itemLots = lotsByItem.get(item.item_id) ?? [];
        const category = item.category ?? (
          /medicine|vaccine/i.test(item.item_type) ? "medicine_vaccine" : null
        );
        const expiryDates = itemLots
          .filter((lot) => Number(lot.balance) > 0 && lot.expiry_date)
          .map((lot) => new Date(`${lot.expiry_date}T00:00:00Z`));
        if (!expiryDates.length && item.expiry_date) {
          expiryDates.push(new Date(`${item.expiry_date}T00:00:00Z`));
        }
        const expiredLots = expiryDates.filter((date) => date < today);
        const expiringLots = expiryDates.filter((date) => date >= today && date <= expiryWarningDate);
        const balance = Number(item.balance);
        const threshold = Math.max(Number(item.reorder_level), Number(item.minimum_stock_level));
        const status = balance <= 0
          ? "OUT_OF_STOCK"
          : expiredLots.length
            ? "EXPIRED"
            : expiringLots.length
              ? "EXPIRING_SOON"
              : balance <= threshold
                ? "LOW_STOCK"
                : "OK";
        const soonestExpiry = expiryDates.sort((left, right) => left.getTime() - right.getTime())[0];
        return {
          ...item,
          category,
          status,
          expired_lot_count: expiredLots.length,
          expiring_lot_count: expiringLots.length,
          soonest_expiry_date: soonestExpiry?.toISOString().slice(0, 10) ?? null,
          lots: itemLots.map((lot) => ({ ...lot, balance: Number(lot.balance) })),
        };
      }),
      pagination: paginationMetadata(count ?? 0, pagination),
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) return apiError(error.message, 503);
    console.error("Unexpected inventory list error:", error);
    return apiError("Could not load inventory.", 500);
  }
}

export async function POST(request: NextRequest) {
  const bodyResult = await readJsonBody(request, 64 * 1024);
  if (!bodyResult.ok) return apiError(bodyResult.message, bodyResult.status);
  const body: unknown = bodyResult.value;
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid inventory item.", details: parsed.error.flatten() }, { status: 400 });
  }
  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);
    const { data: permissions, error: permissionError } = await supabase.rpc(
      "get_my_farm_permissions",
      { p_farm_id: parsed.data.farmId },
    );
    if (permissionError) {
      if (permissionError.code === "42501") return apiError("Inventory management permission required.", 403);
      console.error("Failed to verify inventory management access:", permissionError.code);
      return apiError("Could not verify inventory access.", 500);
    }
    if (!(permissions ?? []).includes("inventory.manage")) {
      return apiError("Inventory management permission required.", 403);
    }
    const item = parsed.data;
    const { data, error } = await supabase.from("inventory_items").insert({
      farm_id: item.farmId,
      name: item.name,
      item_type: item.itemType ?? item.category ?? "general",
      category: item.category ?? null,
      unit: item.unit,
      reorder_level: item.reorderLevel,
      minimum_stock_level: item.minimumStockLevel,
      sku: item.sku ?? null,
      description: item.description ?? null,
      preferred_supplier: item.preferredSupplier ?? null,
      storage_instructions: item.storageInstructions ?? null,
      manufacturer: item.manufacturer ?? null,
      expiry_date: item.expiryDate ?? null,
    }).select("id, farm_id, name, item_type, category, unit, reorder_level, minimum_stock_level, sku, description, preferred_supplier, storage_instructions, manufacturer, expiry_date, is_active, created_at").single();
    if (error) {
      if (error.code === "23505") return apiError("An inventory item with that name or SKU already exists.", 409);
      if (error.code === "42501") return apiError("You cannot manage inventory for this farm.", 403);
      console.error("Failed to create inventory item:", error.code);
      return apiError("Could not create inventory item.", 500);
    }
    return NextResponse.json({ data }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) return apiError(error.message, 503);
    console.error("Unexpected inventory item creation error:", error);
    return apiError("Could not create inventory item.", 500);
  }
}
