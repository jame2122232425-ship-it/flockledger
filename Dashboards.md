# FlockLedger role dashboards — implementation report

## 1. Executive summary

Seven role-specific dashboards were added without rebuilding the existing app:

- Farm workspace: Owner, Manager, Accountant, Poultry Attendant, Veterinarian, Inventory Officer
- Platform workspace: Platform Administrator at `/platform`

The implementation reuses the existing Next.js 16 / TypeScript / Supabase app, design tokens, farm switcher, bottom navigation, and existing data model. Dashboard data is delivered through one narrow server-side endpoint backed by new role-scoped PostgreSQL RPCs. Unsupported values are omitted or shown as unavailable instead of being invented.

No deployment was performed.

## 2. Scope and file map

New dashboard layer:

- `src/lib/dashboards/types.ts` — role payload types and role guards
- `src/lib/dashboards/config.ts` — per-role metrics, actions, chart/table ordering
- `src/lib/dashboards/format.ts` — KES, kg, percent, number and missing-value formatting
- `src/lib/dashboards/use-dashboard.ts` — client fetch state with abort and retry support
- `src/components/dashboards/ui.tsx` — shared cards, charts, tables, alerts, tasks, empty/loading/error states
- `src/components/dashboards/role-dashboard.tsx` — generic config-driven renderer
- `src/components/dashboards/role-views.tsx` — named wrappers for the six farm roles
- `src/components/dashboards/platform-admin-dashboard.tsx` — platform dashboard wrapper
- `src/components/dashboards/navigation.tsx` — wrapper around existing `BottomTabs`

Server and data layer:

- `src/app/api/dashboards/[role]/route.ts` — single role-scoped GET endpoint
- `supabase/migrations/202611280006_role_dashboards.sql` — `get_role_dashboard` and `get_platform_dashboard`
- `src/app/app/page.tsx` — server-side session guard
- `src/app/platform/page.tsx` — server-side session and platform-admin guard

Integration:

- `src/components/flockledger-app.tsx` — replaces the old inline Overview with role dashboards
- `src/app/globals.css` — scoped `.dash-*` styles with desktop/tablet/mobile breakpoints

Tests added:

- `tests/dashboard-api.test.ts`
- `tests/dashboard-format.test.ts`
- `tests/dashboard-navigation.test.tsx`
- `tests/role-dashboard.test.tsx`

Pre-existing uncommitted work in the tree was left untouched.

## 3. Role-by-role dashboards

### Farm Owner

- KPIs: live birds, active batches, revenue, expenses, mortality, outstanding receivables, feed on hand
- Charts: mortality by batch, cash in/out, livability by batch
- Tables: active batches, inventory alerts, veterinary alerts, workforce overview
- Activity: recent audit events
- Explicit note: tagged batch profit is not displayed because the source view reports cost under a profit-named column

### Farm Manager

- KPIs: active batches, birds in flock, today’s losses, feed consumed today, action queue, sales count
- Charts: mortality by batch, feed by batch, sales activity counts
- Tables: batch performance, sales activity, staff activity, operational corrections
- Tasks: pending inventory adjustment requests
- Financial amounts are deliberately absent rather than shown as zero

### Accountant

- KPIs: sales revenue, payments received, outstanding, expenses, cashbook balance, pending corrections
- Charts: revenue trend, expense breakdown
- Tables: payment history, pending financial corrections, financial audit activity
- Production and clinical data are not included

### Poultry Attendant

- KPIs: assigned batches, birds under care, today’s mortality, feed consumed today
- Charts: daily losses, daily feed consumption
- Tables: today’s checklist, assigned batches, recent production submissions
- Tasks: one daily-record task per assigned batch
- All batch-scoped reads use the existing `has_farm_batch_access` boundary

### Veterinarian

- KPIs: monitored batches, active incidents, vaccinations/treatments due, biosecurity visits, mortality incidents
- Charts: health incident trend, clinical records by type
- Tables: active incidents, vaccination/treatment records, clinical records, biosecurity visits
- Financial and sales data are not included

### Inventory Officer

- KPIs: inventory items, low stock, out-of-stock items, expiring medicines, stock movements, pending adjustments, feed consumed
- Charts: stock movement trend, stock by category
- Tables: low/out-of-stock items, expiring medicines, recent stock movements, pending adjustment requests
- Batch and clinical dashboards are not included

### Platform Administrator

- Dedicated `/platform` route with a server-side `is_platform_admin()` check
- KPIs: registered farms, active farms, pending applications, suspended farms, registered users, governance events
- Charts: farms by lifecycle status, applications by day
- Tables: farm applications, lifecycle events, governance activity
- Tenant financial, production and clinical data are deliberately excluded

## 4. Architecture and data flow

