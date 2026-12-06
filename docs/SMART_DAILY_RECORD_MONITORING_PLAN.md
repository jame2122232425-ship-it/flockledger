# Smart Daily Record Monitoring — Implementation Plan

**Feature:** FlockLedger Feature 1 — Smart Daily Record Monitoring
**Stage:** Existing-system inspection and plan only
**Prepared:** 2026-12-04
**Scope:** Current repository source and migration review. No application code, schema, migrations, policies, or production data were changed or accessed.

## 1. Executive summary

FlockLedger already has the core operational records and authorization primitives needed for daily monitoring: daily records belong to a farm and batch, one row per batch/date is enforced in PostgreSQL, attendants can be assigned to running batches, role permissions scope reads and writes, record changes are audited, and in-app notifications already support recipient-specific unread state and idempotent event keys.

The requested feature does not exist yet. Current notifications fire when a daily record is created, and go to owners/managers; they do not identify missing records or remind assigned attendants. No scheduled/background job was found. Existing date logic uses `Africa/Nairobi` even though farms already store a timezone. There is no paused batch state, no daily-record draft/submission state, and no explicit completeness definition beyond whether a row exists.

**Recommended V1:** treat a valid persisted daily-record row as “submitted”; monitor only active farms’ `running` batches, from their placement date through the farm-local current date; determine overdue status using a configurable farm-local deadline; notify currently assigned attendants in-app with idempotent reminder stages; resolve the reminder when the matching daily record is inserted; and provide farm-scoped manager/owner completion views. Keep a durable expectation/reminder ledger for history and duplicate prevention. Closed batches stop generating expectations and reminders. A closed batch’s final-day handling should be explicitly decided before implementation.

## 2. Existing implementation findings

### Daily records

- `public.daily_records` stores `farm_id`, `batch_id`, `record_date` (SQL `date`), operational values, `created_by`, and timestamps. The composite foreign key `(farm_id, batch_id)` references a batch in the same farm, preventing a record from linking one farm to another farm’s batch. See `supabase/migrations/202611210001_initial_schema.sql:168-188`.
- `unique (batch_id, record_date)` enforces one row for a batch on a calendar date. Concurrent duplicate insertions are rejected by the database; `/api/daily-records` maps unique violation `23505` to HTTP 409. See the migration above and `src/app/api/daily-records/route.ts:90-132`.
- The API validates ISO calendar dates and numeric/text constraints. Numeric operational fields default to zero; temperature, litter, initials, and remarks can be omitted. A row’s existence currently means saved; there is no `draft`, `incomplete`, or `submitted` state and no field-level completeness status. See `src/lib/validation/daily-records.ts`.
- The daily form submits immediately. When a record already exists for the selected batch/date, users with `production.record` permission can update it through the generic resource endpoint; the UI reports that the update was audit logged. The generic editable-resource map permits daily-record fields to be changed. See `src/components/flockledger-app.tsx:1135-1195` and `src/lib/api/editable-records.ts:39-55`.
- Database update triggers refresh `updated_at`; an audit trigger records insert, update, and delete old/new row data. Closed-batch triggers prevent insertion/update/deletion against closed batches. See `supabase/migrations/202611210001_initial_schema.sql:369-410, 766-805`.
- `record_date` is a date-only value, not a timestamp. The UI initializes daily dates using `todayInNairobi()`; dashboard SQL also hard-codes `Africa/Nairobi`. Farms have a `timezone` column defaulted to that zone, but current daily calculations do not consistently read it. See `supabase/migrations/202611210001_initial_schema.sql:31-38`, `src/components/flockledger-app.tsx:656, 781`, and `supabase/migrations/202611280006_role_dashboards.sql:17`.
- The activity validation trigger rejects dates before batch placement. Date ranges must therefore use the batch’s local calendar dates and must not generate an expected record before `date_placed`. The code reviewed does not establish an “incomplete row” concept.

### Batch lifecycle and expected batches

