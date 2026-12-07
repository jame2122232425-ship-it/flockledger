import { NextRequest, NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isAuthorizedFarmReportCron } from "@/lib/generate-farm-reports/cron-auth";

type Schedule = {
  id: string;
  farm_id: string;
  category: string;
  schedule_name: string;
  frequency: "daily" | "weekly" | "monthly" | "quarterly" | "yearly";
  recipients: string[];
  reporting_period_offset: number;
};

const categories = new Set([
  "executive", "batch_performance", "daily_operations", "growth_flock_performance",
  "feed_inventory", "poultry_health", "financial_performance", "employee_activity", "general",
]);

function nextRunAt(frequency: Schedule["frequency"], now: Date) {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  switch (frequency) {
    case "daily": next.setUTCDate(next.getUTCDate() + 1); break;
    case "weekly": next.setUTCDate(next.getUTCDate() + 7); break;
    case "monthly": next.setUTCDate(1); next.setUTCMonth(next.getUTCMonth() + 1); break;
    case "quarterly": next.setUTCDate(1); next.setUTCMonth(Math.floor(next.getUTCMonth() / 3) * 3 + 3); break;
    case "yearly": next.setUTCMonth(0, 1); next.setUTCFullYear(next.getUTCFullYear() + 1); break;
  }
  return next.toISOString();
}

export async function GET(request: NextRequest) {
  const requestId = Math.random().toString(36).substring(2, 15);
  const secret = process.env.CRON_SECRET;

  if (!secret || secret.length < 32) {
    console.error("Farm reports cron not configured:", { requestId });
    return NextResponse.json({ error: "Farm reports automated generation is not configured." }, { status: 503, headers: { "cache-control": "no-store", "x-request-id": requestId } });
  }
  if (!isAuthorizedFarmReportCron(request, secret)) {
    console.warn("Unauthorized cron access attempt:", { requestId });
    return NextResponse.json({ error: "Unauthorized." }, { status: 401, headers: { "cache-control": "no-store", "x-request-id": requestId } });
  }

  try {
    const admin = createSupabaseAdminClient();
    const claimedAt = new Date();
    const { data, error } = await admin.rpc("claim_due_farm_report_schedules", {
      p_now: claimedAt.toISOString(),
      p_limit: 50,
    });
    if (error) {
      console.error("Failed to claim due report schedules:", { requestId, code: error.code, message: error.message });
      return NextResponse.json({ error: "Unable to claim report schedules." }, { status: 500, headers: { "cache-control": "no-store", "x-request-id": requestId } });
    }

    const schedules = (data ?? []) as Schedule[];
    if (!schedules.length) {
      return NextResponse.json({ data: { generated_count: 0, schedules_checked: 0 } }, { headers: { "cache-control": "no-store", "x-request-id": requestId } });
    }

    const results = [];
    for (const schedule of schedules) results.push(await processSchedule(admin, schedule));
    const generated = results.filter((result) => result.status === "success").length;
    return NextResponse.json(
      { data: results, schedules_checked: schedules.length, generated_count: generated, failed_count: schedules.length - generated },
      { headers: { "cache-control": "no-store", "x-request-id": requestId } }
    );
  } catch (error) {
    console.error("Unexpected error during farm report generation:", { requestId, error });
    return NextResponse.json({ error: "Report generation could not be completed." }, { status: 500, headers: { "cache-control": "no-store", "x-request-id": requestId } });
  }
}

