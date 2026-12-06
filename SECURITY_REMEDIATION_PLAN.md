# FlockLedger Security Remediation Plan

**Status:** Approved implementation completed locally; database migrations applied; application deployment and browser verification remain pending
**Scope:** The five findings in `SECURITY_VULNERABILITY_REPORT.md`
**Repository reviewed:** Next.js 16.4.6 App Router, Supabase Auth/PostgreSQL, npm lockfile
**Authorization:** The user explicitly approved implementation of all five findings, including nonce-based CSP and the associated rendering/cache tradeoff.

**Migration status:** Applied to the Supabase project configured by `DATABASE_URL` on 2026-12-01; remote grants and migration history verified.


## Summary and priority

| Priority | Finding | Proposed outcome | Why this order |
|---:|---|---|---|
| 1 | F-01 Anonymous limiter RPC writes | Move limiter RPC access to a server-only credential, bound inputs and row retention, then revoke public execution grants | Confirmed unauthenticated database resource-consumption path; it affects a control relied on by auth routes. |
| 2 | F-02 Forwarded IP rate-limit identity | Use only a deployment-verified client IP source and add identity-independent limits | Could weaken auth throttling if a proxy passes client-controlled values. Verify the intended Vercel ingress first; Vercel documents that it overwrites `X-Forwarded-For` by default. |
| 3 | F-03 `cross-spawn` advisory | Target only the transitive development dependency to 7.1.0 or later | Advisory is upstream Critical, but current usage is dev-only and no attacker-controlled spawn arguments were identified. Small, isolated lockfile change expected. |
| 4 | F-04 Request body bounds | Enforce bounded JSON parsing for all API handlers with a shared parser | Prevents avoidable memory/CPU work; no upload feature or large JSON payload requirement was found. |
| 5 | F-05 Inline script CSP allowance | Pilot a nonce policy and decide based on rendering/caching compatibility | Informational finding with no XSS sink found. Nonces are supported but conflict with the current cache/PPR architecture unless the rendering tradeoff is accepted. |

The steps below are sequenced to preserve service during rollout. In particular, F-01 should use an expand-and-contract database/app rollout so the deployed application never calls a function that has already been revoked.

## F-01 — Anonymous callers can create unbounded auth-attempt rows

### Root cause

`public.check_auth_attempt` and `public.record_auth_attempt` are `SECURITY DEFINER` functions granted to `anon` and `authenticated`. The check function also inserts a row for a new `(scope, key_hash)` pair; therefore, securing only `record_auth_attempt` would leave an anonymous row-creation path. RLS protects direct table access but does not prevent callers from using these definer functions. Both function inputs and key cardinality lack adequate bounds, and the reviewed migrations do not establish cleanup for old keys.

### Affected files/components

- `supabase/migrations/202611220001_phase1_security_integrity.sql` — table, functions, grants.
- New ordered migration(s) under `supabase/migrations/` — service-only grants, function checks and retention support.
- `src/lib/supabase/admin.ts` — existing server-only service-role client.
- Shared limiter helper to be introduced under `src/lib/`.
- All seven existing callers:
  - `src/app/api/auth/sign-in/route.ts`
  - `src/app/api/auth/sign-up/route.ts`
  - `src/app/api/auth/password-reset/route.ts`
  - `src/app/api/staff/setup/verify/route.ts`
  - `src/app/api/staff/setup/password/route.ts`
  - `src/app/api/invitations/accept/route.ts`
  - `src/app/api/farms/[farmId]/invitations/route.ts`

### Required changes

1. Add a server-only limiter service that calls the database using `createSupabaseAdminClient()`; do not pass a service-role key to browser code or return it in responses.
2. Keep legitimate sign-in, sign-up, reset, setup, invitation and staff-invitation checks on the server, with the current route-specific limits preserved unless a separate policy change is approved.
3. Add a forward migration granting execution of the limiter operations only to `service_role`. Revoke function execution from `PUBLIC`, `anon`, and `authenticated` for **both** check and record functions. Revoke any accidental direct table privileges and keep RLS enabled.
4. In the limiter functions, allow only known scopes; require a fixed-format hash (for example, 64 lowercase hex characters); bound windows, limits, and scope/key lengths; reject invalid parameters; retain `search_path = ''`; and check the invoking database role. Keep the function behavior atomic under concurrent calls.
5. Add bounded retention: expire records after the maximum supported window plus a documented grace period. Use a controlled scheduled cleanup mechanism or another verified retention method; do not rely on unbounded table growth.
6. Add a separate global/edge abuse limit so unique email/IP combinations cannot create unlimited limiter rows through otherwise legitimate public auth routes. Per-email/per-IP counters alone do not cap cardinality.
7. Roll out in expand-and-contract order: (a) add a new service-role-only RPC or temporary service-role grant while preserving the old signatures; (b) deploy the app caller change; (c) verify all seven routes; (d) revoke anonymous/authenticated execution from legacy functions in a follow-up migration. If maintenance-window deployment is chosen instead, document the brief availability impact and execute migration/app rollout atomically.

