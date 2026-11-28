import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isDashboardRole } from "@/lib/dashboards/types";

const querySchema = z.object({
  farmId: z.string().uuid(),
});

type RouteContext = {
  params: Promise<{ role: string }>;
};

export async function GET(request: NextRequest, context: RouteContext) {
  const requestId = request.headers.get("x-request-id");
  const { role } = await context.params;

  if (!isDashboardRole(role)) {
    return apiError("Unknown dashboard role.", 400);
  }

  const isPlatform = role === "platform_admin";
  let farmId: string | null = null;

  if (!isPlatform) {
    const parsed = querySchema.safeParse({ farmId: request.nextUrl.searchParams.get("farmId") });
    if (!parsed.success) return apiError("Provide a valid farmId.", 400);
    farmId = parsed.data.farmId;
  }

  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);

    const { data, error } = isPlatform
      ? await supabase.rpc("get_platform_dashboard")
      : await supabase.rpc("get_role_dashboard", {
        p_role: role,
        p_farm_id: farmId,
      });

    if (error) {
      if (error.code === "42501") {
        return apiError(
          isPlatform
            ? "Platform administrator permission required."
            : "Dashboard access is restricted for your role.",
          403,
        );
      }
      console.error("Failed to load role dashboard:", error.code);
      return apiError("Could not load dashboard.", 500);
    }

    return NextResponse.json(data, {
      headers: {
        "Cache-Control": "private, no-store",
        ...(requestId ? { "x-request-id": requestId } : {}),
      },
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
      return apiError(error.message, 503);
    }
    console.error("Unexpected role dashboard error:", error);
    return apiError("Could not load dashboard.", 500);
  }
}
