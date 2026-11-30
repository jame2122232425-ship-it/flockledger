# FlockLedger — Current Product and Functional Overview

**Prepared for:** External product and business consultation  
**Current-state reference date:** 28 November 2026  
**Purpose:** Describe what a user can currently do in FlockLedger, distinguish usable workflows from partial or unavailable ones, and give a consultant a reliable product briefing.

## Scope and evidence note

This overview is based on the current user-facing application flows, role-specific navigation and dashboards, farm forms and records, the configured role permissions, and the project’s product and deployment notes. No customer account, live farm dataset, or production deployment was authenticated during this inspection. Therefore, the report describes the product capabilities evidenced by the application and does not claim that external email delivery, production hosting, or any particular customer data is currently operating.

Marketing copy describes several planned or broader capabilities—such as weekly weighing, expense tagging, and batch closeout reports—that do not have corresponding complete user workflows in the current app. Those claims are identified as unavailable or incomplete below.

## 1. Product overview

FlockLedger is a poultry-farm record and operations workspace. It is intended to replace scattered paper logs and give farm owners and staff a shared view of flock activity, daily losses, feed and water use, sales, inventory, and selected health and financial information.

The product currently supports two poultry batch types: **Broiler** and **Kienyeji**. A user account can be associated with more than one farm and can switch between farms. Access and the information shown depend on the user’s role in the selected farm. The product uses Kenyan shillings (KES) and East Africa/Nairobi time conventions in its farm workflows.

Its strongest present-day workflows are:

- Recording batches and reviewing their flock performance.
- Entering daily house records for assigned or authorized flocks.
- Recording sales, customer payments, and receipts.
- Tracking catalogued stock, lots, balances, expiry, and movements.
- Giving staff role-based access and assigning individual batches to attendants.
- Reviewing role-specific dashboards, notifications, and selected audit history.
- Registering a farm directly after email verification and receiving the Owner role immediately.

It is best understood today as an operational record-keeping product with useful role controls and several connected workflows, rather than a complete farm ERP or accounting package. Several supporting records and calculations exist, but their data-entry screens are missing. In particular, routine expenses, weekly weights, clinical treatment and vaccination entry, and batch closeout cannot all be completed end to end from the normal user interface.

**Current versus intended:** the implemented product includes the modules and workflows in this report. Public product copy and older planning materials also describe broader capabilities, but those statements are not proof of current availability. Subscription billing and checkout are dormant; dedicated reports, purchasing, asset management, and several operational record forms are not available through the normal farm navigation.

## 2. User roles and access

The role names below are present in the current product. A person may have different roles on different farms. Farm owners can grant a limited set of extra permissions to a manager. Database-enforced access rules are stronger evidence than a visible button; a visible navigation entry alone does not guarantee a usable screen.

