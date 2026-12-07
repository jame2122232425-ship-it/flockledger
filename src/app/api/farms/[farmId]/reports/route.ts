import { readJsonBody } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { apiError, isUuid } from "@/lib/api";
import { parsePagination, paginationMetadata, paginationRange } from "@/lib/api/pagination";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const farmIdParamSchema = z.object({ farmId: z.string().uuid() });
const reportParamsSchema = z.object({
  category: z.enum(['executive', 'batch_performance', 'daily_operations', 'growth_flock_performance', 'feed_inventory', 'poultry_health', 'financial_performance', 'employee_activity', 'general']).optional(),
  periodStart: z.string().optional(),
  periodEnd: z.string().optional(),
});

// Create executive report endpoint
const createExecutiveReportSchema = z.object({
  category: z.literal('executive'),
  periodStart: z.string().datetime().optional().default(() => new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()), // Start of last 7 days
  periodEnd: z.string().datetime().optional().default(() => new Date().toISOString()), // Now
  recipients: z.array(z.string()).optional(),
});

// Manual report generation schema
const generateReportSchema = z.object({
  farmId: z.string().uuid(),
  category: z.enum(['executive', 'batch_performance', 'daily_operations', 'growth_flock_performance', 'feed_inventory', 'poultry_health', 'financial_performance', 'employee_activity', 'general']),
  periodStart: z.string().datetime(),
  periodEnd: z.string().datetime(),
  title: z.string().trim().max(256).optional(),
});

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ farmId: string }> }
) {
  const { farmId: farmIdParam } = await params;
  const url = new URL(request.url);

  if (!isUuid(farmIdParam)) return apiError("Valid farmId required.", 400);

  const activeRelations = new Set([
    'farm_reports.*',
    'batches.*',
    'instructors.*',
    'inventory.*',
    'treatments.*',
    'health_alerts.*',
    'students.*',
    'mizuni_tea_gardens.*',
    'herbs.*',
    'spices.*',
    'system_settings.*',
  ]);

  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);

    // Verify user has farm permission
    const { data: permissions, error: permError } = await supabase
      .rpc("has_farm_permission", { target_farm_id: farmIdParam, required_permission: "dashboard.view" });
    if (permError || !permissions) return apiError("Access denied - insufficient permissions.", 403);

    const queryParams = reportParamsSchema.safeParse({
      category: url.searchParams.get("category") ?? undefined,
      periodStart: url.searchParams.get("periodStart") ?? undefined,
      periodEnd: url.searchParams.get("periodEnd") ?? undefined,
    });

    if (!queryParams.success) return apiError("Invalid report parameters.", 400);

    const parsed = parsePagination(url.searchParams);
    if (!parsed) return apiError("Invalid pagination parameters.", 400);

    const { page, pageSize, from, to } = getPaginationBounds(parsed);

    // Fetch farm-scoped reports. Auth user details are added below through
    // narrowly scoped profile and membership lookups.
    let query = supabase
      .from("farm_reports")
      .select("*", { count: "exact" })
      .eq("farm_id", farmIdParam)
      .order("created_at", { ascending: false });

    // Apply filters
    if (queryParams.data?.category) {
      query = query.eq("category", queryParams.data.category);
    }
    if (queryParams.data?.periodStart) {
      query = query.gte("reporting_period_start", queryParams.data.periodStart);
    }
    if (queryParams.data?.periodEnd) {
      query = query.lte("reporting_period_end", queryParams.data.periodEnd);
    }

    const { data: reports, error: fetchError, count } = await query.range(from, to);

    if (fetchError) {
      if (fetchError.code === "42501") return apiError("Access denied.", 403);
      console.error("Error fetching farm reports:", fetchError);
      return apiError("Could not load farm reports.", 500);
    }

    const reportRows = reports ?? [];
    const generatorIds = [...new Set(reportRows.flatMap((report) => report.generated_by ? [report.generated_by] : []))];
    const namesByUserId = new Map<string, string | null>();
    const rolesByUserId = new Map<string, string>();
    if (generatorIds.length) {
      try {
        const admin = createSupabaseAdminClient();
        const [profileResult, membershipResult] = await Promise.all([
          admin.from("profiles").select("id, full_name").in("id", generatorIds),
          admin.from("farm_memberships").select("user_id, role").eq("farm_id", farmIdParam).in("user_id", generatorIds),
        ]);
        if (profileResult.error) console.error("Failed to load report generator names:", profileResult.error.code);
        else for (const profile of profileResult.data ?? []) namesByUserId.set(profile.id, profile.full_name);
        if (membershipResult.error) console.error("Failed to load report generator roles:", membershipResult.error.code);
        else for (const membership of membershipResult.data ?? []) rolesByUserId.set(membership.user_id, membership.role);
      } catch (lookupError) {
        console.error("Failed to load report generator details:", lookupError);
      }
    }
    const reportsWithGenerator = reportRows.map((report) => ({
      ...report,
      generated_by_name: report.generated_by ? namesByUserId.get(report.generated_by) ?? null : null,
      generated_by_role: report.generated_by ? rolesByUserId.get(report.generated_by) ?? null : null,
    }));

    const metadata = buildPaginationMetadata(count, page, pageSize);

    return NextResponse.json({
      data: reportsWithGenerator,
      pagination: metadata,
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
      return apiError(error.message, 503);
    }
    console.error("Unexpected farm reports error:", error);
    return apiError("Could not load farm reports.", 500);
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

    // Try executive report creation first (only when category is executive or unset)
    const bodyCategory = body.category;
    const isExecutiveRequest = bodyCategory === 'executive' || bodyCategory === undefined;

    if (isExecutiveRequest) {
      const executiveSchema = createExecutiveReportSchema.safeParse({
        ...body,
        farmId: farmIdParam,
        category: "executive",
        recipients: body.recipients,
      });

      if (executiveSchema.success) {
        return await createExecutiveReport(farmIdParam, executiveSchema.data, request);
      }
    }

    // Try manual report generation for other categories
    const manualSchema = generateReportSchema.safeParse({
      ...body,
      farmId: farmIdParam,
    });

    if (manualSchema.success) {
      return await generateManualReport(manualSchema.data, request);
    }

    return apiError(
      "Provide either executive report parameters or generate a report by category with periodStart and periodEnd.",
      400
    );
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
      return apiError(error.message, 503);
    }
    console.error("Unexpected error creating report:", error);
    return apiError("Could not create report.", 500);
  }
}