async function processSchedule(admin: ReturnType<typeof createSupabaseAdminClient>, schedule: Schedule) {
  const now = new Date();
  const periodEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const periodStart = new Date(periodEnd);
  periodStart.setUTCDate(periodStart.getUTCDate() - schedule.reporting_period_offset);
  const start = periodStart.toISOString().slice(0, 10);
  const end = periodEnd.toISOString().slice(0, 10);

  try {
    if (!categories.has(schedule.category)) throw new Error("Unsupported report category.");
    const { data: reportData, error: rpcError } = await admin.rpc("generate_scheduled_farm_report", {
      p_farm_id: schedule.farm_id,
      p_category: schedule.category,
      p_period_start: start,
      p_period_end: end,
    });
    if (rpcError) throw new Error(`Report RPC failed (${rpcError.code ?? "unknown"}).`);
    if (!reportData || typeof reportData !== "object") throw new Error("Report RPC returned no report data.");

    const title = `${schedule.schedule_name} - ${start}`.slice(0, 256);
    const { data: report, error: insertError } = await admin.from("farm_reports").upsert({
      farm_id: schedule.farm_id,
      source_schedule_id: schedule.id,
      category: schedule.category,
      reporting_period_start: start,
      reporting_period_end: end,
      title,
      data: reportData,
      data_completeness: (reportData as Record<string, unknown>).data_completeness ?? null,
      generation_method: "scheduled",
      generated_by: null,
    }, { onConflict: "source_schedule_id,reporting_period_start,reporting_period_end" })
      .select("id, title, generated_at").single();
    if (insertError || !report) throw new Error(`Report record insert failed (${insertError?.code ?? "unknown"}).`);

    await notifyRecipients(admin, schedule, report.id, title);

    const { error: finishError } = await admin.from("farm_report_schedules").update({
      last_run_status: "success",
      last_run_error: null,
      next_run_at: nextRunAt(schedule.frequency, now),
      updated_at: now.toISOString(),
    }).eq("id", schedule.id);
    if (finishError) throw new Error(`Schedule completion update failed (${finishError.code ?? "unknown"}).`);

    return { schedule_id: schedule.id, report_id: report.id, category: schedule.category, farm_id: schedule.farm_id, status: "success" as const };
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "Unexpected schedule processing error.";
    console.error("Scheduled report failed:", { scheduleId: schedule.id, farmId: schedule.farm_id, message });
    const retryAt = new Date(Date.now() + 5 * 60 * 1000);
    const { error: updateError } = await admin.from("farm_report_schedules").update({
      last_run_status: "failed",
      last_run_error: message.slice(0, 1000),
      next_run_at: retryAt.toISOString(),
      updated_at: new Date().toISOString(),
    }).eq("id", schedule.id);
    if (updateError) console.error("Could not persist failed schedule status:", { scheduleId: schedule.id, code: updateError.code });
    return { schedule_id: schedule.id, farm_id: schedule.farm_id, category: schedule.category, status: "failed" as const, error: message };
  }
}

async function notifyRecipients(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  schedule: Schedule,
  reportId: string,
  title: string
) {
  // The current notification center is in-app and requires a farm user ID.
  // Email recipients remain stored for a future email channel and are not misrepresented as delivered.
  const recipientIds = [...new Set(schedule.recipients.filter((value) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)))];
  if (!recipientIds.length) return;

  const { data: memberships, error: membershipError } = await admin.from("farm_memberships")
    .select("user_id").eq("farm_id", schedule.farm_id).in("user_id", recipientIds);
  if (membershipError) throw new Error(`Could not verify report recipients (${membershipError.code}).`);
  const members = (memberships ?? []).map((membership) => membership.user_id);
  if (!members.length) return;

  const type = schedule.category === "financial_performance" ? "finance"
    : schedule.category === "feed_inventory" ? "inventory"
      : schedule.category === "poultry_health" ? "health" : "daily";
  const { error } = await admin.from("farm_notifications").upsert(members.map((recipientId) => ({
    farm_id: schedule.farm_id,
    recipient_id: recipientId,
    actor_id: null,
    event_key: `report:${reportId}`,
    notification_type: type,
    title: "Scheduled report is ready",
    message: title.slice(0, 300),
    href: "/app?tab=reports",
  })), { onConflict: "farm_id,recipient_id,event_key", ignoreDuplicates: true });
  if (error) throw new Error(`Could not create report notifications (${error.code}).`);
}
