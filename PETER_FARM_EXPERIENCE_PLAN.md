# Peter’s Farm Experience — Product Plan

**Status:** Prepared for review; implementation has not started.  
**Purpose:** Shape FlockLedger into a clear, credible poultry-farm experience for a client demonstration and a later Peter-specific customization, while preserving the existing platform.

## 1. Recommendation

Use FlockLedger’s existing farm, role, batch, daily record, sales/payment, inventory, dashboard, notification, and audit workflows as the demonstration foundation. Keep the client conversation grounded in what works now. Label unsupported workflows as planned improvements and show how they would fit into Peter’s record-keeping routine.

Do not load demonstration records into production. Prepare any demo data only in a separately identified, disposable staging environment after the plan is approved. Do not make a custom batch ID, weekly weighing form, vaccination form, expense screen, or closeout report appear functional until it is implemented and reviewed.

## 2. Peter’s operating model from his supplied documents

Peter’s materials describe a batch-led process with consistent IDs and named owners for records:

- The batch register is the master reference for all other records.
- Daily house counts, mortality, culls, feed, water, temperature, litter, observations, and initials are recorded by the attendant. The guide suggests a morning and evening round.
- Brooding observations include time, temperature, humidity, chick behaviour, and action. The guide calls for three to four checks per day during the first 14 days, then daily checks.
- Feed deliveries, stock issues, weekly stock checks, and use by batch/house are tracked separately from daily consumption.
- Weekly sample weights are recorded from day 7, using 5–10% of birds and at least 30 birds where flock size permits. Average, lightest/heaviest, target, and uniformity are compared.
- Vaccinations, treatments, medicine batch/expiry, dose, route, withdrawal time, and post-mortem findings are recorded per event.
- Sales record the batch, customer, bird count, live weight, price basis, amount received, balance, and receipt number.
- The cashbook records income and expenses by category and batch. Costs support batch profit calculations.
- At batch end, an owner/manager reviews a one-page closeout and compares performance with other batches.
- Rosy Poultry Farm’s preferred batch label is `RPF-BR-YYMM-NN` or `RPF-KJ-YYMM-NN`, with an optional house letter after the bird type. IDs are never reused or renamed.

These are Peter’s documented practices, not proof that every corresponding workflow exists in FlockLedger.

## 3. Current-product fit and known gaps

| Peter’s need | Current FlockLedger experience | Plan |
|---|---|---|
| Farm-specific batch register | Batch creation supports Broiler/Kienyeji, placement, received/ordered birds, optional house, rearing system, source, and generated `BAT-...` identifier. | Support a configurable naming rule per farm. Keep existing IDs stable and make new IDs unique. Do not hardcode `RPF` as the platform-wide prefix. |
| Daily attendant records | One daily record per batch/date captures deaths, culls, feed given/left, water, min/max temperature, litter, initials, and remarks. Attendant access is batch-assigned. | Keep the mobile entry flow short and clear. Confirm whether Peter wants the existing one-entry-per-day workflow or separate AM/PM entries. The current unique-per-day workflow cannot represent two independent records on one day. |
| Brooding | The daily form does not capture humidity, time-of-day checks, chick behaviour, or brooding action. | Add a distinct time-stamped brooding check workflow if Peter confirms that the 3–4 checks/day schedule is used. Keep it batch/house-linked and mobile-first. |
| Growth monitoring | Batch summaries can calculate performance from available records, but no weekly weight-entry screen is exposed. | Add sample size, total/average, lightest/heaviest, target, and uniformity entries. Show a clear “no weight sample yet” state until data exists. Validate target charts with Peter and the chick/feed supplier rather than using workbook defaults as veterinary or guaranteed targets. |
| Feed and batch tracking | Daily feed use and stock movements exist as separate workflows. Inventory movement destination is descriptive text, not an enforced batch selection or batch roll-up. | Add an optional batch/house selector for stock issues and returns; preserve farm-wide receipts. Explain the distinction between store issue and daily consumption so quantities are not counted twice. |
| Health | A health incident form exists. Full vaccination/treatment/post-mortem entry is not exposed as a normal user workflow, even though there are supporting records and withdrawal safeguards. | Add clinical event forms with medicine/vaccine details, lot/expiry, dose/route, duration, birds treated, withdrawal period, cost, and follow-up. Retain sale-withdrawal protections and show safe-sale dates only when valid treatment data exists. |
| Sales and payments | Sales and linked payments, balances, receipts, date/batch/status/buyer filters are available. | Demonstrate as-is. Keep role-specific price visibility and financial safeguards. Add customer directory only if Peter needs it; today the buyer is entered on each sale. |
| Cashbook and expenses | Opening balance and sale-payment income feed financial summaries, but no general expense/cashbook entry screen was found. | Add income/expense entries with category, receipt reference, optional batch allocation, and clear correction history. Do not imply current expense KPIs are complete when no expenses can be entered through the UI. |
| Batch closeout | Batch detail shows performance, but the current list/detail UI does not provide a complete close action and end-of-batch report. | Add a reviewed closeout workflow with a final date, reconciliation prompts, locked closed records, correction path, and printable/exportable summary. Preserve the existing closed-batch safeguards. |
| Inventory and medicines | Items, categories, reorder levels, stock balances, lots/expiry, movements, low-stock/expiry filters, and adjustment approvals are available. | Demonstrate as-is. Improve batch association and show lot/expiry plainly. Do not present inventory stock as proof that a vaccine/treatment was administered. |
| House/pen | House is optional text on batch; no farm-wide house register exists. | Keep optional text for the initial demo. Add a house catalogue only if Peter confirms multiple reusable houses, capacities, or house-level reporting are important. |
| Dashboards and reporting | Role dashboards show KPIs, charts, alert summaries, and tables. Audit CSV and sale/payment PDF receipts are available; there is no general reports centre. | Improve label clarity and missing-data states. Only show upcoming health items when actual scheduled records exist. Present dashboards as summaries, not as full farm reports. |
| Team responsibilities | Seven roles exist; owners can assign attendants to specific batches. | Demonstrate least-privilege roles and per-attendant assignments. Fix the manager audit screen so its current operational/inventory audit permissions lead to usable categories, without changing the underlying permission grants. |

