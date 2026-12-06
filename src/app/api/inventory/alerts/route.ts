import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const farmId = request.nextUrl.searchParams.get("farmId");
  if (!farmId || !z.string().uuid().safeParse(farmId).success) {
    return apiError("Provide a valid farmId.", 400);
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);

    const { data: permissions, error: permError } = await supabase.rpc(
      "get_my_farm_permissions",
      { p_farm_id: farmId },
    );
    if (permError || !(permissions ?? []).includes("inventory.view")) {
      return apiError("Access denied.", 403);
    }

    const { data, error } = await supabase
      .from("inventory_alerts")
      .select("id, item_id, alert_type, message, is_acknowledged, created_at")
      .eq("farm_id", farmId)
      .eq("is_acknowledged", false)
      .order("created_at", { ascending: false });

    if (error) {
      console.error("Failed to load alerts:", error);
      return apiError("Could not load alerts.", 500);
    }

    return NextResponse.json({ data: data ?? [] });
  } catch (error) {
    console.error("Unexpected error loading alerts:", error);
    return apiError("Could not load alerts.", 500);
  }
}

export async function PUT(request: NextRequest) {
  const body = await request.json();
  const alertId = body.alertId;
  const farmId = body.farmId;

  if (!alertId || !farmId) return apiError("Missing alertId or farmId.", 400);

  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);

    const { data: permissions, error: permError } = await supabase.rpc(
      "get_my_farm_permissions",
      { p_farm_id: farmId },
    );
    if (permError || !(permissions ?? []).includes("inventory.manage")) {
      return apiError("Access denied.", 403);
    }

    const { error } = await supabase
      .from("inventory_alerts")
      .update({ is_acknowledged: true })
      .eq("id", alertId)
      .eq("farm_id", farmId);

    if (error) {
      console.error("Failed to acknowledge alert:", error);
      return apiError("Could not update alert.", 500);
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Unexpected error updating alert:", error);
    return apiError("Could not update alert.", 500);
  }
}
