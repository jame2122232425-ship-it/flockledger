import { readJsonBody } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { apiError, isUuid } from "@/lib/api";
import { parsePagination, paginationMetadata } from "@/lib/api/pagination";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const scheduleSchema = z.object({
  scheduleName: z.string().trim().max(128).min(1),
  category: z.enum([
    'executive',
    'batch_performance',
    'daily_operations',
    'growth_flock_performance',
    'feed_inventory',
    'poultry_health',
    'financial_performance',
    'employee_activity',
    'general',
  ]),
  frequency: z.enum(['daily', 'weekly', 'monthly', 'quarterly', 'yearly']),
  recipients: z.array(z.string().uuid()).max(100).optional(),
  reporting_period_offset: z.number().int().min(1).max(30).default(1),
  is_active: z.boolean().default(true),
});

function getPaginationBounds(pagination: { page: number; pageSize: number }) {
  const page = pagination.page || 1;
  const pageSize = pagination.pageSize || 20;
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  return { page, pageSize, from, to };
}

function buildPaginationMetadata(
  count: number | null,
  page: number,
  pageSize: number
) {
  return paginationMetadata(count ?? 0, { page, pageSize });
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ farmId: string }> }
) {
  const { farmId: farmIdParam } = await params;
  const url = new URL(request.url);

  if (!isUuid(farmIdParam)) return apiError("Valid farmId required.", 400);

  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);

    // Verify user can view reports
    const { data: permissions, error: permError } = await supabase
      .rpc("has_farm_permission", { target_farm_id: farmIdParam, required_permission: "reports.view" });
    if (permError || !permissions) return apiError("Access denied - insufficient permissions.", 403);

    const parsed = parsePagination(url.searchParams);
    if (!parsed) return apiError("Invalid pagination parameters.", 400);

    const { page, pageSize, from, to } = getPaginationBounds(parsed);

    const { data: schedules, error: fetchError, count } = await supabase
      .from("farm_report_schedules")
      .select("*", { count: "exact" })
      .eq("farm_id", farmIdParam)
      .order("created_at", { ascending: false })
      .range(from, to);

    if (fetchError) {
      if (fetchError.code === "42501") return apiError("Access denied.", 403);
      console.error("Error fetching report schedules:", fetchError);
      return apiError("Could not load report schedules.", 500);
    }

    const metadata = buildPaginationMetadata(count, page, pageSize);

    return NextResponse.json({
      data: schedules,
      pagination: metadata,
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
      return apiError(error.message, 503);
    }
    console.error("Unexpected report schedules error:", error);
    return apiError("Could not load report schedules.", 500);
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ farmId: string }> }
) {
  const { farmId: farmIdParam } = await params;

  if (!isUuid(farmIdParam)) return apiError("Valid farmId required.", 400);

  try {
    const bodyResult = await readJsonBody(request, 64 * 1024);
    if (!bodyResult.ok) return apiError(bodyResult.message, bodyResult.status);
    const body: Record<string, unknown> = typeof bodyResult.value === "object" && bodyResult.value !== null
    ? (bodyResult.value as Record<string, unknown>)
    : {};

    const parsed = scheduleSchema.safeParse({
      ...body,
    });

    if (!parsed.success) {
      return apiError("Invalid schedule configuration.", 400);
    }

    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);

    // Verify report management permission
    const { data: permissions, error: permError } = await supabase
      .rpc("has_farm_permission", { target_farm_id: farmIdParam, required_permission: "reports.manage" });
    if (permError || !permissions) return apiError("Access denied - insufficient permissions.", 403);

    // Calculate next run time based on frequency
    const now = new Date();
    let nextRunDate: Date;

    // Calculate first next run with reporting period offset
    const periodStart = new Date(now);
    periodStart.setDate(periodStart.getDate() - parsed.data.reporting_period_offset);

    switch (parsed.data.frequency) {
      case 'daily':
        nextRunDate = new Date(periodStart);
        nextRunDate.setHours(0, 0, 0, 0);
        break;
      case 'weekly':
        nextRunDate = new Date(periodStart);
        nextRunDate.setDate(periodStart.getDate() + (7 - periodStart.getDay()));
        nextRunDate.setHours(0, 0, 0, 0);
        break;
      case 'monthly':
        nextRunDate = new Date(periodStart.getFullYear(), periodStart.getMonth() + 1, 1);
        nextRunDate.setHours(0, 0, 0, 0);
        break;
      case 'quarterly':
        nextRunDate = new Date(periodStart.getFullYear(), periodStart.getMonth() + 3, 1);
        nextRunDate.setHours(0, 0, 0, 0);
        break;
      case 'yearly':
        nextRunDate = new Date(periodStart.getFullYear() + 1, periodStart.getMonth(), 1);
        nextRunDate.setHours(0, 0, 0, 0);
        break;
    }

    // If calculated next run is in the past, advance it forward
    if (nextRunDate <= now) {
      switch (parsed.data.frequency) {
        case 'daily':
          nextRunDate.setDate(now.getDate() + 1);
          break;
        case 'weekly':
          nextRunDate.setDate(now.getDate() + 7);
          break;
        case 'monthly':
          nextRunDate.setMonth(now.getMonth() + 1);
          break;
        case 'quarterly':
          nextRunDate.setMonth(now.getMonth() + 3);
          break;
        case 'yearly':
          nextRunDate.setFullYear(now.getFullYear() + 1);
          break;
      }
    }

    const { data: schedule, error: insertError } = await supabase
      .from("farm_report_schedules")
      .insert({
        farm_id: farmIdParam,
        schedule_name: parsed.data.scheduleName,
        category: parsed.data.category,
        frequency: parsed.data.frequency,
        recipients: parsed.data.recipients || [],
        reporting_period_offset: parsed.data.reporting_period_offset,
        active: parsed.data.is_active,
        next_run_at: nextRunDate.toISOString(),
      })
      .select()
      .single();

    if (insertError || !schedule) {
      console.error("Error creating report schedule:", insertError);
      return apiError("Could not create report schedule.", 500);
    }

    return NextResponse.json(
      { data: schedule, message: "Report schedule created successfully" },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
      return apiError(error.message, 503);
    }
    console.error("Unexpected report schedule creation error:", error);
    return apiError("Could not create report schedule.", 500);
  }
}