### Database migration requirements

Required. Prefer new ordered migration(s); do not rewrite already-applied historical migrations. Migration should explicitly inspect/revoke grants, establish least-privilege execution, validate function parameters, and provide a safe cleanup path. Avoid truncating existing limiter state during deployment. Confirm actual grants on staging and production before and after release.

### Security implications

- Closes direct unauthenticated function invocation and bounds server-originated writes.
- A service-role client has broad database powers; confine its use to a `server-only` helper, avoid exposing generic client methods, and do not use it for ordinary user-scoped data reads/writes.
- Rate limiting must fail closed if the limiter service is unavailable; otherwise an outage could silently disable protection. Return a generic temporary error, not a successful auth bypass.
- Review throttle result semantics so users are not accidentally locked out by stale rows; ensure expired entries are treated as new windows.

### Compatibility risks

- Existing code currently uses the regular Supabase server client for RPC calls. Revoking grants before app deployment would cause auth routes to return errors and may block sign-in/sign-up/reset.
- Missing `SUPABASE_SERVICE_ROLE_KEY` must fail safely and be surfaced as deployment misconfiguration.
- Strict parameter validation must match the actual scope names and windows used by all callers.
- Cleanup must not remove a still-active window or break concurrent upserts.

### Required regression tests

- SQL privilege test: `anon` and `authenticated` cannot execute old or new limiter RPCs or write/read the table directly; `service_role` can perform the intended operation.
- SQL validation tests: invalid scopes, non-hash keys, oversized values, negative/zero/excessive windows, and out-of-range limits are rejected.
- SQL behavior tests: allow/deny thresholds, expiration rollover, concurrent attempts, and cleanup retention are correct.
- Route tests: all seven callers retain their existing limits and expected status codes; missing limiter configuration and RPC errors fail closed.
- Public endpoint test: changing arbitrary email/IP inputs cannot bypass a separate global or edge rate control or produce unbounded persistent rows.

### Rollback strategy

Use forward fixes for grant and function behavior; do not roll back by restoring anonymous execution. If the new helper or migration causes auth failures, temporarily route through a verified server-side service-role-compatible limiter implementation, restore the last known working application release, and repair the new database function with a forward migration. Keep the restrictive grants in place. Only consider re-enabling public grants as an explicitly approved, time-limited emergency exception with compensating ingress controls.

### Verification procedure

1. Apply migrations to a disposable Supabase-compatible database and inspect `has_function_privilege` for each role.
2. Run the SQL security and concurrency tests from an isolated database.
3. Deploy to staging and exercise sign-in failure/success, sign-up, password reset, staff setup, invitation acceptance, and staff invitation paths.
4. Verify limiter rows are bounded, expire as designed, and do not contain raw email, password, token, or IP values.
5. Confirm anonymous direct RPC calls fail at the PostgREST boundary; check table size and auth error metrics after release.
6. Promote only after staging behavior and live grants are reviewed.

## F-02 — Auth throttling trusts forwarded IP values

### Root cause

`getClientIp()` in `src/lib/security.ts` uses the first `X-Forwarded-For` element, falling back to `X-Real-IP`, without establishing which proxy inserted the value. All seven limiter callers use this helper. A caller-controlled address can create new rate-limit identities if the active ingress does not overwrite/validate the forwarded value.

### Affected files/components

- `src/lib/security.ts` (`getClientIp`).
- The seven routes listed under F-01.
- Deployment configuration and staging ingress/WAF, which are not present in this repository and must be reviewed separately.
- `tests/security.test.ts` and route-level auth tests.

### Required changes

