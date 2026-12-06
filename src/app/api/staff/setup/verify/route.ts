import { readJsonBody } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createHash } from "node:crypto";
import { consumeAuthAttempt } from "@/lib/auth-rate-limit";

const verifySchema = z.object({
  tokenHash: z.string().min(20),
  password: z.string().min(8).max(128),
});

export async function POST(request: NextRequest) {
  const bodyResult = await readJsonBody(request, 16 * 1024);
  if (!bodyResult.ok) return apiError(bodyResult.message, bodyResult.status);
  const body: unknown = bodyResult.value;
  const parsed = verifySchema.safeParse(body);
  if (!parsed.success) return apiError("Invalid or missing setup link.", 400);

  try {
    const admin = createSupabaseAdminClient();
    const setupTokenHash = createHash("sha256").update(parsed.data.tokenHash).digest("hex");
    const supabase = await createSupabaseServerClient();
    const { allowed, error: limitError } = await consumeAuthAttempt({
      request,
      scope: "staff-setup",
      identity: setupTokenHash,
      identityLimit: 10,
      identityWindowSeconds: 900,
      ipLimit: 30,
      ipWindowSeconds: 900,
    });
    if (limitError) return apiError("Staff setup is temporarily unavailable.", 503);
    if (!allowed) return apiError("Too many setup attempts. Try again later.", 429);

    const { data: invitation, error: invitationError } = await admin
      .from("farm_invitations")
      .select("id, email, status, setup_expires_at")
      .eq("setup_token_hash", setupTokenHash)
      .maybeSingle();
    if (invitationError || !invitation) return apiError("This setup link is invalid.", 400);
    if (invitation.status !== "pending") return apiError("This setup invitation has already been used.", 400);
    if (new Date(invitation.setup_expires_at).getTime() < Date.now()) {
      return apiError("This setup link has expired.", 400);
    }

    const { data: signInData, error: signInError } = await supabase.auth.signInWithPassword({
      email: invitation.email,
      password: parsed.data.password,
    });
    if (signInError || signInData.user?.app_metadata?.force_password_change !== true) {
      return apiError("The temporary password is incorrect.", 401);
    }

    return NextResponse.json({
      data: {
        email: invitation.email,
        requiresPasswordChange: true,
      },
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
      return apiError(error.message, 503);
    }
    console.error("Unexpected staff setup verification error:", error);
    return apiError("Could not verify setup link.", 500);
  }
}
