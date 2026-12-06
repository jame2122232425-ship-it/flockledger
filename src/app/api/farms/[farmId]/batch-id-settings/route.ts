import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { apiError, readJsonBody } from "@/lib/api";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type RouteContext = { params: Promise<{ farmId: string }> };

const farmIdSchema = z.string().uuid();
const settingsSchema = z.object({
  prefix: z.string().trim().toUpperCase().regex(/^[A-Z]{2,8}$/),
  includeHouseIdentifier: z.boolean(),
});

export async function GET(_request: Request, context: RouteContext) {
  const { farmId } = await context.params;
  const parsedFarmId = farmIdSchema.safeParse(farmId);
  if (!parsedFarmId.success) return apiError("Provide a valid farm ID.", 400);

  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);
    const { data, error } = await supabase.rpc("get_farm_batch_id_settings", {
      p_farm_id: parsedFarmId.data,
    });
    if (error) {
      if (error.code === "42501") return apiError("Farm membership required.", 403);
      console.error("Could not load batch ID settings:", error.code);
      return apiError("Could not load batch ID settings.", 500);
    }
    return NextResponse.json({ data });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) return apiError(error.message, 503);
    console.error("Unexpected batch ID settings read error:", error);
    return apiError("Could not load batch ID settings.", 500);
  }
}

export async function PUT(request: NextRequest, context: RouteContext) {
  const { farmId } = await context.params;
  const parsedFarmId = farmIdSchema.safeParse(farmId);
  if (!parsedFarmId.success) return apiError("Provide a valid farm ID.", 400);
  const bodyResult = await readJsonBody(request, 64 * 1024);
  if (!bodyResult.ok) return apiError(bodyResult.message, bodyResult.status);
  const body: unknown = bodyResult.value;
  const parsedBody = settingsSchema.safeParse(body);
  if (!parsedBody.success) {
    return NextResponse.json({ error: "Provide a 2–8 letter prefix and a valid house identifier setting." }, { status: 400 });
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);
    const { data, error } = await supabase.rpc("update_farm_batch_id_settings", {
      p_farm_id: parsedFarmId.data,
      p_prefix: parsedBody.data.prefix,
      p_include_house_identifier: parsedBody.data.includeHouseIdentifier,
    });
    if (error) {
      if (error.code === "42501") return apiError("Only a farm owner can update batch ID settings.", 403);
      if (error.code === "22023") return apiError(error.message, 400);
      console.error("Could not update batch ID settings:", error.code);
      return apiError("Could not update batch ID settings.", 500);
    }
    return NextResponse.json({ data });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) return apiError(error.message, 503);
    console.error("Unexpected batch ID settings update error:", error);
    return apiError("Could not update batch ID settings.", 500);
  }
}