| Role | Typical purpose and landing view | Current access and actions | Main limits / qualifications |
|---|---|---|---|
| **Platform Administrator** | Platform control centre with farm and onboarding totals, applications, and governance activity. | Reviews farm lifecycle and governance activity and exports platform audit events. New farm registration is self-service and does not require platform review; application review controls remain only for legacy governance. | Platform administration is separated from farm operations. The platform dashboard explicitly excludes tenant operational data. No general user-account administration, staff management across farms, or farm operational record editing is exposed in the reviewed screen. |
| **Farm Owner** | Farm-wide dashboard covering flock, financial, stock, and alert summaries. | Full farm role permissions: batches, daily records, sales and payments, financial summaries, inventory, team invitations and role management, manager permission delegation, attendant batch assignments, notifications, and full audit categories. Can register a farm directly after email verification, receives the Owner role immediately, and can manage more than one owned farm. | A newly registered farm becomes active as soon as its verified user completes registration. A farm must retain at least one owner. Some modules such as expenses, weights, clinical treatments, and batch closure still lack complete user-facing workflows. |
| **Farm Manager** | Operational dashboard focused on active flocks, today’s losses and feed, action queue, sales count, staff, and stock/health tasks. | Can manage production and batches, record daily operations, coordinate health incidents, view operational sales activity, create sales, and manage inventory. Can view the team. An owner can delegate a limited set of capabilities such as staff invitations, eligible role assignment, stock-adjustment approval, and report export. | Does not receive financial amounts/payment history by default. Cannot promote someone to owner or manager, remove farm members, change owner access, or assign batches (assignment is owner-only). Has an operational/inventory audit permission in the role rules, but the current audit screen does not provide those categories to managers, so that permission currently leads to a restricted screen. |
| **Accountant** | Finance dashboard with sales revenue, receipts, outstanding balances, expenses, cashbook balance, and pending correction counts. | Can view financial sales and payment history, record sales and payments, view batches, review financial audit history, and use financial summaries. Sales and payment receipts can be downloaded or printed where allowed. | Cannot manage the flock, inventory, or team by default. A direct expense-entry/cashbook screen and financial-correction interface were not found, so dashboard expense/correction totals cannot necessarily be maintained through the standard UI. |
| **Poultry Attendant** | “Today’s flock care” dashboard showing assigned batches, birds under care, today’s mortality and feed use, and a daily checklist. | Can view batches assigned to them, record daily production activity for authorized batches, and report a health incident. The daily form includes deaths, culls, feed given/left, water, temperature, litter, initials, and notes. | Cannot create farms, create or close batches, manage staff, access finance, or see unassigned batches by default. Cannot edit a daily record after submission through the normal app; owner/manager edits are the supported correction path. The assignment and batch restrictions are intended to scope work to each attendant’s assigned flocks. |
| **Veterinarian** | Health dashboard with monitored batches, active incidents, vaccination/treatment due indicators, and biosecurity summaries. | Can view batches and health information, create and manage clinical health records according to role permissions, and review incident information. | The current Health page provides a health-incident reporting form, not a full vaccination/treatment/post-mortem entry workflow. Clinical-record permissions and dashboard summaries therefore exceed the complete data-entry workflow visible in the app. No direct financial, inventory-management, or team administration access by default. |
| **Inventory Officer** | Stock-control dashboard with item counts, low/out-of-stock counts, expiry risk, movements, and pending requests. | Can view inventory, create inventory items, record stock movements, and submit adjustment requests. The current role configuration also grants inventory management, so the officer can perform direct inventory-management actions in addition to requests. | Approval of a submitted adjustment is restricted to owners or managers with the relevant delegated permission. No purchasing or supplier-order workflow is provided. The role has report permissions in its access rules, but there is no dedicated report centre or general inventory export screen in the reviewed navigation. |

**Role and permission gaps:** the manager audit mismatch is confirmed in the current screen logic. Some roles also have report or clinical permissions that are not paired with a complete, discoverable form or report workflow. Users may therefore have a permission on paper without a practical screen to exercise it. Delegated manager permissions are limited; managers cannot grant further permissions to managers or elevate staff into owner/manager roles.

## 3. Feature and module catalogue

Status labels refer to the normal user-facing application: **Functional** means a user-facing workflow is present; **Partial** means only part of the workflow is exposed, or the feature is mostly represented by summaries/supporting records; **Unavailable in the normal UI** means no complete usable module was found. Supporting capabilities without a user-facing workflow are not counted as a complete feature.

### A. Farm management — Partial

- A person with a verified email and no farm membership can register a farm workspace directly. The form collects a farm name and opening cash balance in KES; the same transaction activates the farm and assigns the registrant the Owner role. Existing farm owners can add another farm.
- Existing applications awaiting review were activated as owner workspaces when the approval requirement was postponed. New registrations no longer create pending applications.
- Users with multiple farm memberships can switch farms. The selected farm controls which records, dashboard, and permissions are used.
- Owners can invite staff and manage farm membership. Staff roles include manager, attendant, accountant, veterinarian, and inventory officer. Individual batch access can be assigned to each attendant.
- Farm status is shown to members. Suspended or otherwise inactive farms are read-only or prevented from recording, depending on status.
- **Not available:** an owner-facing farm profile/settings page for editing the farm name, currency, timezone, or other configuration. Houses are not maintained as a farm-wide structure catalogue; house names are optional free text on batch records and some stock movement details. No stand-alone poultry-house setup, capacity, or equipment register was found.

