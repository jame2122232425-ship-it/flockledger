const WORKSPACE_TABS = new Set(["batches", "daily", "health", "inventory", "revenue", "audit", "platform"]);
const AUTH_ENTRY_ROUTES = new Set(["/login", "/signup"]);

export function getWorkspaceRedirectHref(
  location: Pick<Location, "pathname" | "search">,
): string | null {
  const pathname = location.pathname.replace(/\/+$/, "") || "/";
  if (!AUTH_ENTRY_ROUTES.has(pathname)) return null;

  const requestedTab = new URLSearchParams(location.search).get("tab");
  if (requestedTab && WORKSPACE_TABS.has(requestedTab)) {
    return `/app?tab=${encodeURIComponent(requestedTab)}`;
  }
  return "/app";
}
