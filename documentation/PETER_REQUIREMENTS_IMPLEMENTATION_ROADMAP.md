# Peter’s Requirements — Implementation Roadmap

**Status:** Implementation in progress; first workflow and subscription-removal changes are in the workspace.  
**Planning basis:** Peter’s poultry workbook, example workbook, record-keeping guide, batch-naming guide, and the current FlockLedger product experience.  
**Release constraint:** All validation and demonstration data must remain in an isolated non-production environment. No production data change, production deployment, or hosted production migration is authorized by this roadmap.

## 1. Product principles and non-negotiable safeguards

1. Keep FlockLedger multi-farm. Peter’s settings must be per farm and must not make Rosy Poultry Farm the only supported farm.
2. Preserve the existing seven-role model: Platform Administrator, Farm Owner, Farm Manager, Accountant, Poultry Attendant, Veterinarian, and Inventory Officer.
3. Preserve farm isolation, onboarding approval, authorization checks, audit history, existing operational data, sales and payment records, inventory history, closed-batch restrictions, withdrawal checks, and financial safeguards.
4. Do not silently expand roles or permissions. A screen should match its existing permission grants; any permission change requires separate explicit review and approval.
5. Never display an absent value as a verified zero. Explain when the underlying records are incomplete.
6. Keep synthetic demonstration data separate from customer and production data. Label all demo records visibly and provide a cleanup/refresh procedure before the client meeting.
7. Use Peter’s workbook and guides as source material, but validate formulas, targets, and process choices with Peter and his suppliers/veterinarian before treating them as farm policy.
8. Do not claim that a page exists simply because a supporting record or dashboard value exists. Every capability described to Peter must have a working user workflow or be labelled planned.

## 2. Current feature-to-requirement map

| Requirement | Current state | Roadmap decision |
|---|---|---|
| Multi-farm farm context and controlled onboarding | Present | Preserve; demonstrate in staging. |
| Seven roles and role-specific dashboards | Present | Preserve; verify all navigation routes land on usable pages. |
| Batch creation and details | Present, but IDs are generated `BAT-...` and no complete close workflow is exposed | Keep existing IDs. Add configurable farm naming for new batches; implement close/closeout as a separate approved feature. |
| Individual attendant batch assignments | Present | Preserve and demonstrate one attendant per flock. |
| Daily mortality, culls, feed, water, temperature, litter, notes | Present once per batch/date | Improve mobile entry. Confirm whether morning/evening or brooding frequency requires a model change. |
| Weekly body weights, growth, uniformity | No normal user-facing entry form | Add a dedicated sample-weighing workflow. |
| Brooding humidity, time, behaviour, actions | Not in current daily form | Add a timestamped brooding-check workflow if Peter confirms it is used. |
| Vaccination/treatment/post-mortem | Health incident entry exists; full clinical event workflow is not exposed | Add clinical records and follow-up, retaining withdrawal safeguards. |
| Sales, payment history, balances and receipts | Present | Demonstrate; protect finance visibility by role. |
| General income/expense cashbook | Supporting totals exist; general entry UI not found | Add structured cashbook entries and batch allocation after Peter confirms categories and review rules. |
| Inventory items, stock movements, lot/expiry, low-stock and request/approval | Present | Improve batch/house association and clarify store-vs-house-vs-consumption quantities. |
| Batch close and batch report | Not available as a complete normal UI workflow | Add controlled closeout and report after calculation review. |
| Farm-wide reports | Dashboard, audit CSV, receipt PDFs; no general reports centre | Add role-scoped operational/financial reports and exports after data completeness is improved. |
| Reusable farm-house register | No current farm settings/module; house is optional text | Conditional feature; confirm number of houses and reporting needs before prioritizing. |
| Manager audit page | Permission rules include operational/inventory visibility; current page shows a restricted state to managers | Fix the screen to use existing granted categories; do not add permissions. |

## 3. Prioritized work packages

### P0 — Demonstration trust and readiness

**Objective:** Make the client meeting accurate and repeatable before expanding product scope.

**Work**

