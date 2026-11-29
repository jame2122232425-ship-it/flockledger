# Peter’s Farm — Client Demonstration Script

**Status:** Draft for review; no demo records have been loaded.  
**Audience:** Peter and farm decision-makers  
**Target run time:** 25–35 minutes  
**Data policy:** All names, farm details, batches, prices, dates, and quantities below are fictional demonstration data. Use only in a disposable, clearly labelled non-production environment.

## 1. Demo goals

Show how FlockLedger can organize Peter’s existing batch-led records and responsibilities, using features that work in the current application. Be explicit where the current app differs from Peter’s workbook or guide. End with a short, prioritized plan for the missing workflows.

The demo is successful if Peter can see:

1. How farm approval and staff responsibilities work.
2. How a batch is created and used as the reference for operations.
3. How an attendant records daily activity for assigned batches.
4. How sales, partial payments, inventory balances, and alerts are reviewed.
5. What the current dashboard can and cannot tell him.
6. How the documented batch naming rule and missing records can be added without losing existing safeguards.

## 2. Safety and facilitator preparation

Do not run this script against production or any customer farm. Before the meeting:

- Provision a separate staging/demo environment and label the farm **DEMO — SYNTHETIC DATA** in the farm name or a clearly visible environment banner.
- Confirm the app URL, database, email provider, and credentials belong to that demo environment. Do not place passwords, invitation links, or access tokens in this document.
- Prepare a platform administrator session and a separate farm-owner session. Keep them in separate browser profiles so the role context is obvious.
- Confirm the demo owner has no existing farm memberships if you intend to demonstrate a new application. Submit and approve the application only in staging.
- Create the six farm-role accounts below with fictional `example.invalid` email addresses. Use the product’s supported setup flow where practical; keep temporary credentials outside this script and dispose of them after the demo.
- Load only the synthetic records in Section 3 after the plan is approved. Use the UI for actions presented as current workflows. If fixture preparation requires setup that normal users cannot do, label it as preloaded demonstration data and do not imply the user completed that workflow in the product.
- Verify the expected summary values in the staging dashboard before presenting. Do not alter financial calculations to force the desired totals.
- If invitation email or staff password setup is not configured in staging, explain that delivery needs environment setup. Do not promise the email workflow is live based on the presence of a button.

## 3. Synthetic farm and sample records

### Farm and demo actors

| Demo person/account | Product role | Demonstration responsibility |
|---|---|---|
| Peter Demo (`peter.owner@example.invalid`) | Farm Owner | Applies for the synthetic farm, invites staff, assigns batches, and reviews the owner dashboard. |
| Lydia Demo (`lydia.manager@example.invalid`) | Farm Manager | Reviews flock operations and the team’s daily workload. Financial amounts remain hidden by default. |
| Sam Demo (`sam.broiler@example.invalid`) | Poultry Attendant | Assigned to the Broiler batch only; enters its daily record. |
| Asha Demo (`asha.kienyeji@example.invalid`) | Poultry Attendant | Assigned to the Kienyeji batch only; enters its daily record. |
| Noah Demo (`noah.finance@example.invalid`) | Accountant | Reviews the sales ledger, payments, outstanding balance, and financial audit view. |
| Dr K. Demo (`vet.demo@example.invalid`) | Veterinarian | Reviews and reports a synthetic health observation. Do not present it as a diagnosis or treatment. |
| Ruth Demo (`ruth.stock@example.invalid`) | Inventory Officer | Reviews stock, expiry, and movement history; manages stock under the current role permissions. |
| Platform Demo Admin (`platform.admin@example.invalid`) | Platform Administrator | Reviews and approves the synthetic farm application in staging. |

These are fictional identities. The `example.invalid` addresses are placeholders, not real recipients. Do not reuse them as customer accounts.

### Farm and batch setup