1. The client renders the role dashboard for the active farm role.
2. `useDashboard` calls `GET /api/dashboards/{role}` with `farmId` for farm roles, or without a farm for platform admin.
3. The API authenticates the caller and calls either `get_role_dashboard(role, farmId)` or `get_platform_dashboard()`.
4. The RPC verifies role membership / platform-admin status and returns a narrow JSON payload.
5. `RoleDashboard` renders the payload from config: KPI cards, alerts, tasks, charts, tables, activity and footer.
6. Responses use `Cache-Control: private, no-store`.

No new chart dependency was added; charts are CSS/SVG-based.

## 5. Security and authorization

- Hidden navigation is not treated as authorization.
- `/app` redirects unauthenticated users to `/login` on the server.
- `/platform` redirects unauthenticated users to `/login` and non-platform-admins to `/app` on the server.
- Session reads are placed inside `<Suspense>` boundaries to satisfy Next.js Cache Components prerender rules.
- Successful sign-in/sign-up redirects from `/login` or `/signup` to `/app` (preserving a valid `tab` query value), and sign-out returns to `/login`, so the visible page and browser URL stay in sync.
- The API rejects unknown roles and invalid farm IDs before calling Supabase.
- Farm RPCs require `auth.uid()`, an existing farm membership, and an exact match between requested role and membership role.
- Platform RPC requires `auth.uid()` and `is_platform_admin()`.
- RPCs are `SECURITY DEFINER`, use a fixed `search_path`, revoke access from `public`/`anon`, and grant only to `authenticated`.
- Database permission errors are mapped to 403; other database errors are mapped to a generic 500.
- Platform dashboard config and RPC exclude tenant finance, production and clinical metrics.

## 6. Supported, unsupported and unavailable values

- All metrics are derived from existing tables/views: `farm_dashboard`, `batch_performance`, `inventory_balances`, sales/payment tables, health tables, audit tables and governance tables.
- No unsupported KPI is shown as `0` to imply absence of access. Restricted sections are omitted and an explicit visibility note is shown.
- Missing values render as an em dash (`—`); empty charts/tables show empty states.
- `farm_dashboard.tagged_batch_profit_kes` is cost data despite its name, so it is excluded from Owner KPIs.
- Date handling uses Africa/Nairobi; money uses the existing `formatKes` helper, which renders KES amounts as `Ksh` in the `en-KE` locale.

## 7. Responsive and interaction design

- Desktop: sticky section sidebar, multi-column KPI grid, side-by-side charts/tables where space allows.
- Tablet: sidebar collapses; grids reflow.
- Mobile: two-column KPI grid, single-column charts/tables, tables become labelled stacked cards, quick actions wrap/grid, bottom tabs remain available.
- Small screens reduce KPI/chart spacing; reduced-motion preference disables the spinner animation.
- Loading, error, retry and empty states are implemented for every role dashboard.

## 8. Verification performed

Baseline before changes:

- `npm test -- --reporter=dot`: 19 files / 91 tests passed
- `npm run lint`: clean
- `npx tsc --noEmit`: clean
- `npm run build`: succeeded

Final verification after changes:

- `npm test -- --reporter=dot`: **24 files / 116 tests passed**
- `npm run lint`: **clean**
- `npx tsc --noEmit`: **clean**
- `npm run build`: **succeeded**; `/app` and `/platform` are emitted as Partial Prerender routes

Build note: the first post-change build failed because Cache Components cannot prerender a top-level session read. The session reads were moved into async components inside `<Suspense>` boundaries, following the local Next.js 16 authentication guide, and the build then passed.

Prerender note: Supabase auth reads token expiry timestamps internally, which Cache Components reports as an unstable `Date.now()` read. Both guarded pages now call `connection()` before creating the Supabase server client so the session check runs only at request time. The role dashboard loading state no longer derives a date label from `new Date()`; it uses the API-provided `generatedAt` once data is available.

## 9. Known limitations and not-verified items

- The new SQL migration has **not been applied to a live Supabase database** in this environment. It was statically reviewed against existing migrations, but runtime PostgreSQL execution and RLS behaviour remain unverified. Until it is applied, role dashboard API calls fail with `PGRST202` because `get_role_dashboard` / `get_platform_dashboard` do not exist.
- Playwright is not installed or configured. Responsive CSS was implemented and jsdom tests cover navigation/state behaviour, but **no visual cross-device inspection was performed**.
- API tests mock Supabase; they verify endpoint logic and error mapping, not live database permissions.
- No automatic deployment was performed.
- The pre-existing uncommitted files in the working tree were not reverted or rewritten.

## 10. Recommended next steps

1. Apply `supabase/migrations/202611280006_role_dashboards.sql` to the target Supabase project.
2. Smoke-test each role with a real farm member and confirm the RPC returns only that role’s fields.
3. Confirm platform-admin and non-admin access to `/platform` and `/api/dashboards/platform_admin` against live auth.
4. Perform manual or Playwright-based responsive inspection at desktop, tablet and phone widths.
5. Review the explicit “Data visibility notes” wording with product stakeholders before deployment.
