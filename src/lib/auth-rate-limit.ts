import { createHmac } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import type { NextRequest } from "next/server";
import { getClientIp } from "@/lib/security";

type RateLimitOptions = {
  request: NextRequest;
  scope: string;
  identity: string;
  identityLimit: number;
  identityWindowSeconds: number;
  ipLimit: number;
  ipWindowSeconds: number;
};

type RateLimitResult = { allowed: boolean; error: unknown | null };

function rateLimitHash(secret: string, ...parts: string[]) {
  return createHmac("sha256", secret).update(parts.join("\u0000"), "utf8").digest("hex");
}

export async function consumeAuthAttempt(options: RateLimitOptions): Promise<RateLimitResult> {
  try {
    const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!secret) throw new Error("Rate limiting is not configured.");

    const ip = getClientIp(options.request);
    if (ip === "unknown") throw new Error("Trusted client IP is not available.");
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (!url) throw new Error("Rate limiting is not configured.");
    const admin = createClient(url, secret, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const ipResult = await admin.rpc("consume_auth_attempt_server", {
      p_scope: `${options.scope}-ip`,
      p_key_hash: rateLimitHash(secret, "ip", ip),
      p_limit: options.ipLimit,
      p_window_seconds: options.ipWindowSeconds,
    });
    if (ipResult.error) return { allowed: false, error: ipResult.error };
    if (ipResult.data !== true) return { allowed: false, error: null };

    const identityResult = await admin.rpc("consume_auth_attempt_server", {
      p_scope: options.scope,
      p_key_hash: rateLimitHash(secret, options.scope, ip, options.identity.toLowerCase()),
      p_limit: options.identityLimit,
      p_window_seconds: options.identityWindowSeconds,
    });
    if (identityResult.error) return { allowed: false, error: identityResult.error };
    return { allowed: identityResult.data === true, error: null };
  } catch (error) {
    return { allowed: false, error };
  }
}
