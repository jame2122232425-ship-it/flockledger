import { createServerClient } from "@supabase/ssr";
import { NextRequest, NextResponse } from "next/server";
import { getRequestId, isProtectedApiPath, validateSameOrigin } from "@/lib/proxy-security";

const MAX_API_BODY_BYTES = 64 * 1024;

export async function proxy(request: NextRequest) {
  if (!request.nextUrl.pathname.startsWith("/api/")) {
    const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
    const developmentScriptPolicy = process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : "";
    const contentSecurityPolicy = [
      "default-src 'self'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
      "object-src 'none'",
      // Keep same-origin Next.js chunks working when the framework emits a
      // preload script without a nonce. The hash allows React's fixed inline
      // hydration timing marker without enabling arbitrary inline scripts.
      `script-src 'self' 'nonce-${nonce}' 'sha256-7mu4H06fwDCjmnxxr/xNHyuQC6pLTHr4M2E4jXw5WZs='${developmentScriptPolicy}`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https://*.supabase.co",
      "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
      "font-src 'self' data:",
      ...(process.env.NODE_ENV === "production" ? ["upgrade-insecure-requests"] : []),
    ].join("; ");

    const requestHeaders = new Headers(request.headers);
    requestHeaders.set("x-nonce", nonce);
    requestHeaders.set("Content-Security-Policy", contentSecurityPolicy);

    const response = NextResponse.next({ request: { headers: requestHeaders } });
    response.headers.set("Content-Security-Policy", contentSecurityPolicy);
    return response;
  }

  const requestId = getRequestId(request);
  if (["POST", "PUT", "PATCH", "DELETE"].includes(request.method)) {
    const contentLength = request.headers.get("content-length");
    if (contentLength !== null && (!/^\d+$/.test(contentLength) || Number(contentLength) > MAX_API_BODY_BYTES)) {
      const tooLarge = Number(contentLength) > MAX_API_BODY_BYTES;
      return NextResponse.json(
        { error: tooLarge ? "Request body is too large." : "Invalid Content-Length header." },
        {
          status: tooLarge ? 413 : 400,
          headers: { "x-request-id": requestId },
        },
      );
    }
  }

  if (!validateSameOrigin(request)) {
    return NextResponse.json(
      { error: "Cross-origin request rejected." },
      { status: 403, headers: { "x-request-id": requestId } },
    );
  }

  if (!isProtectedApiPath(request.nextUrl.pathname)) {
    const response = NextResponse.next();
    response.headers.set("x-request-id", requestId);
    return response;
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    return NextResponse.json(
      { error: "Supabase is not configured." },
      { status: 503, headers: { "x-request-id": requestId } },
    );
  }

  const response = NextResponse.next();
  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookiesToSet) => {
        for (const cookie of cookiesToSet) {
          response.cookies.set(cookie.name, cookie.value, cookie.options);
        }
      },
    },
  });

  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401, headers: { "x-request-id": requestId } },
    );
  }

  if (
    user.app_metadata?.force_password_change === true
    && request.nextUrl.pathname !== "/api/auth/password-update"
  ) {
    return NextResponse.json(
      { error: "Password setup is required before using this account." },
      { status: 403, headers: { "x-request-id": requestId } },
    );
  }

  response.headers.set("x-request-id", requestId);
  return response;
}

export const config = {
  matcher: [
    "/api/:path*",
    {
      source: "/((?!api|_next/static|_next/image|favicon.ico|.*\\..*).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