## 4. Proposed client experience

### Farm overview

Use one clear overview with a compact set of current, explainable measures: active batches, estimated live birds, losses today, feed today, recorded sales, outstanding balances for authorized users, and stock alerts. Group additional indicators under Production, Finance, Health, and Stock rather than making every metric equally prominent.

For each value, identify its time period and meaning. When source data is absent or incomplete, show **Not recorded**, **No data yet**, or an equivalent explicit state instead of implying a true zero. In particular:

- Do not treat missing weights as a zero FCR.
- Do not treat the absence of an expense-entry workflow as evidence that the farm has no expenses.
- Do not show a vaccination due date unless a real schedule/record supports it.
- Keep financial amounts hidden from users without finance permission.

### Batch workspace

Make batch ID, poultry type, placement, initial population, current estimated population, age, status, mortality, and house easy to scan. Keep performance and finance details in separate groups so operational roles see the information they are allowed to view. Add the farm-specific ID rule only after Peter confirms the prefix, type codes, sequence rules, and optional house token.

### Daily entry

Make the current fields easy to complete with one hand on a phone: selected batch/date at the top, loss counts, feed/water, house conditions, notes, and a clear save action. Keep assigned-batch restrictions visible. Do not silently change one record/day into AM/PM records; confirm Peter’s preferred frequency first.

### Sales, stock, and people

Use existing sales/payment and inventory workflows for the demonstration. Make the batch link visible in each sale. For stock, clearly distinguish the store balance from batch consumption. Show staff role and assigned-batch responsibility in team workflows; avoid exposing financial data to operational-only roles.

## 5. Demonstration readiness work to approve

These are recommended first steps before the client meeting:

1. Prepare a clearly labeled, isolated demo environment with synthetic-only records and pre-created demo identities. Confirm it cannot write to production.
2. Fix the confirmed manager audit-screen mismatch by showing categories already granted to that manager. Do not expand grants.
3. Review role navigation so each link resolves to a usable screen and unavailable functions are not presented as working.
4. Use explicit empty/missing-data labels for weight, expenses, and upcoming health indicators.
5. Validate the demo scenario and dashboard totals against the synthetic source records.
6. Keep current generated batch IDs in the live demo. Explain the difference from Peter’s naming guide and present configurable IDs as a proposed enhancement.
7. Check the daily-entry form on a narrow mobile viewport and confirm batch selection, date, numeric entry, validation, and save feedback are easy to use.

No production deployment, production data change, hosted production migration, or role-permission change is included in this plan.

## 6. Suggested delivery phases

| Phase | Outcome | Included work |
|---|---|---|
| 0. Demonstration readiness | Honest, repeatable client demo | Isolated synthetic data, role walkthrough, manager audit UI alignment, missing-data labels, navigation check, mobile daily-form check. |
| 1. Peter-fit improvements | Existing workflows feel coherent for Peter | Configurable batch naming, role-oriented overview clarity, batch-linked inventory issue/return, mobile refinements. |
| 2. Missing core operating records | Complete Peter’s routine records | Weekly weights/growth, brooding checks, vaccination/treatment/post-mortem, and cashbook expenses. Confirm formulas and review rules with Peter before calculations are surfaced. |
| 3. Closeout and management reporting | Review and compare completed batches | Batch close process, closeout report, cost completeness warnings, reusable role-filtered farm reports and exports. |
| 4. Conditional farm-house features | House-level records where justified | Farm house register, capacity and reusable location selection only if Peter confirms that free-text house names are insufficient. |

## 7. Decisions to confirm with Peter

Before Peter-specific behavior is implemented, confirm:

- Is `RPF` the correct farm prefix? Are `BR` and `KJ` the final type codes?
- Does the optional house letter belong after the type (`RPF-BR-A-YYMM-NN`), and how should a batch across multiple houses be named?
- Should IDs use the placement month, and who resolves the next sequence if two people create batches at once?
- Does he want one daily record per day, or separate morning/evening entries? Which fields belong in each round?
- Does he use the guide’s 3–4 brooding checks/day for days 1–14? Which times and observations are required?
- Which feed/weight targets should be editable, and which supplier/strain guide is authoritative?
- Does stock issue need to be allocated to a batch, a house, or both? Is feed consumed recorded daily from the house or only at store issue?
- Which expense categories and approval roles does he actually use? Which costs must be assigned to a batch?
- What constitutes a completed batch closeout and who signs it?
- Does he need a house register, capacity tracking, and house-specific equipment counts?
- Which reports are needed for day-to-day decisions, lender/customer records, and statutory review?

## 8. Approval boundary

This document is the reviewable plan. The implementation and any data loading should begin only after Peter/the product owner approves the plan and confirms the decisions above that affect naming, record frequency, calculations, or permissions. The seven-role model, multi-farm isolation, onboarding approval, existing records, sales/payment history, inventory and audit history, and financial safeguards remain protected requirements.
