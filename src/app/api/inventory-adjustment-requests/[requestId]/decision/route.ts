import { readJsonBody } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { apiError, isUuid } from "@/lib/api";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type RouteContext = { params: Promise<{ requestId: string }> };

const decisionSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  note: z.string().trim().max(2000).optional(),
});

export async function PUT(request: NextRequest, context: RouteContext) {
  const { requestId } = await context.params;
  if (!isUuid(requestId)) return apiError("Invalid request ID.", 400);

  const bodyResult = await readJsonBody(request, 64 * 1024);
  if (!bodyResult.ok) return apiError(bodyResult.message, bodyResult.status);
  const body: unknown = bodyResult.value;
  const parsed = decisionSchema.safeParse(body);
  if (!parsed.success) return apiError("Provide a valid decision and optional note.", 400);

  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);
    const { data, error } = await supabase.rpc("decide_inventory_adjustment_request", {
      p_request_id: requestId,
      p_decision: parsed.data.decision,
      p_decision_note: parsed.data.note ?? null,
    });
    if (error) {
      if (error.code === "42501") return apiError("Inventory adjustment approval permission required.", 403);
      if (error.code === "P0002") return apiError("Inventory adjustment request not found.", 404);
      if (error.code === "55000") return apiError("This adjustment request has already been decided.", 409);
      if (error.code === "22023") return apiError(error.message, 400);
      if (error.code === "P0001") return apiError("The approved adjustment would make stock negative.", 409);
      console.error("Failed to decide inventory adjustment request:", error.code);
      return apiError("Could not decide inventory adjustment request.", 500);
    }

    return NextResponse.json({ data });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
      return apiError(error.message, 503);
    }
    console.error("Unexpected inventory adjustment decision error:", error);
    return apiError("Could not decide inventory adjustment request.", 500);
  }
}
