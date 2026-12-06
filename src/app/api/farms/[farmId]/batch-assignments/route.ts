import { readJsonBody } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { apiError, isUuid } from "@/lib/api";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type RouteContext = { params: Promise<{ farmId: string }> };

const assignmentSchema = z.object({
  userId: z.string().uuid(),
  batchIds: z.array(z.string().uuid()).max(100),
});

export async function GET(_request: Request, context: RouteContext) {
  const { farmId } = await context.params;
  if (!isUuid(farmId)) return apiError("Invalid farm ID.", 400);

  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);

    const [{ data: assignments, error: assignmentError }, { data: batches, error: batchError }] =
      await Promise.all([
        supabase.rpc("get_farm_batch_assignments", { p_farm_id: farmId }),
        supabase.from("batches")
          .select("id, batch_code")
          .eq("farm_id", farmId)
          .eq("status", "running")
          .order("date_placed", { ascending: false }),
      ]);

    if (assignmentError) {
      if (assignmentError.code === "42501") return apiError("Only farm owners can manage batch assignments.", 403);
      console.error("Failed to load batch assignments:", assignmentError.code);
      return apiError("Could not load batch assignments.", 500);
    }
    if (batchError) {
      console.error("Failed to load assignable batches:", batchError.code);
      return apiError("Could not load batch assignments.", 500);
    }

    return NextResponse.json({ data: { assignments: assignments ?? [], batches: batches ?? [] } });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
      return apiError(error.message, 503);
    }
    console.error("Unexpected batch assignment list error:", error);
    return apiError("Could not load batch assignments.", 500);
  }
}

export async function PUT(request: NextRequest, context: RouteContext) {
  const { farmId } = await context.params;
  if (!isUuid(farmId)) return apiError("Invalid farm ID.", 400);

  const bodyResult = await readJsonBody(request, 64 * 1024);
  if (!bodyResult.ok) return apiError(bodyResult.message, bodyResult.status);
  const body: unknown = bodyResult.value;
  const parsed = assignmentSchema.safeParse(body);
  if (!parsed.success) return apiError("Provide a valid member ID and batch ID list.", 400);

  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);

    const { data, error } = await supabase.rpc("replace_farm_batch_assignments", {
      p_farm_id: farmId,
      p_user_id: parsed.data.userId,
      p_batch_ids: parsed.data.batchIds,
    });
    if (error) {
      if (error.code === "42501") return apiError("Only active farm owners can manage batch assignments.", 403);
      if (error.code === "22023") return apiError("Assignments require an attendant and active batches from this farm.", 400);
      console.error("Failed to update batch assignments:", error.code);
      return apiError("Could not update batch assignments.", 500);
    }

    return NextResponse.json({ data });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
      return apiError(error.message, 503);
    }
    console.error("Unexpected batch assignment update error:", error);
    return apiError("Could not update batch assignments.", 500);
  }
}
