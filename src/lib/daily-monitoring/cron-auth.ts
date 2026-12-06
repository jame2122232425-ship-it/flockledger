import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";

export function isAuthorizedMonitoringCron(request: NextRequest, configuredSecret: string | undefined) {
  if (!configuredSecret || configuredSecret.length < 32) return false;
  const authorization = request.headers.get("authorization") ?? "";
  const match = /^Bearer ([\x21-\x7e]+)$/.exec(authorization);
  if (!match) return false;
  const presented = Buffer.from(match[1], "utf8");
  const expected = Buffer.from(configuredSecret, "utf8");
  return presented.length === expected.length && timingSafeEqual(presented, expected);
}