async function createExecutiveReport(
  farmIdParam: string,
  data: z.infer<typeof createExecutiveReportSchema>,
  request: NextRequest
) {
  const supabase = await createSupabaseServerClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return apiError("Authentication required.", 401);

  // Verify user has farm permission
  const { data: permissions, error: permError } = await supabase
    .rpc("has_farm_permission", { target_farm_id: farmIdParam, required_permission: "dashboard.view" });
  if (permError || !permissions) return apiError("Access denied - insufficient permissions.", 403);

  // Parse date range
  const periodStart = new Date(data.periodStart);
  const periodEnd = new Date(data.periodEnd);

  if (isNaN(periodStart.getTime()) || isNaN(periodEnd.getTime())) {
    return apiError("Invalid date range.", 400);
  }

  if (periodStart >= periodEnd) {
    return apiError("periodStart must be before periodEnd.", 400);
  }

  // Generate report via RPC
  const { data: reportData, error: rpcError } = await supabase.rpc("get_farm_executive_report", {
    p_farm_id: farmIdParam,
    p_period_start: periodStart.toISOString().split('T')[0],
    p_period_end: periodEnd.toISOString().split('T')[0],
  });

  if (rpcError || !reportData) {
    console.error("Error generating executive report via RPC:", rpcError);
    return apiError("Could not generate report data.", 500);
  }

  // Create report record
  const { data: report, error: createError } = await supabase
    .from("farm_reports")
    .insert({
      farm_id: farmIdParam,
      category: "executive",
      reporting_period_start: periodStart.toISOString().split('T')[0],
      reporting_period_end: periodEnd.toISOString().split('T')[0],
      title: `Executive Report - ${periodStart.toLocaleDateString()} to ${periodEnd.toLocaleDateString()}`,
      data: reportData,
      data_completeness: reportData.data_completeness,
      generation_method: "manual",
      generated_by: user.id,
    })
    .select()
    .single();

  if (createError || !report) {
    console.error("Error creating report record:", createError);
    return apiError("Could not save report.", 500);
  }

  return NextResponse.json({ data: report, message: "Report generated successfully" }, { status: 201 });
}