### B. Dashboards — Functional, with data-dependent and role-specific limits

Dashboards show configurable KPIs, action summaries, alerts, charts, and selected record tables. They are designed to show operational information relevant to the signed-in role. Empty charts and tables are expected when there is not enough recorded activity; no static demo values were identified in the dashboard configuration. The live contents of a particular farm were not verified.

| Role dashboard | Main information shown |
|---|---|
| Owner | Live birds, active batches, recorded revenue, expenses, mortality, outstanding customer balances, feed on hand; batch mortality, cashflow, and livability charts; batch, inventory, health, and workforce summaries. |
| Manager | Active batches, estimated live birds, today’s losses, feed consumed today, action queue, sales count; batch mortality, feed-by-batch, and sales-activity charts; batch performance, sales, staff activity, and operational correction summaries. Financial amounts are restricted by default. |
| Accountant | Sales revenue, payments received, outstanding balances, expenses, cashbook balance, pending correction counts; revenue/expense charts, payment history, and financial audit summaries. |
| Attendant | Assigned batches, birds under care, today’s mortality and feed use; daily mortality/feed charts, assigned-batch checklist, and recent submissions. |
| Veterinarian | Monitored batches, active incidents, vaccinations and treatments due, biosecurity visits; incident and health-record charts/tables. Some indicators depend on clinical data that lacks a complete UI entry flow. |
| Inventory Officer | Item count, low/out-of-stock items, expiring medicines, recent movements, pending requests; stock trends and category summaries, low-stock and expiry lists, movements, and adjustment requests. |
| Platform Administrator | Registered, active, and suspended farms, any legacy pending applications, registered users, recent governance events; farms-by-status and lifecycle/governance summaries. New registrations are self-service. Tenant operational records are excluded. |

Dashboards include quick links/actions and show loading/error states. A “recent activity” or alert summary should be treated as a dashboard aid, not a substitute for a full searchable report. Some alerts route users to relevant pages. Role dashboard data and actual records depend on what the farm has entered.

### C. Batch management — Partial

- Authorized users can create a Broiler or Kienyeji batch with placement date, birds ordered and received, optional house, rearing system, source/supplier, and a generated batch identifier.
- Users can filter batches by all, active/running, or closed and open a detail view.
- Batch details include placement and closure dates, house, rearing system, source/strain where recorded, population, age, deaths, culls, mortality, livability, birds sold, weight sold, average sold weight, feed consumed, FCR, and EPEF. Finance-authorized users also see revenue, payments, outstanding balance, costs, and profit figures.
- Owner/manager permissions support batch maintenance and closure at the rules level, but the reviewed batch page has no clear close-batch action or complete closeout workflow. Batch metadata editing is also not exposed from the current list/detail screen. Treat closure and complete closeout as unavailable through the normal UI until demonstrated.

### D. Daily poultry records — Functional for the visible fields

Users with production-record permission can create a daily record for a batch and date. The form captures deaths, culls, feed given, feed left over, water, minimum/maximum temperature, litter condition, recorder initials, and observations. Feed used is calculated as feed given minus feed left over, never below zero. Records are unique per batch/date; existing entries can be updated by owners/managers, with changes audited. Attendant data access is limited to assigned batches.

The daily-record list supports paginated history and a detail view. **Humidity is not in the visible daily form.** Vaccinations, treatments, maintenance, labour, and other specialist activities are separate from this form. The “daily activities” screen should not be interpreted as a complete log of every farm operation.

### E. Production and growth monitoring — Partial

Batch lists/details and role dashboards calculate or display live-bird estimates, mortality, livability, feed use, FCR, EPEF, sale weights, and other performance summaries where the necessary records exist. Weekly weight records and brooding observations have supporting product data pathways and can inform some reporting.

