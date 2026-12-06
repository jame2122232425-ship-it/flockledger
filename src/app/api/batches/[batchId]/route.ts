import { readJsonBody } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type RouteContext = { params: Promise<{ batchId: string }> };

const batchFields =
  "id, farm_id, batch_code, batch_type, rearing_system, house, house_identifier, date_placed, source, strain, chicks_ordered, chicks_received, date_sold_out, status, remarks, created_at, updated_at";

const updateSchema = z.object({
  farmId: z.string().uuid(),
  rearingSystem: z.string().trim().max(64).nullable(),
  house: z.string().trim().max(64).nullable(),
  source: z.string().trim().max(128).nullable(),
  strain: z.string().trim().max(128).nullable(),
  remarks: z.string().trim().max(2000).nullable(),
});

export async function GET(request: NextRequest, context: RouteContext) {
  const { batchId } = await context.params;
  const parsedBatchId = z.string().uuid().safeParse(batchId);
  const parsedFarmId = z.string().uuid().safeParse(request.nextUrl.searchParams.get("farmId"));
  if (!parsedBatchId.success || !parsedFarmId.success) {
    return apiError("Provide valid batch and farm IDs.", 400);
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);

    const { data: permissions, error: permissionsError } = await supabase.rpc(
      "get_my_farm_permissions",
      { p_farm_id: parsedFarmId.data },
    );
    if (permissionsError) {
      if (permissionsError.code === "42501") return apiError("Farm membership required.", 403);
      console.error("Failed to load batch permissions:", permissionsError.code);
      return apiError("Could not load batch details.", 500);
    }
    const canViewBatches = (permissions ?? []).includes("batches.view")
      || (permissions ?? []).includes("batches.view.assigned");
    if (!canViewBatches) return apiError("Batch view permission required.", 403);
    const canViewFinance = (permissions ?? []).includes("finance.view");
    const [batchResult, performanceResult] = await Promise.all([
      supabase.from("batches")
        .select(batchFields)
        .eq("id", parsedBatchId.data)
        .eq("farm_id", parsedFarmId.data)
        .maybeSingle(),
      supabase.from("batch_performance")
        .select("*")
        .eq("batch_id", parsedBatchId.data)
        .eq("farm_id", parsedFarmId.data)
        .maybeSingle(),
    ]);

    if (batchResult.error || performanceResult.error) {
      console.error(
        "Failed to load batch details:",
        batchResult.error?.code ?? performanceResult.error?.code,
      );
      return apiError("Could not load batch details.", 500);
    }
    if (!batchResult.data) return apiError("Batch not found.", 404);
    if (!performanceResult.data) {
      console.error("Batch performance view returned no row for an existing batch.");
      return apiError("Could not load batch details.", 500);
    }

    const data = canViewFinance
      ? { ...performanceResult.data, ...batchResult.data }
      : {
        batch_id: performanceResult.data.batch_id,
        live_weight_sold_kg: performanceResult.data.live_weight_sold_kg,
        avg_live_weight_sold_kg: performanceResult.data.avg_live_weight_sold_kg,
        mortality_percent: performanceResult.data.mortality_percent,
        livability_percent: performanceResult.data.livability_percent,
        age_days: performanceResult.data.age_days,
        epef: performanceResult.data.epef,
        feed_consumed_kg: performanceResult.data.feed_consumed_kg,
        birds_sold: performanceResult.data.birds_sold,
        dead: performanceResult.data.dead,
        culled: performanceResult.data.culled,
        fcr: performanceResult.data.fcr,
        ...batchResult.data,
      };
    return NextResponse.json({ data });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
      return apiError(error.message, 503);
    }
    console.error("Unexpected batch detail error:", error);
    return apiError("Could not load batch details.", 500);
  }
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  const { batchId } = await context.params;
  const parsedBatchId = z.string().uuid().safeParse(batchId);
  if (!parsedBatchId.success) return apiError("Provide a valid batch ID.", 400);

  const bodyResult = await readJsonBody(request, 64 * 1024);
  if (!bodyResult.ok) return apiError(bodyResult.message, bodyResult.status);
  const body: unknown = bodyResult.value;
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) return apiError("Provide valid operational batch details.", 400);

  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);

    const { data: permissions, error: permissionError } = await supabase.rpc(
      "get_my_farm_permissions",
      { p_farm_id: parsed.data.farmId },
    );
    if (permissionError) {
      if (permissionError.code === "42501") return apiError("Farm membership required.", 403);
      console.error("Failed to verify batch update access:", permissionError.code);
      return apiError("Could not verify batch update access.", 500);
    }
    const canUpdate = (permissions ?? []).includes("batches.update");
    if (!canUpdate) return apiError("You cannot update batch details for this farm.", 403);

    const { data, error } = await supabase.from("batches").update({
      rearing_system: parsed.data.rearingSystem,
      house: parsed.data.house,
      source: parsed.data.source,
      strain: parsed.data.strain,
      remarks: parsed.data.remarks,
    }).eq("id", parsedBatchId.data).eq("farm_id", parsed.data.farmId)
      .eq("status", "running").select(batchFields).maybeSingle();

    if (error) {
      if (error.code === "42501") return apiError("You cannot update this batch.", 403);
      if (error.message.includes("Closed batches are immutable")) return apiError("Closed batches cannot be edited.", 409);
      console.error("Failed to update batch details:", error.code);
      return apiError("Could not update batch details.", 500);
    }
    if (!data) return apiError("Running batch not found or you do not have permission to update it.", 404);
    return NextResponse.json({ data });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
      return apiError(error.message, 503);
    }
    console.error("Unexpected batch update error:", error);
    return apiError("Could not update batch details.", 500);
  }
}