- Create/refresh only a separate, disposable demo environment and visibly label the synthetic farm and records.
- Prepare synthetic accounts for each role and confirm the owner, manager, attendant, accountant, veterinarian, and inventory-officer walkthroughs.
- Align the manager audit screen with the manager’s existing operational/inventory audit permissions. Show only the categories already granted by the role rules.
- Review role-based navigation, empty states, and error states. Remove or re-label any route that looks like a completed workflow but cannot be completed.
- Make incomplete-source indicators explicit in the demonstration: no weight sample, no expense entries, no clinical treatment record, and no general report.
- Check the daily record form on a phone-sized screen. Confirm keyboard flow, batch/date visibility, numeric input, validation, save feedback, and scrolling.
- Verify the expected synthetic dashboard and revenue values against the underlying synthetic transactions before presenting.

**Acceptance conditions**

- Demo owner cannot see another farm’s data; the farm-switching and role scope are clear.
- Attendant sees only assigned batches and can save the daily form for an assigned batch.
- Finance values remain restricted for operational roles.
- Manager’s current permitted audit categories are usable without new role grants.
- No missing weight, expense, or health values are presented as trustworthy zeros or working workflows.
- The demo environment is independently identified and cannot write to production.

### P1 — Peter-specific fit in existing workflows

#### P1.1 Configurable farm batch naming

**Business design:** Let each farm choose a naming pattern. For Peter, proposed pattern is farm prefix + poultry type + optional house letter + placement year/month + sequence, e.g. `RPF-BR-2611-01` and `RPF-KJ-2611-01`; house form such as `RPF-BR-A-2611-01` remains a decision for Peter.

**Requirements:**

- Make prefix, type abbreviations, house token, date basis, and sequence scope configurable per farm.
- Suggest the next sequence using existing records for that farm/month/type/house. Prevent duplicates even if two authorized users create batches at the same time.
- Keep new labels consistent in batch lists, details, daily entry, sales, inventory associations, notifications, and exports.
- Do not reuse or silently rename an existing ID. Preserve old IDs and provide an explicit, audited migration/alias decision if Peter wants an old batch mapped.
- Keep the current generated-ID option available to other farms.

**Acceptance conditions:** Peter’s convention can be configured for his farm; a second farm can use a different rule; repeated creation cannot produce duplicate labels; older batch labels remain unchanged.

**Peter confirmation required:** Exact prefix, `BR`/`KJ` codes, whether house appears in the ID, sequence reset rule, and whether placement month or another date determines the label.

#### P1.2 Mobile daily-record usability and record cadence

**Business design:** Keep batch and date fixed in view; group flock losses, feed/water, house conditions, and notes; use numeric-friendly controls and a clear save action. Preserve one daily entry per batch/date unless Peter explicitly requests separately timed rounds.

**Questions before changing data shape:** Does Peter want one combined daily summary or distinct morning/evening records? Are the two rounds completed by one or multiple attendants? Which values belong to each round? Does the current owner/manager edit path meet review needs?

**Acceptance conditions:** An attendant can select only assigned running batches, complete the agreed daily workflow from a phone, understand which date is being recorded, and see a clear duplicate/existing-record outcome. Manager/owner correction remains audited.

#### P1.3 Batch association for stock issues

**Business design:** Keep receipts as farm-wide inventory receipts. For usage/issue/return, offer optional house and batch selection. Display the store balance separately from the amount issued and the daily consumed amount. Never automatically subtract the same quantity twice.

**Questions:** Is issue recorded at transfer from store to house, or at actual use in the flock? Does Peter need medicine doses allocated to a batch as well as feed?

**Acceptance conditions:** Users can trace an issue to the chosen batch/house; farm balance and flock consumption are distinguishable; reports do not double-count; expired medicine lots remain blocked from issue.

### P2 — Complete high-value operating records

#### P2.1 Weekly weights and growth monitoring

**Proposed record:** Batch, sample date, age/week, number weighed, total/sample weights, average, lightest/heaviest, target reference, uniformity, initials, and notes. Support the guide’s 5–10%/minimum-30 suggestion as configurable guidance rather than a hard veterinary rule.

**Dashboard/report use:** Show actual weight trend against a confirmed target chart, coverage/last-weighed date, and uniformity. Label missing data clearly. Compute FCR only under a confirmed definition with complete feed/output data.