| Record | Synthetic values |
|---|---|
| Farm application | `Rosy Poultry Farm - DEMO (Synthetic)`; opening cash balance KES 20,000; submit for approval in staging. |
| Broiler batch | 500 birds received; placement 12 Nov 2026; House A; rearing system Confined; source “Demo Hatchery”. |
| Kienyeji batch | 100 birds received; placement 20 Nov 2026; House B; rearing system Free-range; source “Demo Hatchery”. |

**Batch ID limitation:** The current app generates `BAT-` plus eight random uppercase letters/numbers. It does not accept Peter’s `RPF-BR-YYMM-NN` / `RPF-KJ-YYMM-NN` naming rule. Create each batch in the demo app and use its actual generated ID exactly in related records. Do not substitute a preferred ID or claim the current app supports custom naming. The preferred ID rule is a planned improvement.

### Synthetic daily activity through 28 Nov 2026

Prepare one record per batch per date for the stated period if the demo needs visible trends. The sums below are fixture targets to verify in staging, not production data or husbandry recommendations.

| Batch | Daily records | Cumulative deaths | Cumulative culls | Birds sold by 28 Nov | Estimated live birds | Feed consumed total | 28 Nov example record |
|---|---:|---:|---:|---:|---:|---:|---|
| Broiler | 17 (12–28 Nov) | 4 | 1 | 20 | 475 | 280 kg | 0 deaths, 0 culls; 25 kg given, 1 kg left (24 kg used); 55 L water; 25–31 °C; litter dry; “Routine check completed.” |
| Kienyeji | 9 (20–28 Nov) | 1 | 0 | 5 | 94 | 56 kg | 0 deaths, 0 culls; 6.5 kg given, 0.5 kg left (6 kg used); 15 L water; 24–30 °C; litter dry; “Routine check completed.” |

The sample totals reconcile to live population as: received birds minus recorded deaths, culls, and sold birds. The form captures one daily record per batch/date. Peter’s guide describes morning and evening routines; explain that separate AM/PM records are not supported by the current one-record-per-day workflow.

### Synthetic stock and movements

| Item | Category | Receipts | Issues to house/batch | Balance | Reorder / expiry note |
|---|---|---:|---:|---:|---|
| Broiler starter/grower feed | Feed, kg | 500 kg on 12 Nov | Daily issues totaling 280 kg through 28 Nov | 220 kg | Reorder level 200 kg; not low. |
| Kienyeji grower feed | Feed, kg | 100 kg on 20 Nov | Daily issues totaling 56 kg through 28 Nov | 44 kg | Reorder level 50 kg; low-stock example. |
| Newcastle vaccine (Lasota), demo lot `DEMO-LAS-01` | Medicine/vaccine, doses | 700 doses; fictional receipt | No issue recorded | 700 doses | Lot expiry 15 Dec 2026; expiring-soon example. This is inventory data only, not a vaccination record or recommendation. |

To keep the quantities coherent, the feed issue totals match the sample daily feed-consumption totals. Current stock movements accept a destination/house description, but this is descriptive text rather than a validated batch association or automatic batch consumption roll-up. Explain that distinction while showing the movements.

### Synthetic sales and payments

| Sale | Batch | Sale details | Payment detail | Expected ledger outcome |
|---|---|---|---|---|
| `DEMO-SALE-BR-01` | Broiler | 26 Nov; buyer “Demo Market A”; 20 birds; 40 kg; KES 850 per bird; total KES 17,000. | KES 10,000 initial payment on sale; KES 3,000 follow-up on 28 Nov (reference `DEMO-PAY-BR-02`). | KES 13,000 received; KES 4,000 outstanding. |
| `DEMO-SALE-KJ-01` | Kienyeji | 27 Nov; buyer “Demo Butchery B”; 5 birds; 10 kg; KES 1,200 per kg; total KES 12,000. | KES 12,000 initial payment on sale. | Fully paid. |