- `public.batches.status` has only `running` and `closed`; it has `date_placed` and `date_sold_out` with consistency checks. There is no `paused` state. See `supabase/migrations/202611210001_initial_schema.sql:144-165`.
- `running` is the current active-batch signal. Closed batches have a sold-out date, database guards make their records immutable, and current authorization rules disallow assignment to non-running batches. No separate completion/paused workflow was found.
- Recommended daily expectation eligibility: active farm, `status = 'running'`, and local date on/after `date_placed`. Do not create new expected records for closed batches. Historical missing days may remain visible as history but must not continue generating reminders after closure.
- Product decision required during implementation: whether the `date_sold_out`/closure date itself is an expected recording day. A conservative initial rule is to stop future reminders immediately on closure and preserve prior day status; do not silently mark historical days complete or erase their reminder history.

### Attendant assignments and managers

- `public.farm_batch_assignments` records farm, batch, user, assigning actor/time, and revocation actor/time. A partial unique index allows only one active assignment for a given farm/batch/user, while allowing multiple attendants on one batch. See `supabase/migrations/202611280004_batch_assignments_and_rbac_reads.sql:1-25`.
- An owner-only `replace_farm_batch_assignments` RPC verifies the user is an attendant and every batch is running and in the same farm. It revokes removed assignments and inserts new ones transactionally. Role change/removal triggers revoke assignments. This provides a source for “responsible attendants” and historical assignment provenance. See that migration’s functions and trigger around lines 80-167.
- Owners assign attendants to batches; managers have operational permissions (including `production.view` and `production.record`) but the reviewed assignment RPC is owner-only. Managers are associated with farm-wide operational oversight, not explicit batch assignment. See `supabase/migrations/202611280001_manager_permission_architecture.sql:28-55` and the assignment RPC above.
- Avoid copying assignment logic into a new API path. The monitor should resolve current active assignees from the existing assignment table and respect revocation; reminder history should keep recipient IDs even after revocation.

### Notifications and job processing

- `public.farm_notifications` supports `batch`, `daily`, `health`, `finance`, `inventory`, and `assignment` types, with title/message/href, `created_at`, and `read_at`. Unique `(farm_id, recipient_id, event_key)` prevents duplicate event insertion per recipient. RLS exposes notifications only to their recipient, who must remain a farm member. See `supabase/migrations/202611280009_role_notifications.sql:1-35`.
- Trigger functions generate in-app notifications for events. The daily-record-created trigger notifies owners/managers other than the actor; it does not notify attendants about a missing record. It is insert-triggered, so editing a record does not create a new “record submitted” notification. See the same migration around lines 110-139.
- `/api/notifications` lists up to 50 notifications for the authenticated recipient and farm and supports marking one/all read. `src/lib/notifications/use-notifications.ts` polls every 60 seconds and refreshes on focus; `src/components/notifications-page.tsx` renders read/unread entries. This is in-app delivery only. No email, SMS, or push provider was assumed.
- Repository search found no configured scheduler/cron/background worker for this feature. Existing database triggers are synchronous event handlers, not time-based processing. No deployment cron configuration was found in the reviewed source.
- Notification read state is not equivalent to reminder resolution. The reminder should remain open/overdue until the daily record is saved even if the recipient reads or dismisses the notification.

### Permissions, tenant isolation, and audit

- The API proxy authenticates protected `/api` paths; handlers also resolve the user through the Supabase server client. Authorization ultimately relies on user-scoped Supabase calls and PostgreSQL RLS/RPC checks.
- Owners and managers have farm-wide production permissions. Attendants have `batches.view.assigned`, `production.view`, and `production.record`. `has_farm_batch_access` returns access to all batches for broad viewers or only active assignments for assigned viewers. Daily-record select and mutation policies combine `production.view`/`production.record` with batch access. See `supabase/migrations/202611280003_remaining_role_permissions.sql:22-35` and `supabase/migrations/202611280004_batch_assignments_and_rbac_reads.sql:28-58, 196-220`.
- Daily insert policy allows owners/attendants or a member with `production.record`; later batch-scoped RLS also requires batch access for operational records. Managers’ permissions authorize normal farm-wide operational entry. No client-supplied role is sufficient to grant access.
- Platform administration is a separate role/surface. The platform dashboard RPC explicitly keeps tenant finance and clinical records out of platform-admin output. The proposed feature should not grant platform administrators cross-farm monitoring access absent a separately approved product requirement.
- Audit events are farm-scoped, generated by database triggers, and not directly writable/readable by authenticated clients. Audit history is retrieved through an authorized audit RPC and permission category. See `supabase/migrations/202611210001_initial_schema.sql:357-367, 706-730, 802-805` and `supabase/migrations/202611260010_phase1b_audit_access.sql`.