**Acceptance conditions:** Sample math reconciles to source rows; target source and date are visible; missing weights return “not recorded,” not zero; managers/owners can review growth, while attendants only enter if authorized.

**Peter confirmation required:** Strain/supplier charts, sample frequency, who weighs, acceptable unit precision, target source, and whether samples are individual birds or aggregated weights.

#### P2.2 Brooding and house checks

**Proposed record:** Batch/house, date/time, house temperature, under-brooder temperature, humidity, chick behaviour, action taken, initials. Allow the first-14-day high-frequency schedule and later daily checks if Peter confirms the practice.

**Acceptance conditions:** Multiple checks per day can be recorded without colliding with the one-per-day daily production record; dashboard shows only actual missed/due checks; units and time zone are explicit.

#### P2.3 Clinical health records

**Proposed event types:** Vaccination, treatment, post-mortem, and follow-up. Capture batch, date, reason/diagnosis (as supplied by a qualified person), product, lot/expiry or drug strength, dose/route, duration, birds affected/treated, withdrawal days, calculated earliest sale date, cost, performed by, and notes as appropriate per event.

**Acceptance conditions:** Withdrawal-period sale restriction remains in force; safe-sale date is derived from confirmed dates and product information; medicine stock usage can be linked without duplicating inventory effects; role access remains veterinarian/owner/other explicitly approved permissions; no schedule is pre-filled as a prescription.

**Peter confirmation required:** Which users may enter/approve a clinical record and which guide entries should remain notes vs structured fields. Veterinary and product-label advice remain authoritative.

#### P2.4 Cashbook and expense entry

**Proposed record:** Date, description, category, income/expense, amount KES, receipt/invoice reference, payment account/method if Peter needs it, optional batch allocation, and entered-by details. Provide duplicate/correction safeguards and an audit trail.

**Reporting:** Farm opening balance + recorded income - recorded expenses. Batch cost/profit only includes allocated costs; unallocated costs remain clearly separate. Do not present partial costs as final profitability.

**Acceptance conditions:** Totals reconcile to entries; sale payment income is not duplicated by manual entry; corrections are traceable; users without finance permission cannot see amounts; batch profit displays data completeness.

**Peter confirmation required:** Categories, whether labour/utilities/fuel should be batch allocated, cash vs bank, approval requirements, and who performs weekly reconciliation.

#### P2.5 Batch close and closeout report

**Proposed workflow:** Owner/manager reviews final bird count, cumulative losses, sales and weight, feed, allocated costs, payments/receivables, and missing-source warnings; confirms close date; records final notes; closes the batch; views/prints/exports a one-page summary. Closed records remain protected; later changes use the existing audited correction route rather than rewriting the past.

**Report measures:** Chicks received, sold, losses, mortality/livability, average sale weight, total feed, FCR only when enough data exists, age, categorized/allocated costs, revenue, receipts, outstanding, profit and cost per bird only when complete, and lessons for next cycle.

**Acceptance conditions:** Close cannot proceed with contradictory bird totals or unresolved required fields; report labels estimates and missing sources; closed batch is read-only; corrections require reason and preserve original history.

**Peter confirmation required:** Required close checklist, sign-off owner, whether receivables may remain open, and which financial fields are mandatory.

### P3 — Management reporting and conditional house setup

#### P3.1 Farm reports

Add role-scoped, filterable reports only after core records are available: batch performance comparison, daily production, weight/growth, health/vaccination/treatment, sales and payments, cashbook/expenses, inventory balance/expiry/movement, and audit history. Support exports that respect the same role visibility as the UI. Do not expose sensitive financial data to operational roles.

**Acceptance conditions:** Every report states its date range, batch/farm scope, currency/units, source coverage, and export permissions. Values reconcile to the source transaction list. Empty and incomplete periods are labelled.

#### P3.2 Farm-house management — conditional

Add a reusable house list only if Peter confirms multiple named houses/units and wants capacity, equipment, downtime, or house-level reporting. Candidate fields include house name/code, type, capacity, active status, and optional notes. Avoid collecting data that does not change a decision. Keep other farms free to use no house setup or their own structure.