However, no weekly weighing form or growth-entry page was found in the normal navigation. Users therefore cannot reliably start and maintain a complete weight-sampling programme through the standard UI. Average weight and FCR may be absent or incomplete when sample weights and sales output have not been recorded. Humidity and chick-behaviour brooding logs are not exposed as a normal farm page.

### F. Feed management — Partial

- Daily records capture feed given and feed left for a batch; the consumed quantity is derived.
- Inventory can contain feed items, stock balances, receipts/issues, supplier and invoice notes, movement dates, and optional destination/house details.
- Dashboards can summarize feed use by batch and feed stock on hand.
- **Not available as a complete workflow:** purchasing/procurement, supplier orders, purchase approvals, a dedicated feed-delivery screen, feed planning/rations, or a strongly linked issue-to-batch workflow. Daily consumption and store balance are separate records, and a movement destination is not a full batch allocation process.

### G. Veterinary and health management — Partial

- Users with incident-report permission can submit an incident date, related batch or farm-wide designation, summary, observed signs, birds affected, and immediate action/coordination notes.
- Veterinarian dashboards provide incident, clinical-record, vaccination/treatment-due, and biosecurity summaries when the corresponding records exist.
- Inventory supports medicine/vaccine item categories, lot numbers, and expiry tracking. Medicine/vaccine stock issues require a lot and expired lots cannot be issued.
- A sale is blocked when an existing treatment record makes its sale date fall within the withdrawal period. Changing a treatment record in a way that would put an existing sale inside the withdrawal period is also restricted.
- **Incomplete:** the current Health page is an incident-reporting page, not a complete clinical record book. No ordinary UI form was found to record vaccination, medicine treatment, dose, duration, withdrawal days, post-mortem, or veterinary follow-up. Therefore safe-sale controls may exist but depend on treatment data being entered through a supported pathway that is not readily available to normal users.

### H. Sales and revenue — Functional for sale and payment transactions

Authorized users can record a sale against a running batch, with sale date, buyer, number of birds, total live weight, price basis (per bird or per kilogram), price, optional initial amount received, receipt reference, and notes. Sale creation can automatically record an initial payment and corresponding cashbook income. Users with payment permission can add later dated payments and references.

The revenue ledger supports date range, batch, payment-status, and buyer search filters, with paginated results and filtered totals. Sale and payment detail views show recorded timestamps in East Africa Time; authorized users can download or print PDF receipts. Customer balances are calculated from recorded sale and payment activity. Managers can record operational sales but do not see price, payment, and balance amounts by default. Accountants have finance visibility and payment access; sale creation and payment entry are separately controlled.

**Limits:** no customer directory or credit terms/collections workflow; a buyer is entered as text. No refund screen or general financial reconciliation screen was found. Closed-batch adjustment rows can appear in the ledger, but the correction workflow is not exposed as a normal user form.

### I. Financial management — Partial

Financial summaries include recorded sales, payments received, outstanding balances, cashbook balance, and expenses where the relevant records exist. Farm onboarding captures an opening cash balance. Sale payments are linked to cashbook income. Batch details and owner/finance dashboards can show cost/profit summaries from recorded financial activity.

**Missing from the normal UI:** a cashbook page for manually entering general income/expenses; an expense form with categories, receipts, or batch allocation; an accounting-period close/reconciliation workflow; and a user-facing financial-correction request/approval workflow. Although financial correction capabilities and expense data are represented in supporting rules/summaries, users cannot depend on the current UI to complete those tasks. Profit figures can therefore be incomplete if cost and expense records are missing.

### J. Inventory management — Functional for stock items and movements

The inventory page supports items across feed, medicines/vaccines, vitamins/supplements, disinfectants/cleaning, equipment/tools, and packaging/miscellaneous categories. Item information can include unit, SKU, reorder/minimum-stock levels, supplier, description, storage instructions, manufacturer, active status, and lot/expiry details.

