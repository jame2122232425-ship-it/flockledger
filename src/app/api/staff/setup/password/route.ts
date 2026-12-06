import { readJsonBody } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createHash } from "node:crypto";
import { consumeAuthAttempt } from "@/lib/auth-rate-limit";

const passwordSchema = z.object({
  password: z.string().min(8).max(128),
  tokenHash: z.string().min(20).optional(),
});

export async function POST(request: NextRequest) {
  const bodyResult = await readJsonBody(request, 16 * 1024);
  if (!bodyResult.ok) return apiError(bodyResult.message, bodyResult.status);
  const body: unknown = bodyResult.value;
  const parsed = passwordSchema.safeParse(body);
  if (!parsed.success) return apiError("Use a new password with at least 8 characters.", 400);

  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);
    const { allowed, error: limitError } = await consumeAuthAttempt({
      request,
      scope: "staff-password",
      identity: user.id,
      identityLimit: 10,
      identityWindowSeconds: 900,
      ipLimit: 30,
      ipWindowSeconds: 900,
    });
    if (limitError) return apiError("Password setup is temporarily unavailable.", 503);
    if (!allowed) return apiError("Too many password setup attempts. Try again later.", 429);

    if (user.app_metadata?.force_password_change !== true) {
      return apiError("This account does not require a password setup.", 400);
    }

    const { error: passwordError } = await supabase.auth.updateUser({
      password: parsed.data.password,
    });
    if (passwordError) {
      return apiError("Could not change password.", 400);
    }

    const admin = createSupabaseAdminClient();
    const { error: metadataError } = await admin.auth.admin.updateUserById(user.id, {
      app_metadata: {
        force_password_change: false,
      },
    });
    if (metadataError) {
      console.error("Failed to clear password setup flag:", metadataError.status);
      return apiError("Password changed, but account setup could not be finalized.", 500);
    }

    if (parsed.data.tokenHash) {
      const setupTokenHash = createHash("sha256").update(parsed.data.tokenHash).digest("hex");
      const { error: consumeError } = await supabase.rpc("consume_staff_setup_token", {
        p_setup_token_hash: setupTokenHash,
      });
      if (consumeError) {
        return apiError("The setup link is invalid or expired.", 400);
      }
    }

    const { error: acceptError } = await supabase.rpc("accept_farm_invitations");
    if (acceptError) {
      console.error("Failed to finalize staff invitation:", acceptError.code);
      return apiError("Password changed, but the staff invitation could not be finalized.", 500);
    }

    return NextResponse.json({ data: { passwordChanged: true } });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
      return apiError(error.message, 503);
    }
    console.error("Unexpected staff password setup error:", error);
    return apiError("Could not change password.", 500);
  }
}