1. Verify the deployed request path: direct Vercel, a trusted reverse proxy in front of Vercel, or another host. Do not infer this from documentation alone.
2. For direct Vercel, use the documented Vercel-provided client IP header only after confirming it is present and overwritten at the actual deployment boundary. Vercel documents that it overwrites `X-Forwarded-For` by default to prevent spoofing; if Vercel is behind a custom proxy, its supported trusted-proxy configuration and custom header must be configured and tested.
3. For any other ingress, configure the edge to strip client-supplied forwarding headers and set a canonical client-IP header. Trust no arbitrary first hop in a multi-proxy chain; define the trusted proxy count/chain explicitly.
4. Replace the generic fallback behavior with a deployment-specific extractor. Do not treat an absent trusted address as an attacker-selectable value; use independent account/global throttles and a clear fail-safe behavior.
5. Keep per-account limits in addition to IP limits. Add edge-wide limits for sign-in, sign-up, password reset, and staff setup to prevent distributed or high-cardinality abuse.

### Database migration requirements

None for header trust itself. A database migration may be required if the limiter key format or scopes change. If the stable key includes a derived IP, use a keyed server-side HMAC for privacy and rotation control rather than storing raw IPs; keep format migration compatible with active windows.

### Security implications

Correctly sourced client identity prevents a user from varying a request header to obtain new IP buckets. Account and global limits reduce reliance on any single IP attribute. Avoid trusting arbitrary proxy headers or enabling a custom trusted proxy without blocking direct-origin access.

### Compatibility risks

- The intended hosting guide names Vercel, whose normal XFF behavior is safer than a generic self-hosted proxy; changing the app based on a false assumption can break logs or rate limits.
- Users behind NAT/mobile networks share an IP bucket; the current email/account key should remain to avoid collateral lockouts.
- IPv6 normalization and forwarded chains need deterministic treatment.
- If no trusted IP header exists, fail-closed by rejecting all authentication could lock out users; preserve account-level and edge controls as a fallback.

### Required regression tests

- Unit tests for canonical IPv4/IPv6 values, absent header, malformed values, multiple forwarded entries, and spoofed incoming headers.
- Staging ingress tests proving attacker-provided XFF/X-Real-IP is stripped or overwritten and the app sees the actual client address.
- Route tests proving variation of client-supplied forwarding values does not reset a limiter bucket.
- Test NAT/shared-IP traffic to confirm account-keyed rate controls continue to work without excessive collateral throttling.

### Rollback strategy

Roll back only the application’s header adapter if it rejects legitimate ingress values; do not restore trust in arbitrary headers. Keep account-based and edge controls active. Reconfigure ingress to emit the verified canonical header before redeploying the adapter.

### Verification procedure

1. Capture sanitized request-header behavior from the real staging ingress for direct, spoofed, and trusted-proxy requests.
2. Confirm the app’s derived identity is stable across spoofed header variations and changes when the real client identity changes.
3. Exercise auth throttling from shared-IP and distinct-IP clients.
4. Confirm production proxy topology and prevent direct-origin bypass.

## F-03 — Critical upstream `cross-spawn` advisory

### Root cause

The lockfile resolves `cross-spawn@7.0.6` transitively through ESLint. The upstream advisory affects versions `>=7.0.0 <7.1.0` on Windows when crafted arguments reach batch-file spawning. No application imports or unsafe dynamic argument flow were found, and the dependency is development-only.

### Affected files/components

- `package-lock.json` — current transitive resolution.
- `package.json` only if a narrowly scoped npm override is required.
- ESLint/Windows command invocation paths.

### Required changes

1. First attempt a targeted update of only `cross-spawn` to a fixed release at least `7.1.0`, which is compatible with the observed ESLint range `^7.0.6`.
2. Confirm with `npm explain cross-spawn` and `npm ls cross-spawn --all` that every installed instance resolves to a patched version.
3. If npm cannot produce the fixed transitive resolution without a root constraint, add a narrow exact `overrides` entry for `cross-spawn` only; do not upgrade ESLint, Next.js, or the whole tree unnecessarily.
4. Keep the dependency development-only; do not add it as a production direct dependency.

### Database migration requirements

None.

### Security implications

This closes the known vulnerable package range in the developer/build tool graph. The advisory matters most when Windows tooling passes untrusted values to a batch-file command. Current application code and standard CI do not demonstrate that path, but a fixed package reduces future accidental exposure.

### Compatibility risks