async function generateManualReport(
  data: z.infer<typeof generateReportSchema>,
  request: NextRequest
) {
  const supabase = await createSupabaseServerClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return apiError("Authentication required.", 401);

  // Verify user has farm permission
  const { data: permissions, error: permError } = await supabase
    .rpc("has_farm_permission", { target_farm_id: data.farmId, required_permission: "dashboard.view" });
  if (permError || !permissions) return apiError("Access denied - insufficient permissions.", 403);

  const periodStart = new Date(data.periodStart);
  const periodEnd = new Date(data.periodEnd);

  if (isNaN(periodStart.getTime()) || isNaN(periodEnd.getTime())) {
    return apiError("Invalid date range.", 400);
  }

  if (periodStart >= periodEnd) {
    return apiError("periodStart must be before periodEnd.", 400);
  }

  const periodStartStr = periodStart.toISOString().split('T')[0];
  const periodEndStr = periodEnd.toISOString().split('T')[0];

  const farmId = data.farmId as string;

  if (data.category === "general") {
    const rpcByCategory = [
      ["executive", "get_farm_executive_report"],
      ["batch_performance", "get_batch_performance_report"],
      ["daily_operations", "get_daily_operations_report"],
      ["growth_flock_performance", "get_growth_flock_performance_report"],
      ["feed_inventory", "get_feed_inventory_report"],
      ["poultry_health", "get_poultry_health_report"],
      ["financial_performance", "get_financial_performance_report"],
      ["employee_activity", "get_employee_activity_report"],
    ] as const;
    const sourceReports: Record<string, Record<string, unknown>> = {};
    for (const [category, rpcName] of rpcByCategory) {
      const { data: rpcData, error: rpcError } = await supabase.rpc(rpcName, {
        p_farm_id: farmId,
        p_period_start: periodStartStr,
        p_period_end: periodEndStr,
      });
      if (rpcError || !rpcData) {
        console.error(`Error generating ${category} section for general report:`, rpcError);
        if (rpcError?.code === "42501") return apiError("Access denied.", 403);
        return apiError("Could not generate all sections of the general report.", 500);
      }
      sourceReports[category] = rpcData as Record<string, unknown>;
    }

    const executive = sourceReports.executive;
    const financial = sourceReports.financial_performance;
    const batches = sourceReports.batch_performance;
    const health = sourceReports.poultry_health;
    const feed = sourceReports.feed_inventory;
    const growth = sourceReports.growth_flock_performance;
    const employee = sourceReports.employee_activity;
    const executiveFinancials = (executive.financials ?? {}) as Record<string, unknown>;
    const healthSummary = Object.fromEntries(Object.entries(health).filter(([key, value]) =>
      !["farm_id", "reporting_period_start", "reporting_period_end", "generated_at", "data_completeness", "incidents"].includes(key) && typeof value !== "object" && typeof value !== "undefined",
    ));
    const reportCompleteness = Object.values(sourceReports).some((section) => section.data_completeness === "unavailable" || section.data_completeness === "reconciliation_required")
      ? "unavailable"
      : Object.values(sourceReports).some((section) => section.data_completeness !== "complete") ? "partially_complete" : "complete";
    const reportData = {
      farm_id: farmId,
      reporting_period_start: periodStartStr,
      reporting_period_end: periodEndStr,
      title: data.title || `General Farm Report - ${periodStartStr} to ${periodEndStr}`,
      category: "general",
      overview: executive.overview,
      financials: {
        recognized_revenue: financial.total_revenue_kes ?? executiveFinancials.recognized_revenue,
        cash_collected: financial.total_cash_collected_kes ?? executiveFinancials.cash_collected,
        outstanding_receivables: financial.total_outstanding_kes ?? executiveFinancials.outstanding_receivables,
        total_costs: executiveFinancials.total_costs,
        net_profit: executiveFinancials.net_profit,
      },
      batches: {
        batch_count: batches.batch_count,
        birds_present_estimate: growth.birds_present_estimate,
        alive_on_hand: growth.alive_on_hand,
        feed_conversion_ratio_estimate: growth.feed_conversion_ratio_estimate,
        days_to_market_estimate: growth.days_to_market_estimate,
      },
      health: healthSummary,
      inventory: {
        total_feed_kg: feed.total_feed_kg,
        total_feed_cost_kes: feed.total_feed_cost_kes,
        feed_types_delivered: feed.feed_types_delivered,
        birds_present: feed.birds_present,
        deliveries: feed.feed_deliveries,
      },
      employees: employee.workers,
      growth: {
        birds_present_estimate: growth.birds_present_estimate,
        alive_on_hand: growth.alive_on_hand,
        feed_conversion_ratio_estimate: growth.feed_conversion_ratio_estimate,
        days_to_market_estimate: growth.days_to_market_estimate,
      },
      sections: sourceReports,
      data_completeness: reportCompleteness,
      generated_at: new Date().toISOString(),
      generated_by: user.id,
      generation_method: "manual",
      report_version: 1,
    };

    const { data: report, error: createError } = await supabase.from("farm_reports").insert({
      farm_id: farmId,
      category: "general",
      reporting_period_start: periodStartStr,
      reporting_period_end: periodEndStr,
      title: reportData.title,
      data: reportData,
      data_completeness: reportCompleteness,
      generation_method: "manual",
      generated_by: user.id,
    }).select().single();
    if (createError || !report) {
      console.error("Error creating general farm report:", createError);
      return apiError("Could not save report.", 500);
    }
    return NextResponse.json({ data: report, message: "General farm report generated successfully" }, { status: 201 });
  }

  if (data.category === 'batch_performance') {
    // Generate batch performance report via RPC
    const { data: reportData, error: rpcError } = await supabase.rpc("get_batch_performance_report", {
      p_farm_id: farmId,
      p_period_start: periodStartStr,
      p_period_end: periodEndStr,
    });

    if (rpcError || !reportData) {
      console.error("Error generating batch performance report via RPC:", rpcError);
      if (rpcError?.code === "42501") return apiError("Access denied.", 403);
      return apiError("Could not generate report data.", 500);
    }

    const title = data.title || `Batch Performance Report - ${periodStart.toLocaleDateString()} to ${periodEnd.toLocaleDateString()}`;

    const { data: report, error: createError } = await supabase
      .from("farm_reports")
      .insert({
        farm_id: farmId,
        category: "batch_performance",
        reporting_period_start: periodStartStr,
        reporting_period_end: periodEndStr,
        title,
        data: reportData,
        data_completeness: reportData.data_completeness,
        generation_method: "manual",
        generated_by: user.id,
      })
      .select()
      .single();

    if (createError || !report) {
      console.error("Error creating report record:", createError);
      return apiError("Could not save report.", 500);
    }

    return NextResponse.json({ data: report, message: "Batch performance report generated successfully" }, { status: 201 });
  }

  if (data.category === 'daily_operations') {
    // Generate daily operations report via RPC
    const { data: reportData, error: rpcError } = await supabase.rpc("get_daily_operations_report", {
      p_farm_id: farmId,
      p_period_start: periodStartStr,
      p_period_end: periodEndStr,
    });

    if (rpcError || !reportData) {
      console.error("Error generating daily operations report via RPC:", rpcError);
      if (rpcError?.code === "42501") return apiError("Access denied.", 403);
      return apiError("Could not generate report data.", 500);
    }

    const title = data.title || `Daily Operations Report - ${periodStart.toLocaleDateString()} to ${periodEnd.toLocaleDateString()}`;

    const { data: report, error: createError } = await supabase
      .from("farm_reports")
      .insert({
        farm_id: farmId,
        category: "daily_operations",
        reporting_period_start: periodStartStr,
        reporting_period_end: periodEndStr,
        title,
        data: reportData,
        data_completeness: reportData.data_completeness,
        generation_method: "manual",
        generated_by: user.id,
      })
      .select()
      .single();

    if (createError || !report) {
      console.error("Error creating report record:", createError);
      return apiError("Could not save report.", 500);
    }

    return NextResponse.json({ data: report, message: "Daily operations report generated successfully" }, { status: 201 });
  }

  if (data.category === 'feed_inventory') {
    // Generate feed inventory report via RPC
    const { data: reportData, error: rpcError } = await supabase.rpc("get_feed_inventory_report", {
      p_farm_id: farmId,
      p_period_start: periodStartStr,
      p_period_end: periodEndStr,
    });

    if (rpcError || !reportData) {
      console.error("Error generating feed inventory report via RPC:", rpcError);
      if (rpcError?.code === "42501") return apiError("Access denied.", 403);
      return apiError("Could not generate report data.", 500);
    }

    const title = data.title || `Feed Inventory Report - ${periodStart.toLocaleDateString()} to ${periodEnd.toLocaleDateString()}`;

    const { data: report, error: createError } = await supabase
      .from("farm_reports")
      .insert({
        farm_id: farmId,
        category: "feed_inventory",
        reporting_period_start: periodStartStr,
        reporting_period_end: periodEndStr,
        title,
        data: reportData,
        data_completeness: reportData.data_completeness,
        generation_method: "manual",
        generated_by: user.id,
      })
      .select()
      .single();

    if (createError || !report) {
      console.error("Error creating report record:", createError);
      return apiError("Could not save report.", 500);
    }

    return NextResponse.json({ data: report, message: "Feed inventory report generated successfully" }, { status: 201 });
  }

  if (data.category === 'growth_flock_performance') {
    // Generate growth/flock performance report via RPC
    const { data: reportData, error: rpcError } = await supabase.rpc("get_growth_flock_performance_report", {
      p_farm_id: farmId,
      p_period_start: periodStartStr,
      p_period_end: periodEndStr,
    });

    if (rpcError || !reportData) {
      console.error("Error generating growth/flock performance report via RPC:", rpcError);
      if (rpcError?.code === "42501") return apiError("Access denied.", 403);
      return apiError("Could not generate report data.", 500);
    }

    const title = data.title || `Growth/Flock Performance Report - ${periodStart.toLocaleDateString()} to ${periodEnd.toLocaleDateString()}`;

    const { data: report, error: createError } = await supabase
      .from("farm_reports")
      .insert({
        farm_id: farmId,
        category: "growth_flock_performance",
        reporting_period_start: periodStartStr,
        reporting_period_end: periodEndStr,
        title,
        data: reportData,
        data_completeness: reportData.data_completeness,
        generation_method: "manual",
        generated_by: user.id,
      })
      .select()
      .single();

    if (createError || !report) {
      console.error("Error creating report record:", createError);
      return apiError("Could not save report.", 500);
    }

    return NextResponse.json({ data: report, message: "Growth/flock performance report generated successfully" }, { status: 201 });
  }

  if (data.category === 'poultry_health') {
    // Generate poultry health report via RPC
    const { data: reportData, error: rpcError } = await supabase.rpc("get_poultry_health_report", {
      p_farm_id: farmId,
      p_period_start: periodStartStr,
      p_period_end: periodEndStr,
    });

    if (rpcError || !reportData) {
      console.error("Error generating poultry health report via RPC:", rpcError);
      if (rpcError?.code === "42501") return apiError("Access denied.", 403);
      return apiError("Could not generate report data.", 500);
    }

    const title = data.title || `Poultry Health Report - ${periodStart.toLocaleDateString()} to ${periodEnd.toLocaleDateString()}`;

    const { data: report, error: createError } = await supabase
      .from("farm_reports")
      .insert({
        farm_id: farmId,
        category: "poultry_health",
        reporting_period_start: periodStartStr,
        reporting_period_end: periodEndStr,
        title,
        data: reportData,
        data_completeness: reportData.data_completeness,
        generation_method: "manual",
        generated_by: user.id,
      })
      .select()
      .single();

    if (createError || !report) {
      console.error("Error creating report record:", createError);
      return apiError("Could not save report.", 500);
    }

    return NextResponse.json({ data: report, message: "Poultry health report generated successfully" }, { status: 201 });
  }

  if (data.category === 'financial_performance') {
    // Generate financial performance report via RPC
    const { data: reportData, error: rpcError } = await supabase.rpc("get_financial_performance_report", {
      p_farm_id: farmId,
      p_period_start: periodStartStr,
      p_period_end: periodEndStr,
    });

    if (rpcError || !reportData) {
      console.error("Error generating financial performance report via RPC:", rpcError);
      if (rpcError?.code === "42501") return apiError("Access denied.", 403);
      return apiError("Could not generate report data.", 500);
    }

    const title = data.title || `Financial Performance Report - ${periodStart.toLocaleDateString()} to ${periodEnd.toLocaleDateString()}`;

    const { data: report, error: createError } = await supabase
      .from("farm_reports")
      .insert({
        farm_id: farmId,
        category: "financial_performance",
        reporting_period_start: periodStartStr,
        reporting_period_end: periodEndStr,
        title,
        data: reportData,
        data_completeness: reportData.data_completeness,
        generation_method: "manual",
        generated_by: user.id,
      })
      .select()
      .single();

    if (createError || !report) {
      console.error("Error creating report record:", createError);
      return apiError("Could not save report.", 500);
    }

    return NextResponse.json({ data: report, message: "Financial performance report generated successfully" }, { status: 201 });
  }

  if (data.category === 'employee_activity') {
    // Generate employee activity report via RPC
    const { data: reportData, error: rpcError } = await supabase.rpc("get_employee_activity_report", {
      p_farm_id: farmId,
      p_period_start: periodStartStr,
      p_period_end: periodEndStr,
    });

    if (rpcError || !reportData) {
      console.error("Error generating employee activity report via RPC:", rpcError);
      if (rpcError?.code === "42501") return apiError("Access denied.", 403);
      return apiError("Could not generate report data.", 500);
    }

    const title = data.title || `Employee Activity Report - ${periodStart.toLocaleDateString()} to ${periodEnd.toLocaleDateString()}`;

    const { data: report, error: createError } = await supabase
      .from("farm_reports")
      .insert({
        farm_id: farmId,
        category: "employee_activity",
        reporting_period_start: periodStartStr,
        reporting_period_end: periodEndStr,
        title,
        data: reportData,
        data_completeness: reportData.data_completeness,
        generation_method: "manual",
        generated_by: user.id,
      })
      .select()
      .single();

    if (createError || !report) {
      console.error("Error creating report record:", createError);
      return apiError("Could not save report.", 500);
    }

    return NextResponse.json({ data: report, message: "Employee activity report generated successfully" }, { status: 201 });
  }

  return apiError(`Report category '${data.category}' is not yet implemented.`, 501);
}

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