The page shows on-hand balances, the next expiry date, stock status, recent movements, and adjustment requests. Users can filter stock by healthy, low, out-of-stock, expired, and expiring-soon states. Movement types include receipt, issue, return, damaged, expired disposal, and approved adjustment. Medicine/vaccine movement requires lot/expiry information where appropriate; expired lots cannot be issued.

Some roles can record movements directly; a controlled request-and-decision path also exists for stock usage/receipts. Owners approve, and managers can approve only when the relevant permission is delegated. Inventory is not a purchase-order system and does not provide supplier procurement, valuation/accounting, or a dedicated downloadable inventory report. The user-facing movement history is a recent list rather than a full reporting suite.

### K. Assets and equipment — Unavailable in the normal UI

The product has supporting asset-record capability, and “equipment/tools” is an inventory category. No asset register, asset purchase form, maintenance schedule by asset, depreciation, or asset report was found in the farm navigation. Inventory equipment quantities should not be mistaken for a complete fixed-asset management module.

### L. Reports and analytics — Partial

Role dashboards provide live summary KPIs, data-driven charts, tables, and alerts. Batch details expose production performance. The audit page provides date/category filtering and CSV export for the user’s permitted audit scope. The platform administration page offers CSV export for platform governance events. Sale/payment PDFs can be printed or downloaded.

There is no general reports centre, report builder, scheduled report, or broad export of daily production, weights, inventory balances, or financial statements. Report-export permissions shown for some roles do not correspond to a dedicated general-purpose report area. Dashboard cards and tables are useful operational summaries but do not replace complete, filterable reports.

### M. Employee management — Functional for core membership tasks; partial for workforce administration

Owners can create staff access by entering a person’s name, email, role, and temporary password. The application returns a setup link and temporary password for secure delivery. The link expires after seven days; the new staff member must set a new password. Owners can change staff roles, remove a farm membership, delegate limited manager permissions, and assign active batches individually to attendants. Managers may invite or assign eligible roles only if the owner delegates the corresponding permission.

The team view shows members, roles, join dates/identifiers, pending invitations, and manager permissions. It does not provide a full HR profile, employee status/suspension workflow, payroll screen, staff attendance interface, or comprehensive staff activity report. Removing someone removes farm membership; it should not be described as managing that person’s platform-wide account.

### N. Audit and activity history — Partial, with an access mismatch

The audit page supports category/date filtering, event details, pagination, and CSV export within the current user’s allowed audit categories. Owners have full operational, financial, and inventory categories. Accountants can review financial audit history. Managers have operational and inventory audit permissions in the role rules, but the current audit screen exposes only owner-wide categories or financial categories. Managers can reach the audit navigation entry yet see a restricted state. This should be corrected before describing manager audit history as usable.

Dashboards also show selected recent operational, financial, team, or inventory activity. These summaries are not a full event history. Platform governance events are maintained separately and can be exported by platform administrators. Inventory movement history provides a separate operational trace.

### O. Platform administration — Limited governance controls; not required for farm onboarding

Platform administrators can review farm lifecycle counts and governance activity and export platform audit events. New farms no longer wait for platform review; the existing approval controls are retained for legacy application records and lifecycle governance. The platform dashboard describes tenant operational data as excluded.

The reviewed screens do not provide general farm account editing, staff-role administration across all farms, customer-support tooling, monitoring/alert configuration, subscription management, or a broad user lifecycle console.

### P. Other features

- Email sign-up/sign-in, sign-out, password reset, and password update flows are present. Sign-up confirmation and password email delivery depend on the connected authentication provider’s settings; live delivery was not verified.
- Role-relevant farm notifications cover batch, daily, health, finance, inventory, and assignment events. Users can refresh, open an item, mark one read, or mark all read. The notification count is refreshed periodically and when the app regains focus. Actual event delivery in a customer farm was not exercised during this inspection.
- Public pages include the landing page, Guides, FAQ, About, Contact, Blog, Privacy, Terms, and Data Security pages. Legal page copy is identified in project notes as draft and needs review before publication.
- Pricing and subscription billing are dormant. The pricing route redirects to the landing page; no checkout, payment collection, or commercial billing workflow is available.

## 4. Actual user workflows