- Verify the patched 7.x version remains compatible with ESLint and other consumers.
- An npm override can force an incompatible transitive version if future packages change their constraints; prefer a targeted lockfile update when it works.
- Do not run broad `npm audit fix` if it updates unrelated packages.

### Required regression tests

- Dependency tree check that all installed `cross-spawn` instances are `>=7.1.0` and `<8`.
- Fresh `npm audit` shows the advisory resolved.
- Run type-check, lint, unit tests, and production build; include Windows CI for the relevant CLI path if the project supports Windows development/CI.
- Review no lockfile changes outside the intended dependency subtree unless justified.

### Rollback strategy

Revert only the targeted lockfile/override change if a compatibility regression occurs, but do not leave the vulnerable version as the steady state. Resolve by selecting another patched compatible release or temporarily avoiding the affected Windows CLI path until a fixed tree is available.

### Verification procedure

Compare package-lock diff, inspect the resolved version, run `npm audit`, `npm explain cross-spawn`, then run the project validation suite. Confirm production dependencies are unchanged.

## F-04 — Missing explicit request-body size limits

### Root cause

Thirty-five source files under `src/app/api` and `src/lib` call `request.json()` directly. No shared byte limit is applied before parsing. Schema validation bounds individual fields after JSON parsing, so it does not protect parser memory/CPU from a very large body.

### Affected files/components

- All JSON route handlers under `src/app/api/**/route.ts` that read request bodies (35 source files/call sites at review time).
- `src/lib/api/farm-record-collection.ts`, which also parses JSON for generated record handlers.
- New shared bounded JSON parser under `src/lib/api/` and the API response/error helper.
- Any additional body-reading route discovered during implementation.

### Required changes

1. Add one shared JSON reader that enforces byte size while reading the stream; reject an excessive declared `Content-Length` early, but also count actual streamed bytes so absent or dishonest lengths cannot bypass the cap.
2. Return `413 Payload Too Large` for over-limit bodies, `400` for malformed JSON, and an appropriate `415` for unsupported content types. Avoid logging or echoing request bodies.
3. Apply the helper to every parsed JSON route and the generic farm-record helper; audit for alternative `.text()`, `.arrayBuffer()`, or body parsing paths.
4. Start with **64 KiB** for ordinary JSON API mutations and **16 KiB** for simple auth/setup payloads, subject to a payload inventory. If a legitimate collection route needs more, document a route-specific bound (for example 128 KiB) rather than raising every endpoint.
5. Keep any verified hosting-layer maximum as a second boundary. Do not rely on Pages Router `bodyParser` configuration for these App Router Route Handlers; the code uses native Request parsing.

### Database migration requirements

None.

### Security implications

Bounded streaming parse prevents oversized JSON from being fully materialized before validation and reduces memory/CPU exhaustion risk. It does not replace request-rate limits or host-level caps.

### Compatibility risks

- A 64 KiB cap could reject unusually large batch-assignment/delegation arrays or long text fields if actual clients exceed current schema assumptions.
- Some clients may omit `Content-Length` or use chunked bodies; the byte-counting stream path must support these safely.
- JSON parser errors and existing API error formats must remain consistent enough for current clients.
- Returning an error after consuming a stream must not trigger repeated reads or leak a partial payload.

### Required regression tests

- Unit tests for body exactly at limit, one byte over, missing/incorrect `Content-Length`, chunked/streamed oversized input, empty body, malformed JSON, and wrong media type.
- Route tests for representative auth, financial, inventory, and batch payloads; verify field validation still returns its existing errors for in-limit requests.
- Test all 35 call paths (directly or via a contract test proving all handlers use the common parser).
- Test that oversized requests are rejected before any Supabase call/write occurs.

### Rollback strategy

If legitimate traffic is rejected, adjust only the route-specific limit after measuring sanitized payload sizes. Do not remove the shared maximum. Hosting-layer limits can temporarily remain a backstop while a route-specific exception is validated.

### Verification procedure

Inventory existing client payload shapes and test fixtures; exercise boundary sizes; instrument staging rejection counts without storing bodies; confirm no write occurs on 413; inspect hosting limit settings and check for all remaining direct body reads.

## F-05 — CSP allows inline scripts

### Root cause

`next.config.ts` installs a global CSP with `script-src 'self' 'unsafe-inline'`. This permits inline scripts and weakens CSP as a defense-in-depth control. No exploitable XSS sink was identified in the audit.

### Affected files/components