Expected combined totals: **KES 29,000 recorded sales, KES 25,000 received, KES 4,000 outstanding**. Expected remaining flock: **569 birds** (475 Broiler + 94 Kienyeji). Recorded deaths plus culls total 6 of 600 received birds, or 1.0% across these two active batches, before any other records. Confirm actual displayed values after loading; use the product’s result if a verified calculation differs and investigate before the meeting.

The farm’s opening cash balance is KES 20,000. If the dashboard includes the opening balance and recorded sale payments as expected, cashbook balance will be KES 45,000 because the sample has no entered expenses. **Do not present that as farm profit or complete cash position.** General expense entry is not available in the current farm UI, so a zero expense total means no expenses were entered through this demo workflow.

### Synthetic health observation

One incident on 28 Nov against the Broiler batch: summary “Coughing observed”; observed signs “Three birds observed coughing during the routine check; no diagnosis recorded”; birds affected 3; immediate action “Veterinary review requested; no medicine recorded.” This illustrates incident coordination only. It is not a treatment, vaccination, or veterinary instruction.

## 4. Walkthrough and talk track

### Opening — 2 minutes

**Say:** “Your workbook makes the batch the centre of the record. We’ll use the same idea here. This workspace is a synthetic staging farm, so none of these records belong to a real farm.”

Show the workspace name and explain that FlockLedger supports multiple farms per user. Set expectations that the live app currently generates its own batch IDs and that Peter’s preferred label format is an enhancement to review.

### Step 1: Farm application and approval — 3 minutes

1. In the demo owner session, submit the synthetic farm name and KES 20,000 opening cash balance.
2. In the separate Platform Administrator session, review the application and approve it.
3. Return to the owner session and open the approved farm workspace.

**Say:** “Farm access is controlled through an application and review step. The administrator governs onboarding; this role does not operate the farm’s daily records.”

If signup confirmation or app email is not configured in this demo environment, say that account email delivery depends on environment setup. Do not improvise a claim that a real email was delivered.

### Step 2: Create batches and assign responsibilities — 5 minutes

1. As owner, create the Broiler batch and Kienyeji batch with the dates, population, house, and rearing system in Section 3.
2. Record the two actual generated batch IDs in the facilitator’s private run sheet; use those IDs throughout the remaining walkthrough.
3. Invite the demo manager, two attendants, accountant, veterinarian, and inventory officer using the current team flow.
4. Open **Manage batch assignments**. Assign Sam Demo to the Broiler batch and Asha Demo to the Kienyeji batch only. Save and show the individual assignment scope.

**Say:** “The owner can assign each attendant specific active batches. We can keep the daily work scoped to the flock each person is responsible for.”

**Be transparent:** “Peter’s recommended `RPF-...` ID is not configurable in the current batch form. Today, the app-generated ID is the master label; configurable farm-specific IDs are proposed for the roadmap.”

### Step 3: Record daily activity on mobile — 5 minutes

1. Open the attendant session on a phone-sized viewport.
2. Select the attendant’s assigned batch, date 28 Nov, and enter the 28 Nov values from Section 3.
3. Save and show the confirmation, then open Daily records and review the saved details.
4. If the historic records are preloaded, show the period list and the live-bird calculation. Explain that feed used is given minus left over.

**Say:** “This is the current daily house entry: deaths, culls, feed, water, temperature, litter, and notes. It is designed around one record per batch per day.”

**Be transparent:** “Peter’s guide includes morning and evening rounds and brooding humidity/behaviour checks. The current form does not capture two separate rounds or humidity/time-of-day brooding entries. Those are planned workflows, not hidden capabilities.”

### Step 4: Review flock performance — 3 minutes

As owner or manager, open the batch list and detail views. Review batch type, generated ID, date, initial birds, age, mortality, sold birds, and current estimated population. On the owner dashboard, show active batches, live birds, mortality, and other values that have verified source data.

**Say:** “These are operational summaries of records entered so far. A value that needs weight or expense data may be blank or incomplete.”

**Be transparent:** “The current normal UI has no weekly weight-entry form. We will not show a made-up FCR or claim the demo has completed Peter’s weight programme. A weekly weighing module and target comparison are proposed.”

