import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const querySchema = z.object({
  farmId: z.string().uuid(),
  batchId: z.string().uuid(),
});

export async function GET(request: NextRequest) {
  const parsed = querySchema.safeParse({
    farmId: request.nextUrl.searchParams.get("farmId"),
    batchId: request.nextUrl.searchParams.get("batchId"),
  });
  if (!parsed.success) return apiError("Provide valid farmId and batchId.", 400);

  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);

    // Check inventory.view permission
    const { data: permissions, error: permError } = await supabase.rpc(
      "get_my_farm_permissions",
      { p_farm_id: parsed.data.farmId },
    );
    if (permError || !(permissions ?? []).includes("inventory.view")) {
      return apiError("Feed forecast access is restricted.", 403);
    }

    const { data, error } = await supabase.rpc("get_feed_forecast", {
      p_farm_id: parsed.data.farmId,
      p_batch_id: parsed.data.batchId,
    });
    if (error) {
      console.error("Feed forecast error:", error.code);
      return apiError("Could not compute feed forecast.", 500);
    }

    return NextResponse.json({ data: data ?? [] });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
      return apiError(error.message, 503);
    }
    console.error("Unexpected feed forecast error:", error);
    return apiError("Could not compute feed forecast.", 500);
  }
}