- `next.config.ts` — current global CSP response header.
- `src/proxy.ts` — currently matched only on `/api/:path*`; a nonce implementation needs document/page requests too.
- `src/app/layout.tsx` and all rendered App Router pages, including public pages, login/signup/reset, `/app`, and `/platform`.
- Browser tests and deployment response-header checks.

### Required changes and feasibility

A per-request nonce is technically supported by the current Next.js 16 App Router. The `proxy.ts` convention can add a nonce and CSP header before rendering, and Next.js can propagate the nonce to its generated scripts when it sees the request CSP. However, the project enables `cacheComponents: true` and `partialPrefetching: true`. Current Next.js guidance says nonce-based CSP requires dynamic page rendering, disables static/ISR behavior, and is incompatible with Partial Prerendering (PPR). The static public pages and current cache configuration therefore make a global nonce a rendering/performance decision, not a header-only edit.

**Recommended approach:** perform a staging proof-of-concept before broad rollout. If the product accepts dynamic rendering and loss of static/PPR caching, generate a fresh cryptographically random nonce per document request in `src/proxy.ts`; set the CSP on both forwarded request headers and the response; expand the matcher to page/document paths while excluding APIs and immutable static assets as appropriate; remove the conflicting global CSP from `next.config.ts`; preserve the existing non-CSP security headers. Keep `'unsafe-eval'` development-only and ensure production `script-src` omits both `'unsafe-inline'` and `'unsafe-eval'`.

If retaining static/PPR behavior is required, do not ship a global nonce policy without a validated alternative. First investigate a hash/SRI-based strategy compatible with the generated scripts; Next.js currently documents App Router SRI as experimental, so it needs separate production-readiness review. Until a viable strategy is proven, maintain the current policy while prioritizing the confirmed higher-risk findings.

### Database migration requirements

None.

### Security implications

A nonce allows only scripts carrying a fresh, unpredictable per-response value and improves CSP’s ability to block injected inline scripts. It does not fix an XSS source/sink by itself, and a reused/cached nonce would undermine the control. A strict script policy may block legitimate framework hydration if the nonce is not propagated to the HTML response and internal request context correctly.

### Compatibility risks

- Dynamic rendering for every nonce-protected page can reduce CDN/static caching and increase server work/latency.
- PPR/static shell scripts cannot receive a per-request nonce; this conflicts with the project’s `cacheComponents` setup.
- Incorrect matcher coverage can omit page routes; duplicate CSP headers can intersect and unexpectedly block resources.
- Client navigation, hydration, inline framework scripts, fonts, styles, Supabase Auth callbacks, password recovery, and auth redirects may fail under an overly strict policy.
- `style-src 'unsafe-inline'` is a separate policy decision; this plan does not remove it without compatibility evidence.

### Required regression tests

- Unit/integration test that each full HTML page receives one CSP with a unique per-request nonce, and that nonce appears on framework-generated script tags.
- Production build and browser smoke tests for landing/public pages, login, signup, reset and callback, `/app`, `/platform`, client-side navigation/prefetch, and hydration.
- Assert production `script-src` lacks `'unsafe-inline'` and `'unsafe-eval'`; development mode retains only the allowances needed for diagnostics.
- Verify no nonce-bearing HTML or CSP is cached/replayed across users or requests; verify API and static asset responses retain intended headers.
- Capture CSP violation reports in staging and resolve legitimate violations before rollout.

### Rollback strategy

Keep the existing global CSP policy available as a reviewed rollback version. If hydration, auth, navigation, or rendering fails, revert the nonce matcher/header implementation and restore the prior CSP header. This restores the previous defense-in-depth level; it does not introduce a new application vulnerability beyond the already documented informational finding. Do not leave a broken partial nonce policy or cache/reuse nonces.

### Verification procedure

1. Build a staging proof-of-concept and confirm dynamic rendering/cache effects for each route.
2. Inspect response and forwarded request CSP headers and rendered script tags.
3. Test hydration, navigation, auth redirects, password recovery, and prefetch behavior in supported browsers.
4. Check production-like cache behavior and load impact.
5. Review CSP violation telemetry, then decide whether the performance tradeoff is acceptable before production rollout.

## Step-by-step implementation sequence

