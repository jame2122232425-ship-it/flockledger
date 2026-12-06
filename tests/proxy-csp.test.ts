import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "../src/proxy";

describe("page Content Security Policy", () => {
  it("sets a unique nonce policy on the request and HTML response", async () => {
    const request = new NextRequest("https://flockledger.example/");
    const response = await proxy(request);
    const policy = response.headers.get("content-security-policy");
    const scriptPolicy = policy?.match(/script-src[^;]*/)?.[0] ?? "";

    expect(policy).toContain("'nonce-");
    expect(scriptPolicy).not.toContain("'unsafe-inline'");
    expect(response.headers.has("x-middleware-request-content-security-policy")).toBe(true);
    expect(response.headers.has("x-middleware-request-x-nonce")).toBe(true);

    const secondResponse = await proxy(new NextRequest("https://flockledger.example/"));
    expect(secondResponse.headers.get("content-security-policy")).not.toBe(policy);
  });
});
