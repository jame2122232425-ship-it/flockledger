import { readJsonBody } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { consumeAuthAttempt } from "@/lib/auth-rate-limit";

const signInSchema = z.object({
  email: z.email(),
  password: z.string().min(1).max(128),
});

export async function POST(request: NextRequest) {
  const bodyResult = await readJsonBody(request, 16 * 1024);
  if (!bodyResult.ok) return apiError(bodyResult.message, bodyResult.status);
  const body: unknown = bodyResult.value;

  const parsed = signInSchema.safeParse(body);
  if (!parsed.success) return apiError("Provide a valid email and password.", 400);

  try {
    const supabase = await createSupabaseServerClient();
    const { allowed, error: limitError } = await consumeAuthAttempt({
      request,
      scope: "sign-in",
      identity: parsed.data.email,
      identityLimit: 10,
      identityWindowSeconds: 900,
      ipLimit: 100,
      ipWindowSeconds: 900,
    });
    if (limitError) return apiError("Authentication is temporarily unavailable.", 503);
    if (!allowed) return apiError("Too many sign-in attempts. Try again later.", 429);

    const { data, error } = await supabase.auth.signInWithPassword(parsed.data);
    if (error || !data.user) {
      return apiError("Invalid email or password.", 401);
    }

    return NextResponse.json({
      data: {
        userId: data.user.id,
        email: data.user.email,
        requiresPasswordChange: data.user.app_metadata?.force_password_change === true,
      },
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
      return apiError(error.message, 503);
    }
    console.error("Unexpected sign-in error:", error);
    return apiError("Could not sign in.", 500);
  }
}