## 3. Existing functionality to reuse

1. `daily_records` plus its unique index as the authoritative submitted/not-submitted fact.
2. `batches.status`, `date_placed`, and `date_sold_out` to determine the eligible batch/date range.
3. `farms.timezone` as the authoritative timezone setting; default is `Africa/Nairobi`.
4. `farm_batch_assignments` and its revocation history to identify currently responsible attendants.
5. `has_farm_permission`, `has_farm_batch_access`, RLS, and authenticated user-scoped APIs for tenant and role enforcement.
6. `farm_notifications`, its `daily` type, recipient read state, polling hook, and UI list for in-app reminder delivery.
7. `audit_events` and the existing daily-record audit trigger for record submission and correction history.
8. Existing dashboard and daily-record views for manager/owner visibility, extended through a permission-checked endpoint or RPC rather than duplicating access rules in UI code.

## 4. Gaps and product choices

- No scheduler or overdue detection process exists.
- No configurable daily submission deadline or grace period exists.
- Date logic is hard-coded to Nairobi rather than the farm timezone, despite the farm timezone column.
- No durable expected-record/reminder entity exists. Notifications alone cannot reliably represent due, overdue, resolved, exempt, or repeated-reminder state.
- Current daily notifications announce a submitted record to management; assigned attendants are not reminded about missing entries.
- Daily records have no draft/incomplete/submitted states. For V1, define completion as a successfully persisted row; do not infer completeness from optional fields or zero-default values. If partial drafts are required, that is a separate workflow and schema change.
- No paused batch state exists. For V1, only `running` batches are expected. If temporary suspension is needed, introduce an explicit monitored-exemption/hold mechanism with audit history rather than inventing a new status in application code.
- Decide deadline defaults, escalation cadence, whether managers receive every reminder or only escalations, how long reminder history is retained, whether assigned attendants who are later revoked retain access to historical reminders, and how closure date is treated.

## 5. Proposed behavior and lifecycle

### Eligibility and completion

1. Use the farm’s configured IANA timezone and its local date, not server UTC date or browser timezone.
2. A batch/day is expected when the farm is active, the batch is `running`, the local date is at/after `date_placed`, and the day is not explicitly exempted under an approved future hold mechanism.
3. A saved daily record matching `(farm_id, batch_id, record_date)` marks that expectation submitted/resolved. Existing database uniqueness remains authoritative.
4. Until the deadline, show the expectation as due/pending; after deadline plus any grace period, show overdue and create reminder notifications. Use UTC instants for due times and local dates for record keys.
5. When a record is inserted, atomically resolve the expectation and prevent future reminder stages. Updating an existing record does not reopen a submitted expectation. Corrections remain separately audit logged.
6. Closing a batch stops all future expectations/reminders. Keep past expected dates and sent-reminder history for management review; clearly label whether the closing date is included based on the product decision above.

### Reminder recipients and escalation

- Initial reminder: all current active attendants assigned to the specific batch, deduplicated if a person has multiple assignments/roles.
- Operational oversight: managers see the farm-wide completion/overdue queue. Consider notifying managers only at escalation threshold or when there is no assigned attendant, to avoid sending every batch-level reminder to every manager.
- Owner visibility: farm-wide completion summary and reminder history; optional escalation can follow the manager rule.
- Do not send a reminder to the actor who just submitted the record as an exception; normal resolution should suppress outstanding later reminders.
- Do not notify platform administrators.

### Reminder idempotency and history

- Store durable expectation state per farm/batch/local-date, with a unique key on `(farm_id, batch_id, record_date)`.
- Store each reminder attempt per expectation, recipient, and reminder stage with a uniqueness constraint. Derive stable `farm_notifications.event_key` values from the expectation ID and stage so retries cannot duplicate in-app notices.
- Generate expectations/reminders idempotently in a transaction or database function that re-checks farm/batch status, assignment status, local due time, and record existence at send time.
- Keep notification read/unread independent from expectation status. Persist `sent_at`, reminder stage, recipient, and resolution timestamp/record ID so an audit can explain what happened.
- Decide a retention policy before implementation. Do not delete expectation/reminder rows while notifications or audit entries still reference them.

