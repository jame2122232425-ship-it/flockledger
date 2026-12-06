import { NextRequest, NextResponse } from "next/server";
import { isAuthorizedMonitoringCron } from "@/lib/daily-monitoring/cron-auth";
import { getRequestId } from "@/lib/proxy-security";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export async function GET(request: NextRequest) {
  const requestId = getRequestId(request);
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 32) {
    return NextResponse.json(
      { error: "Scheduled monitoring is not configured." },
      { status: 503, headers: { "cache-control": "no-store", "x-request-id": requestId } },
    );
  }
  if (!isAuthorizedMonitoringCron(request, secret)) {
    return NextResponse.json(
      { error: "Unauthorized." },
      { status: 401, headers: { "cache-control": "no-store", "x-request-id": requestId } },
    );
  }

  try {
    const { data, error } = await createSupabaseAdminClient()
      .rpc("run_daily_record_monitoring", { p_batch_limit: 200 });
    if (error) {
      console.error("Daily monitoring job failed:", { requestId, code: error.code });
      return NextResponse.json(
        { error: "Daily monitoring could not be completed." },
        { status: 500, headers: { "cache-control": "no-store", "x-request-id": requestId } },
      );
    }

    return NextResponse.json(
      { data },
      { headers: { "cache-control": "no-store", "x-request-id": requestId } },
    );
  } catch {
    console.error("Daily monitoring job could not reach the database:", { requestId });
    return NextResponse.json(
      { error: "Daily monitoring could not be completed." },
      { status: 500, headers: { "cache-control": "no-store", "x-request-id": requestId } },
    );
  }
}
