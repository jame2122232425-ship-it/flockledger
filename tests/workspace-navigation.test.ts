import { describe, expect, it } from "vitest";
import { getWorkspaceRedirectHref } from "../src/lib/workspace-navigation";

describe("getWorkspaceRedirectHref", () => {
  it("sends successful sign-ins from /login to /app", () => {
    expect(getWorkspaceRedirectHref({ pathname: "/login", search: "" })).toBe("/app");
    expect(getWorkspaceRedirectHref({ pathname: "/login/", search: "" })).toBe("/app");
  });

  it("sends successful sign-ups from /signup to /app", () => {
    expect(getWorkspaceRedirectHref({ pathname: "/signup", search: "" })).toBe("/app");
  });

  it("preserves a supported tab selection", () => {
    expect(getWorkspaceRedirectHref({ pathname: "/login", search: "?tab=health" })).toBe("/app?tab=health");
  });

  it("drops unsupported tab values", () => {
    expect(getWorkspaceRedirectHref({ pathname: "/login", search: "?tab=invalid" })).toBe("/app");
  });

  it("does not redirect pages outside the auth entry routes", () => {
    expect(getWorkspaceRedirectHref({ pathname: "/app", search: "" })).toBeNull();
    expect(getWorkspaceRedirectHref({ pathname: "/reset-password", search: "" })).toBeNull();
    expect(getWorkspaceRedirectHref({ pathname: "/", search: "" })).toBeNull();
  });
});
