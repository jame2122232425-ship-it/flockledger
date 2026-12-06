import { readJsonBody } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { apiError, isUuid } from "@/lib/api";
import { parsePagination, paginationMetadata, paginationRange } from "@/lib/api/pagination";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const paginationSchema = z.object({
  page: z.coerce.number().default(1),
  pageSize: z.coerce.number().default(20),
});

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const farmId = url.searchParams.get("farmId");

  if (!farmId || !isUuid(farmId)) return apiError("Valid farmId required.", 400);

  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);

    // Verify user has farm permission
    const { data: permissions, error: permError } = await supabase
      .rpc("has_farm_permission", { p_farm_id: farmId, p_permission: "finance.view" });
    if (permError || !permissions) return apiError("Access denied - insufficient permissions.", 403);

    const parsed = paginationSchema.safeParse({
      page: url.searchParams.get("page") ?? "1",
      pageSize: url.searchParams.get("pageSize") ?? "20",
    });
    if (!parsed.success) return apiError("Invalid pagination parameters.", 400);

    const { from, to, count, metadata } = parsedRangeWithCount(
      parsed.data,
      supabase,
      farmId
    );

    // Get batch financial summaries
    const { data: summaries, error: sumError } = await supabase
      .from("batch_financial_summaries")
      .select(
        `
        *,
        batches:public.batches(id, batch_name, production_type, placement_date, closure_date, initial_birds)
      `,
        { count: "exact" }
      )
      .eq("farm_id", farmId)
      .order("updated_at", { ascending: false })
      .range(from, to);

    if (sumError) {
      if (sumError.code === "42501") return apiError("Access denied.", 403);
      console.error("Error fetching farm profitability summaries:", sumError.code);
      return apiError("Could not load farm profitability summaries.", 500);
    }

    // Calculate overview totals
    const totalRevenue = summaries.reduce(
      (sum, s) => sum + Number(s.gross_sales_revenue ?? 0),
      0
    );
    const totalCost = summaries.reduce(
      (sum, s) => sum + Number(s.total_feed_cost ?? 0) + Number(s.total_chick_cost ?? 0),
      0
    );
    const totalProfit = summaries.reduce(
      (sum, s) => {
        const netRevenue = Number(s.net_recognized_revenue ?? 0);
        const totalCost = Number(s.total_feed_cost ?? 0) + Number(s.total_chick_cost ?? 0) +
                         Number(s.total_health_cost ?? 0) + Number(s.total_labor_cost ?? 0) +
                         Number(s.total_utility_cost ?? 0) + Number(s.total_other_cost ?? 0);
        return sum + (netRevenue - totalCost);
      },
      0
    );
    const totalMargin = totalRevenue > 0 ? (totalProfit / totalRevenue) * 100 : 0;
    const profitableCount = summaries.filter(
      (s) => Number(s.net_profit ?? 0) > 0
    ).length;
    const lossCount = summaries.filter(
      (s) => Number(s.net_profit ?? 0) < 0
    ).length;
    const provisionalCount = summaries.filter(
      (s) => s.financial_status === "provisional"
    ).length;

    return NextResponse.json({
      data: {
        summaries,
        overview: {
          totalRevenue: Number(totalRevenue.toFixed(2)),
          totalCost: Number(totalCost.toFixed(2)),
          totalProfit: Number(totalProfit.toFixed(2)),
          profitMargin: Number(totalMargin.toFixed(2)),
          profitableBatches: profitableCount,
          lossMakingBatches: lossCount,
          provisionalBatches: provisionalCount,
          totalBatches: summaries.length,
        },
        pagination: metadata,
      },
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
      return apiError(error.message, 503);
    }
    console.error("Unexpected farm profitability error:", error);
    return apiError("Could not load farm profitability overview.", 500);
  }
}

function parsedRangeWithCount(
  pagination: { page: number; pageSize: number },
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>,
  farmId: string
) {
  const page = pagination.page || 1;
  const pageSize = pagination.pageSize || 20;
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  const { data: summaries, error, count } = supabase
    .from("batch_financial_summaries")
    .select(`*, batches:public.batches(id, batch_name, production_type, placement_date, closure_date, initial_birds)`, {
      count: "exact",
    })
    .eq("farm_id", farmId)
    .order("updated_at", { ascending: false })
    .range(from, to);

  const metadata = paginationMetadata(count ?? 0, {
    page,
    pageSize,
  });

  return { from, to, count, metadata };
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json();
    const { farmId, batchIds, financialStatus, finalizedBy } = body;

    if (!farmId || !isUuid(farmId)) return apiError("Valid farmId required.", 400);
    if (!Array.isArray(batchIds) || batchIds.length === 0)
      return apiError("Batch IDs array required.", 400);
    if (!financialStatus) return apiError("Financial status required.", 400);

    const validStatuses = [
      "in_progress",
      "awaiting_reconciliation",
      "provisional",
      "finalized",
      "reopened",
    ];
    if (!validStatuses.includes(financialStatus))
      return apiError("Invalid financial status.", 400);

    try {
      const supabase = await createSupabaseServerClient();
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user) return apiError("Authentication required.", 401);

      const { data: permissions, error: permError } = await supabase
        .rpc("has_farm_permission", {
          p_farm_id: farmId,
          p_permission: "finance.corrections.approve",
        });
      if (permError || !permissions) return apiError("Access denied.", 403);

      // Update all specified batches
      const updateData: Record<string, unknown> = {
        financial_status: financialStatus,
        updated_at: new Date().toISOString(),
      };

      if (financialStatus === "finalized") {
        updateData.finalized_at = new Date().toISOString();
        updateData.finalized_by = finalizedBy ?? user.id;
      }

      if (financialStatus === "reopened") {
        updateData.reopened_at = new Date().toISOString();
        updateData.reopened_by = finalizedBy ?? user.id;
      }

      // Update each batch
      for (const batchId of batchIds) {
        await supabase
          .from("batch_financial_summaries")
          .update(updateData)
          .eq("farm_id", farmId)
          .eq("batch_id", batchId);
      }

      return NextResponse.json({
        success: true,
        financialStatus,
        updatedBatches: batchIds.length,
      });
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
        return apiError(error.message, 503);
      }
      return apiError("Could not batch update financial status.", 500);
    }
  } catch (error) {
    console.error("Unexpected error parsing batch status update:", error);
    return apiError("Invalid request body.", 400);
  }
}