| Task | Current user path | State and practical limit |
|---|---|---|
| Register a farm | Sign up, confirm the email when required, sign in → enter farm name and opening cash balance → create farm. | Available. Creation activates the farm and assigns the signed-in user the Owner role in the same transaction. Existing owners can add farms. Email confirmation depends on auth settings. |
| Add an employee | Owner opens Manage your team → enters name, email, role, and temporary password → shares the generated setup link and temporary password securely → staff member opens link and chooses a new password. | Available for the supported staff roles. Link expiry is seven days. A manager can do this only when the owner has delegated staff invitation permission; managers cannot invite another manager. |
| Assign a batch to an attendant | Owner opens team controls → Manage batch assignments → selects one attendant → selects active batches for that attendant → saves. | Available. Assignment is individual; other attendants retain their own selections. |
| Create a batch | Owner or manager chooses New batch → selects Broiler/Kienyeji → enters placement date, birds received/ordered and optional house/rearing system/source → saves generated batch ID. | Available. There is no clear user-facing edit or closeout flow from the batch list/detail page. |
| Record daily activity | Authorized user opens Add daily record → selects a running batch and date → enters losses, feed, water, temperatures, litter, initials, and notes → saves. | Available for visible fields. Attendants work within assigned batch access. One record per batch/date; owners/managers can update existing records. No humidity field. |
| Record mortality | Enter deaths and culls in the daily activity form for that batch/date. | Available. Mortality is summarized in dashboards and batch performance. There is no separate mortality workflow. |
| Record feed consumption | Enter feed given and left in the daily form; consumption is derived. Store receipts/issues are recorded separately on Inventory. | Partially connected. Daily batch use and store stock are not a complete purchase-to-batch reconciliation. |
| Record vaccination or treatment | The current user-facing Health page supports incident reporting; the inventory page can track medicine/vaccine lots. | Cannot complete a normal clinical/vaccination/treatment entry workflow from the reviewed UI, despite supporting clinical permissions/records and some dashboard indicators. |
| Record a sale | Revenue → Record sale → select a running batch, date, buyer, bird count, weight, price basis/price, optional initial payment and receipt reference → save. | Available for authorized users. Managers can record sales but financial values are restricted from their view. Sales during a recorded treatment withdrawal window are blocked. |
| Receive a customer payment | Open a sale → payment history → record date, amount, optional reference → save; receipt can be viewed, downloaded, or printed. | Available to finance-authorized users. Payment totals update balances and cashbook income. |
| Record an expense | No general expense-entry form is available in the farm navigation. | Cannot complete through the normal UI. Expense summaries may appear where records are already present, but this inspection did not establish a user workflow to create them. |
| Receive or issue inventory | Inventory → create/select item → record movement type, date, quantity, supplier/invoice, lot/expiry where required, destination and notes. | Available to roles with inventory management. Stock cannot be issued from expired medicine lots. Some roles instead submit a request for approval. |
| Approve stock adjustment | Owner, or a manager with delegated inventory-adjust permission, reviews a request and approves or rejects it with a note. | Available in the inventory request area where the role has decision permission. |
| Generate a report | Review dashboards, filter sales/audit/stock lists, or export audit CSV; download/print a sale/payment receipt. | Partial. There is no general report builder or complete export centre. |
| Close a batch | A close action exists in supporting farm operations, but no close-batch control was found on the normal batch list or detail page. | Cannot be completed through the reviewed UI. A closed-batch adjustment/correction workflow is also not available as a full user-facing process. |

## 5. Dashboards and user experience

The farm workspace uses a desktop sidebar and top header with farm switching, role-based workspace navigation, notifications, and action buttons. On smaller screens, role-ordered mobile navigation and responsive forms/lists are provided. Tables often have corresponding mobile cards. The current design uses a green/neutral visual theme and cards for KPIs, detail, status, and alerts.

Common screens include Overview, Batches, Daily records, Health incidents, Inventory, Revenue, Audit history, Notifications, Team controls, and—in the owner workflow—Batch assignments. The exact navigation differs by role. The platform administrator has a separate Platform administration area.