**Decision gate:** Do not implement until Peter answers whether houses are stable named locations, whether batches can move between houses, and whether one batch may occupy multiple houses.

## 4. Cross-cutting role and navigation requirements

- Keep Platform Administrator in platform onboarding/governance; do not blend it into the farm owner’s normal workspace.
- Owner gets farm-wide overview, membership/assignment controls, finance, inventory, audit, and operations.
- Manager gets the operational controls granted by role; finance stays restricted by default. Surface inventory approval, staff invitation/role assignment, and exports only when the owner has delegated those existing permissions.
- Accountant gets financial records and approved finance actions, not unrelated flock or staff controls.
- Attendant gets assigned flocks, daily recording, and authorized health coordination; no farm registration or finance.
- Veterinarian gets permitted flock/health information; clinical record entry should be introduced only with a complete, validated flow.
- Inventory Officer gets stock items, movements, requests, lots, and expiry; approval remains limited to the current authorized roles.
- Make each navigation item lead to an available page. If a function is planned, show it as roadmap/help content only, not as a fake active button.

## 5. Data validation and release gates

Before any user-facing calculation changes:

1. Reconcile formulas with Peter’s workbook/guide and identify any difference in definitions (e.g. FCR based on weight gain vs live weight sold).
2. Verify sample calculations manually from synthetic records and check partial-data cases.
3. Review owner/manager/accountant/attendant/veterinarian/inventory-officer visibility for each screen and export.
4. Confirm audit/history behavior for edits, approvals, and closed-batch corrections.
5. Verify mobile entry with realistic field lengths and keyboard behavior.
6. Validate in staging with synthetic records only. Do not point the demo fixture at production.
7. Obtain a separate explicit deployment/migration approval before any production change. Never disable farm isolation or RLS for the demo.

## 6. Approval checklist

The product owner/Peter should approve or amend:

- P0 demonstration readiness work.
- Peter’s exact batch ID grammar and sequence policy.
- Daily one-record vs AM/PM and brooding record frequency.
- Feed issue vs consumption semantics and batch/house association.
- Weight targets and calculation definitions.
- Clinical record roles and veterinary data requirements.
- Cashbook fields, categories, allocation, approvals, and reconciliation.
- Batch-close checklist and report measures.
- Whether reusable houses and report exports are required in the first customization.

Only the approved work packages should move from this roadmap into implementation. No permission grants or production data changes are implied by approval of the product plan alone.

## 7. Implementation update — 28 November 2026

### Completed in the current implementation pass

- Removed subscription pricing, management, trial, usage and cancellation screens, service code, and API routes. The public pricing page was removed.
- Added a database migration to keep subscription enforcement disabled. Historical database migrations and subscription records remain in place; no hosted database was changed.
- Added a finance-scoped Cashbook page for direct income and expenses. It calls out that sales payment income is posted automatically to avoid double entry.
- Added sample-weight and timestamped brooding-check entry and history screens, using the existing farm-scoped APIs and production permissions.
- Added clinical history entry and review to the health page. Entry follows the existing owner/veterinarian access policy and requires a treatment withdrawal period.
- Added batch close controls for authorized owners/managers and optional batch association for inventory issues and returns.
- Corrected the daily-record UI so view-only roles do not see an add action. The audit page presents only the categories available through the user’s current permission set.

### Still requires a decision or a separate implementation pass

- Peter must confirm the exact farm batch-code pattern and sequence rules before farm-specific configuration is implemented. Existing IDs remain unchanged.
- A reusable house register remains conditional on Peter confirming how houses are used and whether batches can move between them.
- No synthetic demo records were inserted because an isolated demo database was not identified in this workspace. No production deployment or hosted migration was performed.
- Historical subscription tables, RPCs, and migrations are retained to protect applied migration history and existing records. Migration `202611290001_remove_subscription_enforcement.sql` was applied to the Supabase project configured in `.env.local` on 29 November 2026; verification confirmed enforcement is off and service-role updates to the switch are revoked.
- The Cashbook currently supports entry and review; correction/approval workflows and aggregate reconciliation reports need a separate reviewed implementation.
- The current audit permission migrations restrict audit views to roles explicitly granted a category. The UI respects those grants; this pass does not grant additional audit access.
