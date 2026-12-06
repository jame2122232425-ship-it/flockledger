import { NextRequest, NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isAuthorizedFarmReportCron } from "@/lib/generate-farm-reports/cron-auth";

export async function GET(request: NextRequest) {
  const requestId = Math.random().toString(36).substring(2, 15);
  const secret = process.env.CRON_SECRET;

  if (!secret || secret.length < 32) {
    console.error("Farm reports cron not configured:", { requestId });
    return NextResponse.json(
      { error: "Farm reports automated generation is not configured." },
      { status: 503, headers: { "cache-control": "no-store", "x-request-id": requestId } }
    );
  }

  if (!isAuthorizedFarmReportCron(request, secret)) {
    console.warn("Unauthorized cron access attempt:", { requestId });
    return NextResponse.json(
      { error: "Unauthorized." },
      { status: 401, headers: { "cache-control": "no-store", "x-request-id": requestId } }
    );
  }

  try {
    const adminClient = createSupabaseAdminClient();

    // Find active schedules with next_run_at <= now
    const now = new Date().toISOString();

    const { data: schedules, error: fetchError } = await adminClient
      .from("farm_report_schedules")
      .select("*")
      .eq("active", true)
      .lte("next_run_at", now)
      .order("created_at", { ascending: true });

    if (fetchError) {
      console.error("Failed to fetch report schedules:", { requestId, error: fetchError.message });
      return NextResponse.json(
        { error: "Unable to load report schedules for generation." },
        { status: 500, headers: { "cache-control": "no-store", "x-request-id": requestId } }
      );
    }

    if (!schedules || schedules.length === 0) {
      console.info("No scheduled reports to generate:", { requestId });
      return NextResponse.json(
        { data: { generated_count: 0, schedules_checked: 0 } },
        { headers: { "cache-control": "no-store", "x-request-id": requestId } }
      );
    }

    console.info("Found schedules to generate:", { requestId, count: schedules.length });

    const results = await generateReportsForSchedules(adminClient, schedules);

    return NextResponse.json(
      { data: results, schedules_checked: schedules.length, generated_count: results.length },
      { headers: { "cache-control": "no-store", "x-request-id": requestId } }
    );
  } catch (error) {
    console.error("Unexpected error during farm report generation:", error);
    return NextResponse.json(
      { error: "Report generation could not be completed." },
      { status: 500, headers: { "cache-control": "no-store", "x-request-id": requestId } }
    );
  }
}

async function generateReportsForSchedules(
  supabase: ReturnType<typeof createSupabaseAdminClient>,
  schedules: Array<{
    id: string;
    farm_id: string;
    category: string;
    schedule_name: string;
    recipients: string[];
    reporting_period_offset: number;
  }>
) {
  const results = [];

  for (const schedule of schedules) {
    try {
      // Calculate period based on offset
      const now = new Date();
      const periodStart = new Date(now);
      periodStart.setDate(periodStart.getDate() - schedule.reporting_period_offset);
      const periodEnd = new Date(now);
      periodEnd.setHours(23, 59, 59, 999);

      const periodStartStr = periodStart.toISOString().split('T')[0];
      const periodEndStr = periodEnd.toISOString().split('T')[0];

      let reportData = null;
      let rpcError = null;

      // Generate report based on category using RPC calls
      switch (schedule.category) {
        case 'executive':
          const executiveResult = await supabase.rpc("get_farm_executive_report", {
            p_farm_id: schedule.farm_id,
            p_period_start: periodStartStr,
            p_period_end: periodEndStr,
          });
          rpcError = executiveResult.error;
          reportData = executiveResult.data;
          break;

        case 'batch_performance':
          const batchResult = await supabase.rpc("get_batch_performance_report", {
            p_farm_id: schedule.farm_id,
            p_period_start: periodStartStr,
            p_period_end: periodEndStr,
          });
          rpcError = batchResult.error;
          reportData = batchResult.data;
          break;

        case 'daily_operations':
          const dailyResult = await supabase.rpc("get_daily_operations_report", {
            p_farm_id: schedule.farm_id,
            p_period_start: periodStartStr,
            p_period_end: periodEndStr,
          });
          rpcError = dailyResult.error;
          reportData = dailyResult.data;
          break;

        case 'feed_inventory':
          const feedResult = await supabase.rpc("get_feed_inventory_report", {
            p_farm_id: schedule.farm_id,
            p_period_start: periodStartStr,
            p_period_end: periodEndStr,
          });
          rpcError = feedResult.error;
          reportData = feedResult.data;
          break;

        case 'growth_flock_performance':
          const growthResult = await supabase.rpc("get_growth_flock_performance_report", {
            p_farm_id: schedule.farm_id,
            p_period_start: periodStartStr,
            p_period_end: periodEndStr,
          });
          rpcError = growthResult.error;
          reportData = growthResult.data;
          break;

        case 'poultry_health':
          const healthResult = await supabase.rpc("get_poultry_health_report", {
            p_farm_id: schedule.farm_id,
            p_period_start: periodStartStr,
            p_period_end: periodEndStr,
          });
          rpcError = healthResult.error;
          reportData = healthResult.data;
          break;

        case 'financial_performance':
          const financialResult = await supabase.rpc("get_financial_performance_report", {
            p_farm_id: schedule.farm_id,
            p_period_start: periodStartStr,
            p_period_end: periodEndStr,
          });
          rpcError = financialResult.error;
          reportData = financialResult.data;
          break;

        case 'employee_activity':
          const employeeResult = await supabase.rpc("get_employee_activity_report", {
            p_farm_id: schedule.farm_id,
            p_period_start: periodStartStr,
            p_period_end: periodEndStr,
          });
          rpcError = employeeResult.error;
          reportData = employeeResult.data;
          break;

        default:
          console.warn(`Report category not yet implemented: ${schedule.category}`);
          continue;
      }

      if (rpcError || !reportData) {
        console.error(`Failed to generate report for schedule ${schedule.id}:`, {
          error: rpcError?.message,
          error_code: rpcError?.code,
        });
        continue;
      }

      // Create farm report record
      const periodLabel = periodStart.toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      });

      const { data: report, error: insertError } = await supabase
        .from("farm_reports")
        .insert({
          farm_id: schedule.farm_id,
          category: schedule.category,
          reporting_period_start: periodStartStr,
          reporting_period_end: periodEndStr,
          title: `${schedule.schedule_name} - ${periodLabel}`,
          data: reportData,
          data_completeness: reportData.data_completeness,
          generation_method: "scheduled",
          generated_by: "system", // Using system user ID
        })
        .select()
        .single();

      if (insertError || !report) {
        console.error(`Failed to create report record for schedule ${schedule.id}:`, {
          error: insertError?.message,
        });
        continue;
      }

      // Generate notification URL for recipients
      results.push({
        schedule_id: schedule.id,
        report_id: report.id,
        category: schedule.category,
        farm_id: schedule.farm_id,
        title: report.title,
        generated_at: report.created_at,
      });

      console.info(`Successfully generated report for schedule ${schedule.id}:`, {
        report_id: report.id,
        category: schedule.category,
        farm_id: schedule.farm_id,
      });

      // TODO: Deliver notifications via farm_notifications
      // For now, we'll skip this step until the notification system is more complete
    } catch (error) {
      console.error(`Unexpected error processing schedule ${schedule.id}:`, error);
    }
  }

  return results;
}