Forms are present for batch creation, daily activity, staff setup, farm registration, sales, payments, inventory items/movements, inventory adjustment requests, and health incidents. Tables and list views support batch status filters, inventory status filters, sales date/batch/payment/buyer filters, audit category/date filters, and pagination in relevant areas. Search is available in the revenue ledger by buyer; this should not be generalized to every list.

The app includes charts on role dashboards, loading and error displays, empty states, notifications, and action links. PDF receipts are available for sales and payments; CSV exports are available for audit histories. No general printable flock report or end-of-batch report was found.

Pages that may look empty are often data-dependent. A farm with no records may see empty dashboard charts, no notifications, no daily history, or no stock. A notifications load failure has an explicit retry state. The underlying customer data and live deployment were not checked, so no claim is made that any specific user page is currently populated or broken.

## 6. What the system currently does well

- **Creates a shared farm record:** Owners and staff can work from a farm-scoped workspace rather than relying only on separate notebooks.
- **Makes daily flock reporting practical:** Deaths, culls, feed, water, temperature, litter, and notes fit into one batch/date form. Derived feed use and performance summaries reduce manual calculations.
- **Supports role-based operations:** Owners can assign attendants to specific batches and keep access separated by farm and role. Staff invitations require a setup step and password change.
- **Connects sales to payments:** Sale values, receipts, subsequent payments, and outstanding balances are tied together. Payment receipts can be produced for customer records.
- **Adds useful stock control:** Reorder levels, balances, lots, expiry dates, medicine issue checks, and stock movement history help staff identify replenishment and expiry concerns.
- **Highlights role-specific work:** Dashboards give users different operational or financial summaries instead of presenting every role with the same set of information.
- **Preserves accountability in key areas:** Audit history is available for owner and financial review; changes to existing daily records are audited; inventory movements and platform governance actions are traceable.
- **Supports direct farm onboarding:** Verified users can create an active workspace and become its owner; staff enter through owner-managed invitations.

## 7. Incomplete, missing, and unverified functionality

### Functional user-facing workflows

- Direct farm registration with immediate owner access.
- Farm switching and owner-managed team setup.
- Per-attendant active-batch assignment.
- Batch creation, batch list/detail, daily records, sales, payments, receipts, inventory items/movements, health incidents, notifications, and available audit pages.

### Partially functional

- Batch lifecycle and closeout: status and close data display, but no user-facing close action/report was found.
- Growth monitoring: summaries and FCR/EPEF use recorded data, but no standard weekly-weight entry form was found.
- Health: incident reporting and medicine stock controls exist, while clinical records and dashboard indicators are not matched by a complete clinical entry screen.
- Financial management: sales/payment summaries and opening balance are present, but general expense entry and reconciliation are missing from the normal UI.
- Feed management: daily consumption and inventory are separate partial workflows, not a complete procurement/issue/reconciliation chain.
- Reports: dashboards, audit CSV, and transaction receipts exist, but no broad report centre or general-purpose exports exist.
- Audit access: owner and accountant screens are visible for their categories; manager’s configured operational/inventory access does not currently translate to a usable audit screen.
- Inventory: practical item and movement control exists, but procurement and accounting/valuation reports do not.

### Unavailable in the normal UI

- Farm profile/settings editor, registered poultry-house catalogue, and house-level capacity/configuration.
- Weekly weight and growth sample entry; full humidity/brooding records.
- Vaccination, treatment, medicine administration, and post-mortem entry screens.
- General expenses/cashbook entry, expense allocation, and full correction/reconciliation interface.
- Batch close action, comprehensive closeout report, and exposed batch metadata editing.
- Supplier purchasing, purchase orders, feed planning, and asset register/maintenance-by-asset screens.
- General reports centre, scheduled reports, and broad operational/financial/inventory exports.
- Full HR status, payroll, and workforce management.
- Subscription checkout and billing.

### Requires further verification

