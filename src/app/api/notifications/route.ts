import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { apiError, readJsonBody } from "@/lib/api";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const farmIdSchema = z.string().uuid();
const updateSchema = z.object({
  farmId: z.string().uuid(),
  id: z.string().uuid().optional(),
  markAllRead: z.boolean().optional(),
}).refine((value) => Boolean(value.id) !== Boolean(value.markAllRead), {
  message: "Provide a notification ID or markAllRead.",
});

export async function GET(request: NextRequest) {
  const farmId = farmIdSchema.safeParse(request.nextUrl.searchParams.get("farmId"));
  if (!farmId.success) return apiError("Provide a valid farm ID.", 400);

  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);

    const [notificationsResult, unreadResult] = await Promise.all([
      supabase.from("farm_notifications")
        .select("id, notification_type, title, message, href, details, created_at, read_at")
        .eq("farm_id", farmId.data)
        .eq("recipient_id", user.id)
        .order("created_at", { ascending: false })
        .limit(50),
      supabase.from("farm_notifications")
        .select("id", { count: "exact", head: true })
        .eq("farm_id", farmId.data)
        .eq("recipient_id", user.id)
        .is("read_at", null),
    ]);

    if (notificationsResult.error || unreadResult.error) {
      const queryError = notificationsResult.error ?? unreadResult.error;
      console.error("Failed to load notifications:", queryError?.code);
      if (["PGRST204", "PGRST205", "42P01"].includes(queryError?.code ?? "")) {
        return apiError("Notifications are not available on this database yet. Apply the latest notifications migration, then retry.", 503);
      }
      return apiError("Could not load notifications.", 500);
    }
    return NextResponse.json({ data: notificationsResult.data ?? [], unreadCount: unreadResult.count ?? 0 });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
      return apiError(error.message, 503);
    }
    console.error("Unexpected notification load error:", error);
    return apiError("Could not load notifications.", 500);
  }
}

export async function PATCH(request: NextRequest) {
  const bodyResult = await readJsonBody(request, 64 * 1024);
  if (!bodyResult.ok) return apiError(bodyResult.message, bodyResult.status);
  const body: unknown = bodyResult.value;

  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) return apiError("Provide a valid notification ID or markAllRead.", 400);

  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);

    let query = supabase.from("farm_notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("farm_id", parsed.data.farmId)
      .eq("recipient_id", user.id)
      .is("read_at", null);
    if (parsed.data.id) query = query.eq("id", parsed.data.id);

    const { error } = await query;
    if (error) {
      console.error("Failed to update notification read status:", error.code);
      return apiError("Could not update notification status.", 500);
    }
    return NextResponse.json({ data: { updated: true } });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
      return apiError(error.message, 503);
    }
    console.error("Unexpected notification update error:", error);
    return apiError("Could not update notification status.", 500);
  }
}