### Step 5: Review feed and medicine inventory — 4 minutes

1. Open Inventory as the inventory officer.
2. Show Broiler and Kienyeji feed balances and the Kienyeji low-stock state.
3. Show the vaccine demo lot, expiry, and the expiring-soon state.
4. Open recent movements and explain how receipts/issues affect store balance.

**Say:** “The inventory page tracks on-hand quantities, reorder status, lots, expiry, and recent movements. A medicine stock issue is not the same thing as recording a vaccination or treatment.”

**Be transparent:** “Batch/house destination is currently a text note. The system does not yet give Peter a validated batch selector and batch-level stock roll-up for feed/medicine issues.”

### Step 6: Record a sale and payment — 5 minutes

1. As a finance-authorized user, record the Broiler sale for 20 birds and 40 kg at KES 850 per bird, with a KES 10,000 initial payment.
2. Open the sale and record the KES 3,000 follow-up payment on 28 Nov.
3. Record the Kienyeji sale for 5 birds and 10 kg at KES 1,200/kg, fully paid at KES 12,000.
4. Review the ledger filters, payment status, detail, and a sale/payment receipt PDF.
5. Open the manager’s sales view and compare it with the accountant/owner finance view if those sessions are prepared.

**Say:** “Each sale is tied to a batch, and payment history rolls into the outstanding balance. The manager’s standard sales view is operational; the accountant and owner have the financial detail.”

### Step 7: Compare role dashboards and audit access — 4 minutes

Show the owner dashboard first, then the attendant, accountant, veterinarian, inventory officer, and manager views using the separate synthetic accounts. Keep the platform administrator in its separate onboarding/governance area.

For the manager audit screen, confirm the current build behaves as expected before the meeting. The permission model includes operational/inventory audit access, but the current screen has a known category mismatch. If it has not been fixed in the approved demo build, do not imply manager audit history works; show the restricted state briefly and call it a known UI gap. If it has been corrected, demonstrate only the categories already granted to the role.

**Say:** “The dashboards are role-specific. The owner sees the farm-wide position; the attendant sees assigned flock work; the accountant sees finance; and the stock/health roles see their areas. Empty indicators mean there is no supporting record in this synthetic dataset.”

### Step 8: Close with the plan — 3 minutes

Present the enhancements in the roadmap: farm-specific IDs, weekly weights, brooding/clinical records, expense/cashbook entry, batch-linked stock issues, batch closeout/reporting, and conditional house management.

**Say:** “The records you already keep give us the starting point. We can prioritize the missing screens with you, validate the calculations against your workbook, and retain the farm and role safeguards already in place.”

## 5. Demo limitations to say plainly

- The sample farm and all example transactions are synthetic.
- Current batch IDs are app-generated; Peter’s exact naming format is not yet supported.
- The current daily form is one record per batch/date and does not capture humidity or multiple daily brooding checks.
- Weekly bird weight entry is not available in the normal UI; do not present a complete FCR/growth trend without verified weight data.
- Health incident reporting is available; complete vaccination/treatment/post-mortem entry is not.
- Feed/inventory quantities and daily consumption are separate workflows; current movement destination is free text, not a validated batch association.
- General expense/cashbook entry is not available in the normal UI. A zero expense value is not evidence that the farm has no costs.
- Batch closure and a printable end-of-batch report are not available as complete user-facing workflows.
- Audit export and transaction receipts are available, but there is no general report centre.
- Live deployment, email delivery, notifications in a customer environment, and production operational readiness are not validated by this demonstration.

## 6. Questions to capture during the meeting

Record Peter’s answers on the naming format, house convention, AM/PM recording, brooding schedule, weight sample routine, target charts, feed issue/costing method, medicine and vaccine details, expense categories/approvals, batch closeout sign-off, preferred reports, and whether house-level setup is necessary. Add agreed items to the roadmap before implementation.
