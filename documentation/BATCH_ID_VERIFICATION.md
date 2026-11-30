# Batch ID Verification

## Code and API checks

| Check | Result |
|---|---|
| Broiler format: `RPF-BR-2611-01` | Covered by unit test |
| Kienyeji format: `RPF-KJ-2611-02` | Covered by unit test |
| House format: `RPF-BR-A-2611-01` | Covered by unit test |
| Different configured farm prefix | Covered by unit test (`ABC`) |
| Invalid date and house code | Covered by unit tests |
| Legacy `BAT-XXXXXXXX` validation | Covered by unit test |
| Existing batch IDs remain unchanged | Migration contains no batch ID update; applied to test database |
| Batch creation route and permission/quota behavior | Existing focused API tests pass |
| Full test suite | 24 files and 104 tests pass |
| TypeScript | `npx tsc --noEmit` passes |
| ESLint | `npm run lint` passes |
| Production build | `npm run build` passes |
| SQL migrations on confirmed isolated development/test database | Applied; batch-ID migrations are present and the database reports up to date |
| Read-only database object check | Settings/counter tables and preview/create functions exist; settings RLS is enabled |
| Default settings for all existing farms | Read-only check: 6/6 farms configured, 0 missing; “Rossy Poultry Farm” maps to `RPF` |
| PostgreSQL concurrency checks | Not run; no local Docker/Podman database is available |

## Database behavior

The migrations are applied to the confirmed isolated development/test database. A read-only check verified the new tables/functions exist, settings RLS is enabled, and every existing farm has a convention setting. It allocates counters in a PostgreSQL function called by the atomic batch creation function. The existing farm-row lock serializes creates for one farm, and the counter update plus batch insert share a transaction. The unique farm/batch constraint catches any duplicate that still reaches insertion. A failed insert rolls back its counter update with the transaction.

**Concurrency verification was not run.** The local Supabase database is unavailable because Docker/Podman is not installed. Although the migration applied successfully to the confirmed test target, database behavior under concurrent batch creation and end-to-end authenticated create flows remain unverified.

## Backward compatibility

- Migration does not rename or update existing batch IDs or linked records.
- All registered farms receive structured IDs by default; the prior `BAT-XXXXXXXX` IDs remain valid as historical records.
- The existing batch creation RPC signature remains available as a wrapper for older callers.
- Batch ID and house identifier are excluded from editable batch metadata.

## Outstanding before release

1. Verify an authenticated batch creation in the app for the configured farm profiles.
2. Add/run PostgreSQL integration checks for concurrent allocation, monthly/type/house scope, owner-only configuration, cross-farm isolation, rollback, and immutable batch identity.
3. Apply the approved migration before deploying the application code, then verify create and preview flows against the target database.