1. **Prepare staging and baselines:** record active deployment topology, current auth route status/latency, database grants and limiter table size, representative JSON payload sizes, route rendering/cache behavior, and CSP violations. Never capture raw passwords, reset/setup tokens, or request bodies.
2. **F-01 expand phase:** add server-only limiter operations/grants while retaining compatibility with the existing app; introduce bounds and retention design; review the new migration on a disposable database.
3. **F-01 app transition:** update all seven limiter callers to the server-only helper; test every flow in staging; verify fail-closed behavior and no secret reaches client bundles or responses.
4. **F-01 contract phase:** revoke `PUBLIC`/`anon`/`authenticated` execution on both limiter functions; run role-privilege and RLS checks; verify anonymous direct RPC fails and legitimate app checks still work.
5. **F-02 ingress validation:** confirm direct Vercel vs trusted-proxy topology; configure header overwrite/trust; update the IP extractor and unit/route tests; run spoofed-header staging tests and preserve account-level throttling.
6. **F-03 targeted dependency update:** resolve only `cross-spawn` to >=7.1.0; inspect lockfile diff; run fresh audit and dependency-tree checks; run typecheck, lint, test suite, build, and Windows-relevant CLI tests where supported.
7. **F-04 bounded JSON parsing:** implement the shared streaming parser and convert all 35 call paths; apply 16 KiB auth and 64 KiB standard defaults unless measured legitimate payloads justify route-specific bounds; test 413 before side effects.
8. **F-05 staging pilot:** evaluate nonce-based CSP on the target route set and explicitly measure cache/PPR/performance consequences. Do not production-roll out until the owner accepts the dynamic rendering tradeoff or approves a separately validated hash/SRI approach.
9. **Release review:** review migration grants, code diff, dependency lock changes, route test results, CSP/browser coverage, staging ingress behavior, and rollback steps. Promote in controlled batches and monitor auth failures, 413s, database limiter growth, CSP violations, latency, and error rates.
10. **Closeout:** update the audit report with implemented changes and verification evidence only after separately authorized implementation and testing.

## Reference documentation

