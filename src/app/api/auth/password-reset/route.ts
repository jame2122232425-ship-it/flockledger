import { readJsonBody } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import { getAppUrl } from "@/lib/app-url";
import { passwordResetRequestSchema } from "@/lib/validation/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getRequestId } from "@/lib/security";
import { consumeAuthAttempt } from "@/lib/auth-rate-limit";

export async function POST(request: NextRequest) {
  const requestId = getRequestId(request);
  const errorResponse = (message: string, status: number) =>
    NextResponse.json({ error: message }, { status, headers: { "x-request-id": requestId } });

  const bodyResult = await readJsonBody(request, 16 * 1024);
  if (!bodyResult.ok) return errorResponse(bodyResult.message, bodyResult.status);
  const body: unknown = bodyResult.value;

  const parsed = passwordResetRequestSchema.safeParse(body);
  if (!parsed.success) return errorResponse("Provide a valid email address.", 400);

  const appUrl = getAppUrl();
  if (!appUrl) return errorResponse("Password recovery is not configured.", 503);

  const callbackUrl = new URL("/auth/callback", appUrl);
  callbackUrl.searchParams.set("flow", "recovery");
  const redirectTo = callbackUrl.toString();

  try {
    const supabase = await createSupabaseServerClient();
    const { allowed, error: limitError } = await consumeAuthAttempt({
      request,
      scope: "password-reset",
      identity: parsed.data.email,
      identityLimit: 5,
      identityWindowSeconds: 900,
      ipLimit: 10,
      ipWindowSeconds: 900,
    });
    if (limitError) {
      console.error("Password reset rate-limit check failed:", {
        errorName: limitError instanceof Error ? limitError.name : "unknown",
        requestId,
      });
      return errorResponse("Password recovery is temporarily unavailable.", 503);
    }
    if (!allowed) return errorResponse("Too many password reset requests. Try again later.", 429);

    const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, { redirectTo });
    if (error) {
      console.error("Supabase password reset email failed:", { status: error.status, code: error.code, requestId });
      return errorResponse("Password reset is temporarily unavailable. Please try again later.", 503);
    }

    return NextResponse.json({
      data: { message: "If an account exists for that email, we'll send a password reset link." },
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
      return errorResponse(error.message, 503);
    }
    console.error("Unexpected password reset request error:", { requestId, error });
    return errorResponse("Password reset is temporarily unavailable. Please try again later.", 500);
  }
}
