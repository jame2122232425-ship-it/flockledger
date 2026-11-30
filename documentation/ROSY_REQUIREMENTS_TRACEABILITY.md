# Rosy requirements traceability

Statuses reflect source inspection and one local code change. **UNVERIFIED** means the workflow has not been executed against an isolated Supabase database in this task. The term COMPLETE is deliberately reserved; there are no requirements marked COMPLETE here without end-to-end verification.

| Ref | Requirement | Database / backend evidence | User workflow | Permissions / tests | Status |
| --- | --- | --- | --- | --- | --- |
| B1 | Batch register, population, placement, type, house, source and strain | `batches`; `/api/batches`; lifecycle RPC | Batch list/create/detail/close in farm app | Batch permissions and farm-scoped FK; integration unverified | PARTIAL |
| B2 | Rosy prefix, bird code, YYMM and monthly sequential ID | No farm naming settings or sequence table; current generator is random `BAT-` | ID shown read-only during batch creation | Existing ID uniqueness exists; concurrent Rosy sequence test absent | NOT IMPLEMENTED |
| B3 | Unique, never reused, immutable IDs and legacy compatibility | Unique `(farm_id,batch_code)`; batch edit endpoint limits metadata; no reuse ledger beyond existing row uniqueness | Existing codes remain in use | DB uniqueness and edit restrictions exist; sequence semantics unverified | PARTIAL |
| D1 | Daily mortality, culls, feed given/left, water and temperature | `daily_records`, validation, performance calculations | Daily record form and history | Role permission, attendant assignments and closed-batch protection; live test unverified | PARTIAL |
| D2 | Daily starting/ending count and operational notes | Some figures can be derived from placement/deaths/culls/sales; no equivalent full explicit user-entered count workflow confirmed | Daily form | Need end-to-end comparison with guide sheet | PARTIAL |
| P1 | Weekly weights, age, average and uniformity | `weight_records`, `/api/weights`; average is total/sample; uniformity is uniform count/sample | Weights tab | Age validated against placement; write permission; route integration unverified | PARTIAL |
| F1 | Feed deliveries with supplier, date, quantity, cost and reference | `feed_deliveries`; `/api/feed-deliveries` | Delivery endpoint exists; inventory movement form separately handles receipt | RLS and permissions exist; duplicate entry path must be controlled operationally | PARTIAL |
| F2 | Stock receipt, issue, return, damaged, expiry, adjustment | `inventory_items`, `stock_movements`, adjustment requests and transactional RPC | Inventory / Stock control page | `inventory.view/manage`; approval flow; database test unverified | PARTIAL |
| F3 | Daily biological consumption and batch association | `daily_records.feed_given_kg/feed_left_kg`; view uses `max(given-left,0)` | Daily record workflow | Daily permissions; calculation tests exist only if named tests are run | PARTIAL |
| F4 | Reconciled opening + receipts − issues + returns − losses/adjustments | Movement ledger supports movement categories; separate delivery endpoint can represent duplicate receipt if both paths used | No unified reconciliation/valuation report confirmed | Needs DB/RLS integration tests and reconciliation display | PARTIAL |
| F5 | Feed plan and actual-versus-estimate | Workbook only; no app planner found | None | No app permission/test | NOT IMPLEMENTED |
| F6 | Batch feed cost | Batch performance tracks feed consumption; no reliable feed issue valuation linked to batch confirmed | Dashboard/detail only | Avoid double counting; cost attribution incomplete | PARTIAL |
| BR1 | Brooding date/time, batch, repeated observations, humidity, behavior and action | `brooding_observations` with RLS; min/max migration `202611290002` applied to the configured hosted database and schema verified | Weights & brooding form/history; min/max source changes added, but form save/reload not smoke-tested | Existing brooding role policies; TypeScript and focused validation tests passed; database persistence confirmed by schema inspection | PARTIAL |
| BR2 | House catalog and house-specific history | Batch contains optional free-text house; no house table/catalog | Select batch, not registered house | Cross-farm house reference cannot be tested because catalog absent | NOT IMPLEMENTED |
| H1 | Vaccination product, date, lot, dose/route and responsible person | `health_records`; `/api/health-records` | Clinical history form | Clinical role permissions; isolated DB test unverified | PARTIAL |
| H2 | Treatment dates, duration, withdrawal, earliest sale | `health_records`; treatment requires withdrawal days; sale guard present | Clinical form plus sale recording | Must smoke-test block and expiry boundary | PARTIAL |
| H3 | Findings, suspected cause, action and veterinary consultation | Health record fields and incident coordination records | Clinical history and incident pages | Vet/owner role-based writes; outcome/manufacturer/confirmed diagnosis incomplete | PARTIAL |
| S1 | Batch sales, price, quantities, customer, payments, outstanding | Sales, payment, refund tables and APIs | Revenue page, payment history and receipts | Finance permissions and append-only RPCs; integration unverified | PARTIAL |
| FN1 | Cashbook income/expense, batch link and running data | `cash_entries`, idempotent RPC, cashbook page | Direct income/expense entry; sale payments auto-link | Financial permissions; UI lacks complete requested filter/category surface | PARTIAL |
| FN2 | Expense attachments and full configurable categories | No verified secure attachment workflow/configurable category administration | Not confirmed | Storage policy/workflow unverified | NOT IMPLEMENTED |
| FN3 | Complete profitability and allocated cost reporting | `batch_performance` includes revenue, batch cash out, profit, FCR and per-unit values | Dashboard/batch detail | Missing unallocated and non-cash costs; FCR definition ambiguity | PARTIAL |
| A1 | Asset register with class, location, condition, status and identifiers | `assets` has name, purchased date, cost, useful life, salvage and notes; API computes book value | Full usable register UI not confirmed | Asset permission in DB/API; workflow test unverified | PARTIAL |
| A2 | Maintenance, repairs and disposal history | Maintenance records endpoint/table; not linked as asset history; disposal absent | API-only/other operational surface | API workflow and role tests unverified | API ONLY |
| A3 | Feeder/drinker estimate | Workbook assumptions only | No app UI | No test | NOT IMPLEMENTED |
| R1 | Batch closeout metrics and immutable close history | Batch performance view and close endpoint; corrections are separate audited records | Close action and batch detail | Close permission; complete snapshot and report unverified | PARTIAL |
| R2 | Daily, batch, feed, health, inventory, sales, finance and asset reports | Dashboard and batch performance; audit CSV and receipts PDF | No full reports center confirmed | Report export permission is represented; per-report coverage unverified | PARTIAL |
| RM1 | Farm scoped houses and settings | Farms have KES/timezone; batch has free-text house | Farm selector and batch form | Membership RLS; house catalog absent | PARTIAL |
| N1 | Event notifications | Role notifications and in-app page | Notifications page | Role filtering; event tests not run in this task | PARTIAL |
| N2 | Scheduled operational reminders | No configurable scheduler found | No reminder setup | No scheduler test | NOT IMPLEMENTED |
| RB1 | Seven roles and role-aware menus | Role enum/permission architecture and navigation | Role dashboards and menus | No full seven-role acceptance run in this task | PARTIAL |
| RB2 | Farm isolation, assignment, finance/clinical boundaries | Farm-scoped queries, RLS, permission RPCs and batch assignments | UI/API/database layers | Cross-tenant and privilege tests still required | UNVERIFIED |
| UX1 | Responsive forms, errors, pagination and notifications | Shared patterns, pagination, client forms and role nav | Multiple modules | Individual page smoke test needed | PARTIAL |
| EX1 | Operational CSV/PDF exports | Audit CSV and sale/payment PDF receipt utilities | Audit export and receipt actions | Other report exports absent | PARTIAL |

## Reference mapping

- Batch naming rules: `Rosy_Poultry_Farm_Batch_Naming_Guide.pdf`.
- Record cadence, fields, workflows and calculations: `Poultry_Record_Keeping_Guide.pdf`.
- Workbook structure and formula expectations: `Poultry_Records_Workbook.xlsx`.
- Example figures are illustrative: `Poultry_Records_Workbook_EXAMPLE.xlsx`.