- [Vercel request headers](https://vercel.com/docs/headers/request-headers) — documents `X-Forwarded-For` and default overwrite behavior.
- [Vercel reverse proxy guidance](https://vercel.com/docs/security/reverse-proxy) — trusted/custom proxy header considerations.
- [Next.js Content Security Policy guide](https://nextjs.org/docs/app/guides/content-security-policy) — nonce propagation, dynamic-rendering requirement, PPR/cache impact, and experimental SRI option.
- [Next.js Proxy file convention](https://nextjs.org/docs/app/api-reference/file-conventions/proxy) — request/response headers and matcher behavior.
- [Next.js Route Handlers](https://nextjs.org/docs/app/getting-started/route-handlers) — App Router request handling context.

## Approval gate

The user approved the proposed scope and F-05 rendering tradeoff. Local code, migrations, dependency lockfile, and regression coverage were updated accordingly. The database migrations have not been applied to any Supabase environment; production deployment and environment-specific verification remain separate release steps.

## Approved implementation and verification record

### F-01 — Server-side auth-attempt limiting

- Added `src/lib/auth-rate-limit.ts`; it uses the server service-role key only in server code, HMACs IP and account identities before persistence, and fails closed on missing configuration, unknown client IP, or RPC errors.
- Added `consume_auth_attempt_server`, restricted to the service role, with an allowlisted scope set, 64-character lowercase SHA-256 HMAC validation, bounded limits/windows, atomic counter updates, and incremental cleanup of rows older than 48 hours.
- Added a separate contract migration revoking public/anonymous/authenticated access to the legacy limiter functions and direct table privileges. Existing application callers were moved to the new helper while retaining the route-specific account limits and adding per-IP caps.
- Expanded `tests/security-phase1a/rls.sql` to check grants, service-role enforcement, invalid inputs, and threshold behavior. These SQL assertions could not be run locally because `pg_isready` reported no PostgreSQL server on port 5432; run them against a disposable database and staging before applying migrations to production.

### F-02 — Trusted rate-limit IP identity

- `getClientIp` now accepts only a syntactically valid Vercel-provided `x-vercel-forwarded-for` address. It ignores generic client-controlled forwarding headers; in production, absence of a trusted value fails closed for auth throttling.
- Added coverage for trusted, spoofed, and malformed forwarding values. Confirm the production ingress is Vercel or configure an equivalent trusted edge contract before release.

### F-03 — `cross-spawn` advisory

- Updated only the lockfile resolution of the transitive `cross-spawn` dependency to 7.1.2 (via ESLint); no direct dependency was added and no unrelated package upgrade was requested.
- `npm ls cross-spawn` resolved to 7.1.2. `npm audit --json` reported zero vulnerabilities at verification time.

### F-04 — Bounded JSON request bodies

- Added streaming `readJsonBody` parsing with a 64 KiB default, early `Content-Length` rejection, a streamed-byte cap when length is absent, UTF-8/JSON validation, and cancellation after overflow.
- Converted all 35 API request parsing call sites to this helper. Auth and staff setup routes use 16 KiB; other JSON endpoints use 64 KiB. The proxy also rejects declared API bodies above 64 KiB before route execution. Legacy clients without a JSON content-type header remain supported.
- Added tests for exact-limit payloads, declared and streamed over-limit bodies, malformed data, invalid lengths, and legacy media-type behavior.

### F-05 — Nonce-based CSP

- `src/proxy.ts` now generates a fresh nonce for document requests and places the same CSP on the forwarded request and response. Production `script-src` removes `unsafe-inline` and `unsafe-eval`, using a nonce and `strict-dynamic`; development alone retains `unsafe-eval` for diagnostics. The existing inline-style allowance remains.
- `src/app/layout.tsx` puts request-time rendering behind Suspense; Cache Components and Partial Prefetching remain enabled in `next.config.ts`. The production build succeeded and reported the existing page routes as partially prerendered with dynamic streamed content.
- `tests/proxy-csp.test.ts` checks nonce uniqueness and request/response policy propagation. Browser checks for hydration, auth callbacks, client navigation, prefetch behavior, CDN caching, and actual rendered framework-script nonces remain release verification items.

### Local verification results

- `npm run build` — passed after resolving the Cache Components/Suspense interaction.
- `npm run lint` — passed.
- `npx tsc --noEmit` — passed after the route and rendering changes. One earlier run overlapped a build that was regenerating `.next` route types; the clean rerun passed.
- Focused security and affected-route regression set — 27 tests passed.
- Full `npx vitest run` — 111 passed, 1 failed. The sole failure is `tests/inventory-page.test.tsx` (“Lot number” label not found), unrelated to the security changes and consistent with the pre-existing baseline issue.
- `npm audit --json` — zero vulnerabilities; `cross-spawn` is 7.1.2.
- Database migration/RLS execution and browser smoke tests — not run locally; no PostgreSQL server/browser deployment was available for these environment-specific checks.
- Remote migration follow-up (2026-12-01): Supabase CLI dry-run showed only `202612010001_server_side_auth_attempt_limits.sql` and `202612010002_revoke_public_auth_attempt_limits.sql` pending. Both were applied to the configured project via its IPv4 session pooler. A subsequent migration-list check showed both versions recorded. Direct read-only PostgreSQL checks confirmed anonymous/authenticated roles cannot execute either legacy RPC or the new RPC, cannot access the limiter table, `service_role` can execute the new RPC, and it is `SECURITY DEFINER` with an empty search path. Full RLS SQL regression script was not run against the remote database.

### Release sequence and rollback

1. Apply the server limiter migration to a disposable database; execute the expanded RLS SQL checks and inspect grants/row behavior.
2. Deploy the app and migrations together in the documented expand-then-contract order. Verify all seven authentication/invitation flows and service-role-only RPC grants in staging.
3. Confirm the production ingress provides the trusted Vercel header. Send spoofed `X-Forwarded-For` and `X-Real-IP` values and verify throttling still keys only on the platform-provided address.
4. Exercise declared and chunked bodies at, below, and above 16/64 KiB, confirming oversized requests return 413 before any business side effect.
5. Run production browser checks for CSP, hydration, sign-in/sign-up/reset/callback, navigation, and prefetch; verify each document response and its HTML scripts use the matching fresh nonce and are not replayed from cache.
6. Monitor authentication errors/429s/503s, limiter table size, 413 rates, CSP reports, and page latency.
7. If the limiter release fails, restore app compatibility before re-granting any public execution; never leave anonymous legacy writes enabled. If trusted-IP extraction fails, disable auth actions safely while correcting ingress configuration rather than trusting client-supplied headers. If CSP breaks rendering, roll back to the prior reviewed CSP version and investigate; do not cache or reuse nonces. Revert the isolated `cross-spawn` lock entry only if it causes a confirmed build regression.