## 6. Proposed schema and backend changes

The exact migration should follow a test-first review and existing naming/RLS conventions. A minimal design is:

### Farm-level configuration

Add a farm-scoped daily monitoring settings row (or carefully extend an existing farm-settings model if one is established) containing `enabled`, local deadline time, grace interval, reminder cadence/stages, escalation configuration, and timestamps. Use `farms.timezone` as the single timezone source rather than storing a second uncoordinated timezone. Validate timezone identifiers and bounded deadline/cadence values server-side.

### Durable daily expectation and reminder ledger

Add a table for expected daily batch records, with at least: `id`, `farm_id`, `batch_id`, `record_date`, `due_at`, `status` (`due`, `overdue`, `submitted`, `closed`/`not_applicable`), `overdue_at`, `resolved_at`, `resolved_record_id`, and timestamps. Enforce same-farm batch foreign keys and unique `(farm_id, batch_id, record_date)`. Add indexes for farm/date/status and due work queues.

Add a reminder ledger with expectation ID, farm ID, recipient ID, reminder stage, notification ID or stable event key, and sent timestamp; enforce uniqueness per expectation/recipient/stage. Preserve rows on assignment revocation and batch closure.

### RLS, grants, and trusted job

- Enable RLS on new tables and revoke broad/public access by default.
- Authenticated reads must be farm- and batch-scoped through the existing permission/batch-access functions. Attendants may see only assigned batches; owners/managers may see all permitted farm batches. Restrict settings changes to the existing owner/manager authority explicitly selected by product policy.
- Do not allow browser clients to create or resolve expectations, choose recipients, send reminders, or set `status` directly.
- Implement the scheduled scan as a narrowly scoped server-side job or database function. If `SECURITY DEFINER` is used, pin `search_path`, validate all inputs, revoke `PUBLIC`/`anon`/`authenticated` execution, and grant only the intended service role. Avoid using a generic service-role client for ordinary tenant reads.
- The trusted worker must claim/recheck work atomically so concurrent retries cannot send duplicate notifications. Log job-run status, counts, and errors without exposing tenant data across farms.

### APIs and user interface

- Add an authenticated, farm-scoped read endpoint (or extend the authorized role-dashboard RPC) returning expected, submitted, due, and overdue counts plus per-batch status for the permitted date range. Bound pagination/range and avoid leaking batch IDs across farms.
- Add a management view to the existing daily-record workspace/dashboard: completion percentage, submitted/expected counts, overdue queue, attendant assignment, last record date, and links to the existing daily-log route. Keep owner and manager visibility farm-wide according to existing permissions.
- Add an attendant view for assigned batches only, showing today’s due/overdue state and a direct action to create the daily record.
- Reuse the Notifications page and `daily` notification type for reminders. Include batch/date in message content, with safe deep links to the relevant farm and daily entry. Notification read does not resolve the overdue item.
- Add a farm owner/manager settings UI for deadline/cadence only if configuration is included in V1; otherwise use a documented safe default with a later settings phase.
- No new email/SMS/push integration is proposed.

## 7. Role access matrix

| Capability | Attendant | Farm manager | Farm owner | Platform administrator |
|---|---|---|---|---|
| See expected-record status | Assigned batches only | All permitted batches in active farm | All farm batches | No tenant access by default |
| Create daily record | Assigned batches with `production.record` | Farm batches with `production.record` | Farm batches | No implicit access |
| Edit submitted daily record | Existing current UI/API permission behavior; confirm whether assignments should permit editing or only owners/managers before feature work | Existing `production.record` permission | Yes, per current RLS policy | No implicit access |
| Receive reminder | Yes, while actively assigned at send time | Prefer dashboard; escalation notification per policy | Summary and optional escalation | No |
| View reminder history | Own reminder notifications/status for assigned batches, if exposed | Farm-wide operational history | Farm-wide history | No implicit access |
| Configure deadline/reminder policy | No | Product decision; least privilege says owner only unless delegated | Yes | No tenant-level control |
| Manage attendant assignments | No | Current assignment RPC is owner-only | Yes | No |
| Resolve alert | Automatic when record row is persisted | Same | Same | No |