- Production hosting, uptime, backups, disaster recovery, and live customer data.
- Email confirmation, password reset delivery, and staff setup messages under the actual authentication-provider configuration.
- Runtime behavior with each role on real customer farms, especially notification event delivery and the manager audit mismatch.
- Data completeness and accuracy behind farm-specific KPIs and profitability figures.
- Whether the described role data restrictions are configured identically in the live deployment as in the reviewed current product rules.

## 8. Product limitations

- **Operational coverage:** The current app handles several daily records well but does not yet provide an end-to-end farm workflow from purchase and brooding through growth, treatment, sale, expense, closeout, and reconciliation.
- **Data-entry gaps:** Important metrics such as growth and profitability depend on records that are not all enterable through a normal user screen. Missing source data can produce blank or incomplete summaries.
- **Financial coverage:** Sales and sale payments are stronger than expense accounting. Without an accessible expense workflow, cashbook and profit summaries may not represent the farm’s complete finances.
- **Health coverage:** Incident reporting is not a substitute for complete clinical/vaccination records. Withdrawal controls depend on treatment data being present.
- **Farm customization:** Only KES and the default Nairobi timezone are established in the reviewed experience. Farm settings and house structures are not configurable through an owner profile page. No multi-currency support is evidenced.
- **Permissions:** Roles are differentiated, but some permission grants are not paired with a usable UI (notably manager audit categories, report exports, and veterinary clinical records). Some staff tasks are owner-only, such as batch assignment and member removal.
- **Reporting:** Users mostly rely on dashboards, operational lists, and audit exports. There is no customizable report suite, scheduled delivery, or comprehensive data export.
- **Mobile operations:** Responsive layouts are present, but no offline/PWA workflow was evidenced. Farm work therefore depends on access to the hosted application and network connectivity; mobile performance in poor-connectivity farm settings was not verified.
- **Service readiness:** Repository notes describe a selected hosting/database direction but do not establish production availability, backup/recovery arrangements, or operational monitoring. A consultant should confirm these separately before a live-farm rollout.
- **Commercial readiness:** Subscription pricing/payment collection is dormant, and the legal pages are draft copy requiring review. These are launch limitations rather than active farm workflows.

## 9. Overall product assessment

### Classification: Functional MVP

FlockLedger is beyond a static prototype: it has multiple real farm workflows, role-specific access, per-attendant batch assignment, daily records, connected sales and payments, stock balances and movements, dashboards, notifications, and audit features. These are practical foundations for piloting with a poultry farm.

It does not yet meet the standard of an operational farm management system or production-ready commercial product. Several important tasks either have no user-facing form or are only partly represented by metrics and supporting records. Expense accounting, regular weight capture, clinical health logging, batch closeout, broader reporting, and live service readiness need further work or verification. The appropriate business description is therefore **Functional MVP, suitable for controlled evaluation and workflow validation**, not a complete replacement for a farm’s accounting, veterinary, or compliance processes.

## 10. Executive product summary

FlockLedger is a role-based poultry operations and record-keeping workspace for Broiler and Kienyeji farms. It serves owners, managers, accountants, attendants, veterinarians, inventory officers, and platform administrators. Its current user-facing modules cover self-service farm registration and switching, team access, batch assignment, batch creation and performance views, daily flock records, sales and payments, inventory, health incidents, dashboards, notifications, and selected audit histories.

The most usable capabilities today are daily flock recording, sales/payment tracking with receipts, inventory balance and movement control, role-specific summaries, and limiting attendants to individually assigned batches. Email verification gates self-service farm registration, the registrant becomes the farm owner immediately, and staff enter through owner-managed invitations.

The major gaps are normal-screen workflows for expenses, weight samples, vaccinations/treatments, batch closure, comprehensive reports, purchasing, and farm settings. As a result, dashboard growth and profit measures may be incomplete, and the product should not be presented as a full accounting or veterinary record system. The most realistic use today is to pilot self-service farm registration, shared daily poultry records, assigned attendant workflows, sale/payment records, inventory tracking, and role-based farm oversight while retaining complementary processes for the missing areas.
