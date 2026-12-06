import { readJsonBody } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { apiError, isUuid } from "@/lib/api";
import { parsePagination, paginationMetadata, paginationRange } from "@/lib/api/pagination";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const farmIdSchema = z.object({ farmId: z.string().uuid() });
const batchIdInUrlSchema = z.object({ batchId: z.string().uuid() });

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const farmId = url.searchParams.get("farmId");
  const batchId = url.searchParams.get("batchId");

  if (!farmId || !isUuid(farmId)) return apiError("Valid farmId required.", 400);
  if (!batchId || !isUuid(batchId)) return apiError("Valid batchId required.", 400);

  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);

    // Verify user has farm permission
    const { data: permissions, error: permError } = await supabase
      .rpc("has_farm_permission", { target_farm_id: farmId, required_permission: "finance.view" });
    if (permError || !permissions) return apiError("Access denied - insufficient permissions.", 403);

    const result = await supabase.rpc("get_batch_profitability", {
      p_farm_id: farmId,
      p_batch_id: batchId,
    });

    if (result.error) {
      if (result.error.code === "42501") return apiError("Access denied.", 403);
      if (result.error.code === "P0001") return apiError("Batch not found or not accessible.", 404);
      return apiError("Could not calculate batch profitability.", 500);
    }

    return NextResponse.json({ data: result.data });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
      return apiError(error.message, 503);
    }
    console.error("Unexpected profitability calculation error:", error);
    return apiError("Could not calculate batch profitability.", 500);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json();
    const { farmId, batchId, financialStatus, finalizedBy, reopenedBy, reopenedReason } = body;

    if (!farmId || !isUuid(farmId)) return apiError("Valid farmId required.", 400);
    if (!batchId || !isUuid(batchId)) return apiError("Valid batchId required.", 400);
    if (!financialStatus) return apiError("Financial status required.", 400);

    const validStatuses = ["in_progress", "awaiting_reconciliation", "provisional", "finalized", "reopened"];
    if (!validStatuses.includes(financialStatus)) return apiError("Invalid financial status.", 400);

    try {
      const supabase = await createSupabaseServerClient();
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user) return apiError("Authentication required.", 401);

      // Check modify permission
      const { data: permissions, error: permError } = await supabase
      .rpc("has_farm_permission", { target_farm_id: farmId, required_permission: "finance.corrections.approve" });
      if (permError || !permissions) return apiError("Access denied - insufficient permissions to modify financial status.", 403);

      // Build update
      const updates: Record<string, unknown> = {
        financial_status: financialStatus,
        updated_at: new Date().toISOString(),
      };

      if (financialStatus === "finalized") {
        updates.finalized_at = new Date().toISOString();
        updates.finalized_by = user.id;
        updates.reopened_at = null;
        updates.reopened_by = null;
        updates.reopened_reason = null;
      }

      if (financialStatus === "reopened") {
        updates.reopened_at = new Date().toISOString();
        updates.reopened_by = finalizedBy ?? user.id;
        updates.reopened_reason = reopenedReason ?? "Batch reopened by authorized correction.";
      }

      const { error } = await supabase
        .from("batch_financial_summaries")
        .update(updates)
        .eq("farm_id", farmId)
        .eq("batch_id", batchId);

      if (error) {
        if (error.code === "42501") return apiError("Access denied.", 403);
        return apiError("Could not update batch financial status.", 500);
      }

      return NextResponse.json({ success: true, financialStatus });
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
        return apiError(error.message, 503);
      }
      return apiError("Could not update batch financial status.", 500);
    }
  } catch (error) {
    console.error("Unexpected error parsing financial status:", error);
    return apiError("Invalid request body.", 400);
  }
}