The role matrix must be backed by server-side permissions and RLS, not client-side menu visibility.

## 8. Edge cases and security considerations

- Farm local midnight and daylight-saving transitions: compute due instants from the farm IANA timezone and local date; test spring-forward/fall-back behavior. The current default Nairobi timezone has no routine DST, but the stored timezone can differ.
- Batch placed today or in the future: do not expect before placement; define whether same-day entry is due at the normal deadline or a special grace interval.
- Batch closure: stop future alerts immediately; preserve prior outcomes. Decide final-day expectation explicitly.
- No attendant assigned: show an unassigned overdue item to managers/owners; do not silently drop it or send to all farm members.
- Multiple attendants: one notification per active assigned recipient per stage; unique ledger keys prevent duplicates.
- Assignment added after an item is overdue: decide whether to send a catch-up reminder immediately. Revoked/role-changed attendants must receive no new reminders.
- Record inserted concurrently with a cron scan: re-check the unique daily-record row under transaction/locking before sending; resolving record insertion should win over an unsent reminder where practical.
- Retry, overlapping cron invocations, delayed jobs, and partial failures: use idempotent expectation/reminder writes and retry-safe event keys; do not mark a reminder sent until the notification insert succeeds.
- Farm suspended/deactivated: rely on current farm lifecycle authorization and define whether monitoring pauses; default is no new reminders while the farm is not active.
- Historical/backfilled records: mark matching expectation submitted even if the record arrives after deadline; preserve overdue and reminder timestamps for historical reporting rather than hiding the late submission.
- Completeness semantics: zero defaults may be real values; do not classify them as missing. V1 completeness should mean row exists and passes existing validation. Add a separate explicit draft/required-fields model only if product requires incomplete forms.
- RLS and service-role access: never accept caller-supplied farm, batch, user, or recipient IDs as sufficient authorization. Derive recipients from current assignment/membership records in trusted server/database code.
- Notification/event privacy: messages and links must be farm-scoped; verify read/update queries remain recipient- and farm-filtered. Stable event keys must not encode sensitive personal data.
- Timezone changes: define whether the farm’s current timezone retroactively changes historical expectation due times. Recommended: snapshot `due_at` when expectation is created; new expectations use the updated timezone.
- Retention and audit: retain a minimum period aligned with farm audit policy; do not conflate notification expiration with operational record deletion.

## 9. Testing strategy

Use an isolated Supabase/PostgreSQL-compatible test database with migrations applied; never point destructive setup scripts at production. Verify database state as well as API status.

### Schema and time calculations

- Unique expectation key prevents duplicate farm/batch/date expectations under concurrent scans.
- Same-farm foreign keys reject mismatched batch/farm IDs.
- Expected dates start at placement date and use the farm-local calendar date and configured deadline.
- Test before/after deadline, grace period, timezone offsets, daylight-saving boundaries, timezone changes, and late/backfilled record resolution.
- Only running batches and active farms are monitored; closed batches produce no future expectations/reminders.

### Authorization and tenant isolation

- Attendant sees/creates monitoring state only for actively assigned batches; cross-farm ID substitution reveals no records.
- Manager/owner see the permitted farm-wide completion state; unauthorized roles cannot see operational status or edit settings.
- Platform administrators cannot read tenant monitoring data unless a separate policy is deliberately approved.
- Denied requests leave expectation, reminder, notification, and daily-record rows unchanged.
- Check notification RLS and APIs against another recipient and another farm.

### Lifecycle, idempotency, and delivery

- Persisted daily record resolves one matching expectation; duplicate insert remains rejected by existing unique constraint; editing a record does not create duplicate submission notifications.
- Read notification remains unresolved until record submission; closure stops further reminders without erasing history.
- Repeated/overlapping job invocations create one notification per reminder stage and recipient; failed notification insertion is retriable.
- Assignment changes, revocations, role changes, no-assignee batches, multiple assignees, and late assignments follow the documented recipient rules.
- Validate job authentication, service-role grant boundaries, bounded work batches, safe retry, and secret redaction.

### UI and existing regressions

