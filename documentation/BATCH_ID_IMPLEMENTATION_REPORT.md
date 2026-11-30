# Batch ID Implementation Report

## Outcome

**PARTIAL — structured IDs now apply by default to all registered farms in the confirmed development/test database.** The screenshot showed `BAT-…` because the existing farm was named `Rossy Poultry Farm`, which had no settings under the first convention migration. The follow-up migration recognizes both spellings and derives a short farm-specific prefix for every other farm. Existing farm names and historical batch IDs are untouched. PostgreSQL workflow and concurrency verification remain outstanding.

## Convention and sequence policy

Configured farm IDs use `<PREFIX>-<TYPE>-<YYMM>-<NN>`, for example `RPF-BR-2611-01`. When the farm enables house-specific IDs, the format is `<PREFIX>-<TYPE>-<HOUSE>-<YYMM>-<NN>`, for example `RPF-BR-A-2611-01`. `BR` means Broiler and `KJ` means Kienyeji. The sequence scope is farm, poultry type, placement month, and house identifier when house mode is enabled. Prefix is not part of the sequence scope, so changing the farm prefix does not reset that scope's counter. Sequences are at least two digits and grow beyond 99 without truncation.

Every existing and newly registered farm receives a configured prefix. Rosy Poultry Farm and the existing `Rossy Poultry Farm` spelling map to `RPF`; other farms default to the first three letters of their name after spaces and punctuation are removed (or `FLK` if fewer than two letters are available). Owners can customize their own farm prefix. Existing batch IDs are not rewritten.

## Changes delivered

- Database migration `supabase/migrations/202611290003_rosy_batch_identification.sql` adds optional immutable house identifiers, per-farm settings, transactional counters, owner-only settings updates, a permission-checked preview, and an overloaded batch creation function. The existing batch uniqueness constraint remains in force.
- Batch creation retains the existing authenticated permission/quota checks and delegates configured ID allocation to the database transaction. The browser preview is non-reserving; the successful create response and confirmation show the persisted ID.
- `GET` and `PUT /api/farms/:farmId/batch-id-settings` expose farm-scoped settings. The database restricts updates to the farm owner.
- `GET /api/batches/preview` returns a permission-checked preview without consuming a number.
- The batch dialog loads the selected farm's settings, previews structured IDs based on type/date/house, and lets owners change that farm's prefix and house-ID setting.
- Batch ID and house identifier are not included among editable batch fields. Batch details expose the optional house identifier.
- `documentation/README.md` documents the naming convention and endpoints.

## Security and data preservation

The configured ID is generated in the database after authentication, membership permission, and batch quota checks. Farm-row locking serializes batch creation for the same farm, and the counter upsert allocates the sequence in the same transaction as insertion. A uniqueness constraint on `(farm_id, batch_code)` remains the final duplicate guard. Counter and settings tables have RLS enabled and direct grants revoked; security-definer functions validate the caller and farm role. Existing batch rows and foreign-key relationships are not updated by the migration.

## Verification status

Unit tests cover the examples, custom prefixes, optional house IDs, invalid house IDs, placement month formatting, and legacy validation. The full test suite passes (24 files, 104 tests), as do TypeScript checking, ESLint, and the production build. The confirmed development/test database has both batch-ID migrations recorded as applied. A read-only check confirmed all 6 existing farms have settings, none are missing settings, and the Rossy/Rosy farm uses `RPF`. A read-only query confirmed the settings and counter tables, preview and atomic create functions, and RLS on the settings table. No real batch creation or concurrent-create scenario was run against PostgreSQL. Those flows remain unverified.
