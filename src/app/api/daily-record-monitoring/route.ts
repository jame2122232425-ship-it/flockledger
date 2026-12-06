import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { apiError, readJsonBody } from "@/lib/api";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const farmIdSchema = z.string().uuid();
const updateSchema = z.object({
  farmId: z.string().uuid(),
  deadlineLocal: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  gracePeriodMinutes: z.number().int().min(0).max(720),
  escalationLocal: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
});

export async function GET(request: NextRequest) {
  const parsedFarmId = farmIdSchema.safeParse(request.nextUrl.searchParams.get("farmId"));
  const daysValue = request.nextUrl.searchParams.get("days") ?? "7";
  const parsedDays = z.coerce.number().int().min(1).max(31).safeParse(daysValue);
  if (!parsedFarmId.success || !parsedDays.success) {
    return apiError("Provide a valid farm ID and day range (1-31).", 400);
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);

    const { data, error } = await supabase.rpc("get_daily_record_monitoring", {
      p_farm_id: parsedFarmId.data,
      p_days: parsedDays.data,
    });
    if (error) {
      if (error.code === "42501") return apiError("Daily monitoring access is restricted for this farm.", 403);
      if (error.code === "P0002") return apiError("Active farm not found.", 404);
      console.error("Failed to load daily monitoring:", { code: error.code });
      return apiError("Could not load daily monitoring.", 500);
    }
    return NextResponse.json({ data }, { headers: { "cache-control": "private, no-store" } });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
      return apiError(error.message, 503);
    }
    console.error("Unexpected daily monitoring read error:", error);
    return apiError("Could not load daily monitoring.", 500);
  }
}

export async function PATCH(request: NextRequest) {
  const bodyResult = await readJsonBody(request, 4 * 1024);
  if (!bodyResult.ok) return apiError(bodyResult.message, bodyResult.status);
  const parsed = updateSchema.safeParse(bodyResult.value);
  if (!parsed.success) return apiError("Provide valid monitoring deadline and reminder settings.", 400);

  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);

    const { data, error } = await supabase.rpc("update_daily_monitoring_settings", {
      p_farm_id: parsed.data.farmId,
      p_deadline_local: parsed.data.deadlineLocal,
      p_grace_period_minutes: parsed.data.gracePeriodMinutes,
      p_escalation_local: parsed.data.escalationLocal,
    });
    if (error) {
      if (error.code === "42501") return apiError("Only farm owners and managers can change monitoring settings.", 403);
      if (error.code === "P0002") return apiError("Active farm not found.", 404);
      if (error.code === "22023") return apiError("Monitoring settings are invalid.", 400);
      console.error("Failed to update daily monitoring settings:", { code: error.code });
      return apiError("Could not update monitoring settings.", 500);
    }
    return NextResponse.json({ data }, { headers: { "cache-control": "private, no-store" } });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
      return apiError(error.message, 503);
    }
    console.error("Unexpected daily monitoring settings error:", error);
    return apiError("Could not update monitoring settings.", 500);
  }
}