- Role-based views show only authorized batches; owner/manager summaries reconcile to direct database counts; attendant actions open the correct batch/date form.
- Verify empty, all-complete, partially overdue, closed-batch, unassigned, error, and loading states at desktop/mobile widths.
- Verify existing notification unread/mark-read behavior and existing daily-record create/update, audit, duplicate, and closed-batch behavior remain intact.
- Run focused unit tests, SQL/RLS integration tests, then the existing full suite in CI after implementation; this plan stage did not run or modify tests.

## 10. Ordered implementation plan

1. **Approve product semantics:** define V1 completion (recommended: persisted row), expected date range, closure-day rule, timezone policy, default deadline/grace, reminder cadence, manager escalation, missing-assignee handling, and retention.
2. **Design threat model and data contract:** define expectation state transitions and recipient policy; map every read/write to current role permissions and batch scoping.
3. **Add isolated integration tests first:** tenant fixtures for owner, manager, assigned attendant, unassigned attendant, unrelated farm user, and platform administrator; include DB-state assertions and scheduler idempotency.
4. **Create forward-only migration:** add settings/expectation/reminder ledger tables, constraints/indexes, RLS policies, least-privilege grants, and a secure resolution path. Do not rewrite historical migrations or mutate production data in planning stage.
5. **Implement farm-local date/deadline service:** use `farms.timezone`, validate IANA zones and deadlines, calculate UTC due instants, and define snapshot behavior for timezone changes.
6. **Implement trusted scheduled monitor:** choose the deployment scheduler after verifying actual hosting configuration; process bounded due work idempotently; recheck farm/batch/record/assignment state before notification writes; expose job metrics without tenant leakage.
7. **Integrate record resolution:** update expectation status atomically or via a safe trigger/RPC when a daily record is inserted; preserve audit and existing uniqueness semantics.
8. **Add permission-checked API/RPC and UI:** expose manager/owner completeness views and assigned-attendant queues; reuse existing dashboard/daily-record/notification patterns; do not make the browser authoritative.
9. **Deploy in stages:** migration and worker compatibility in staging, verify grant/RLS behavior, test cron overlap and retries, then deploy UI and enable monitoring by farm after an observation period.
10. **Operate and review:** monitor overdue counts, job lag/failures, duplicate suppression, and recipient delivery; review reminder volume with farm managers and tune cadence before broad enablement.

## 11. Relevant source map

| Area | Primary files |
|---|---|
| Daily table, batch fields, uniqueness, audit triggers | `supabase/migrations/202611210001_initial_schema.sql` |
| Daily create/list API | `src/app/api/daily-records/route.ts` |
| Daily validation | `src/lib/validation/daily-records.ts` |
| Daily form, edit lookup, Nairobi date initialization | `src/components/flockledger-app.tsx` |
| Editable daily record fields | `src/lib/api/editable-records.ts` |
| Batch assignments and access predicates | `supabase/migrations/202611280004_batch_assignments_and_rbac_reads.sql` |
| Role permissions and manager permissions | `supabase/migrations/202611280001_manager_permission_architecture.sql`, `supabase/migrations/202611280003_remaining_role_permissions.sql` |
| Daily record/batch/RLS policies | `supabase/migrations/202611280001_manager_permission_architecture.sql`, `supabase/migrations/202611280004_batch_assignments_and_rbac_reads.sql` |
| Notification schema, dedupe, triggers | `supabase/migrations/202611280009_role_notifications.sql` |
| Notification API and polling | `src/app/api/notifications/route.ts`, `src/lib/notifications/use-notifications.ts`, `src/components/notifications-page.tsx` |
| Role dashboards and existing Nairobi date calculations | `supabase/migrations/202611280006_role_dashboards.sql` |
| Farm audit query authorization | `supabase/migrations/202611260010_phase1b_audit_access.sql` |

## 12. Assessment

The feature can fit the existing architecture without replacing the daily log or notification system. The main implementation work is a trusted, idempotent time-based monitor plus durable per-day expectation/reminder state and farm-local deadline handling. Existing RLS, role permissions, batch assignment history, uniqueness constraints, notification recipient isolation, and audit triggers provide strong reusable foundations.

Before implementation, resolve the deadline/timezone and closure-day product rules and confirm the production scheduler available in the deployment. No implementation, migration, policy, test, or production-data change was made as part of this planning stage.
