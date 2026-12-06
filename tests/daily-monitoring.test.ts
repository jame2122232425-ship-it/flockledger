import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { isAuthorizedMonitoringCron } from "../src/lib/daily-monitoring/cron-auth";
import { localDateInTimeZone } from "../src/lib/daily-monitoring/time";

describe("daily monitoring local dates", () => {
  it("uses each farm timezone to determine its calendar date", () => {
    const instant = new Date("2026-12-04T23:30:00.000Z");
    expect(localDateInTimeZone(instant, "Africa/Nairobi")).toBe("2026-12-05");
    expect(localDateInTimeZone(instant, "America/Los_Angeles")).toBe("2026-12-04");
    expect(localDateInTimeZone(instant, "Pacific/Kiritimati")).toBe("2026-12-05");
  });

  it("rejects invalid IANA timezone identifiers", () => {
    expect(() => localDateInTimeZone(new Date("2026-12-04T00:00:00Z"), "not-a-timezone"))
      .toThrow(RangeError);
  });
});

describe("scheduled monitoring authentication", () => {
  const secret = "monitoring-cron-secret-value-longer-than-32-bytes";

  it("accepts only the configured bearer secret", () => {
    const authorized = new NextRequest("https://flockledger.example/api/cron/daily-record-monitoring", {
      headers: { authorization: `Bearer ${secret}` },
    });
    expect(isAuthorizedMonitoringCron(authorized, secret)).toBe(true);

    const incorrect = new NextRequest("https://flockledger.example/api/cron/daily-record-monitoring", {
      headers: { authorization: "Bearer attacker-chosen-value" },
    });
    expect(isAuthorizedMonitoringCron(incorrect, secret)).toBe(false);
  });

  it("fails closed when the secret is absent, short, or missing from the request", () => {
    const noHeader = new NextRequest("https://flockledger.example/api/cron/daily-record-monitoring");
    const shortSecret = new NextRequest("https://flockledger.example/api/cron/daily-record-monitoring", {
      headers: { authorization: "Bearer short" },
    });
    expect(isAuthorizedMonitoringCron(noHeader, secret)).toBe(false);
    expect(isAuthorizedMonitoringCron(shortSecret, "short-secret")).toBe(false);
    expect(isAuthorizedMonitoringCron(shortSecret, undefined)).toBe(false);
  });
});
