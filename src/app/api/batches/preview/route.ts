import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const querySchema = z.object({
  farmId: z.string().uuid(),
  batchType: z.enum(["Broiler", "Kienyeji"]),
  datePlaced: z.iso.date(),
  houseIdentifier: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,8}$/).optional(),
});

export async function GET(request: NextRequest) {
  const parsed = querySchema.safeParse({
    farmId: request.nextUrl.searchParams.get("farmId"),
    batchType: request.nextUrl.searchParams.get("batchType"),
    datePlaced: request.nextUrl.searchParams.get("datePlaced"),
    houseIdentifier: request.nextUrl.searchParams.get("houseIdentifier") ?? undefined,
  });
  if (!parsed.success) return apiError("Provide valid batch type, placement date and house identifier values.", 400);

  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);
    const { data, error } = await supabase.rpc("preview_farm_batch_id", {
      p_farm_id: parsed.data.farmId,
      p_batch_type: parsed.data.batchType,
      p_date_placed: parsed.data.datePlaced,
      p_house_identifier: parsed.data.houseIdentifier ?? null,
    });
    if (error) {
      if (error.code === "42501") return apiError("Batch creation permission required.", 403);
      if (error.code === "22023") return apiError(error.message, 400);
      console.error("Could not preview batch ID:", error.code);
      return apiError("Could not preview batch ID.", 500);
    }
    return NextResponse.json({ data });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) return apiError(error.message, 503);
    console.error("Unexpected batch ID preview error:", error);
    return apiError("Could not preview batch ID.", 500);
  }
}
