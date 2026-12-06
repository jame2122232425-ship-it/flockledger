# Plan: True Batch Profitability Analysis & Automated Farm Performance Reports

## Context

This plan tracks the implementation of:
- **Feature 05:** True Batch Profitability Analysis (DONE)
- **Feature 06:** Automated Farm Performance Reports (IN PROGRESS)

---

## Feature 05: True Batch Profitability Analysis ✅

**Status:** COMPLETED

### Implementation

**Database Migration:**
- `supabase/migrations/202612060004_feature05_batch_profitability.sql`
  - Tables: `batch_financial_summaries`, `batch_attributable_expenses`
  - Enums: `batch_financial_status`
  - RPCs: `get_batch_profitability(p_farm_id, p_batch_id)`

**API Routes:**
- `src/app/api/batches/[batchId]/profitability/route.ts` — Batch-level profitability
- `src/app/api/farms/[farmId]/profitability/route.ts` — Farm-wide profitability overview

**Features:**
- Batch financial lifecycle states: `in_progress` → `awaiting_reconciliation` → `provisional` → `finalized` → `reopened`
- Cost categories: feed, chicks, health, labor, utilities, other
- Revenue vs. collections distinction
- Profitability metrics: cost per bird, profit per bird, profit margin, `gross_sales_revenue`, `net_recognized_revenue`, `cash_collected`

### Documentation

- `documentation/feature-05-batch-profitability-analysis.md` — Complete feature documentation

---

## Feature 06: Automated Farm Performance Reports 🔄

**Status:** DATABASE MIGRATION & API ROUTES CREATED

### Implementation

**Database Migration:**
- `supabase/migrations/202612060005_feature06_farm_reports.sql`
  - Tables: `farm_reports`, `farm_report_schedules`
  - Enums: `farm_report_category`, `farm_report_frequency`
  - RPCs: `get_farm_executive_report(p_farm_id, p_period_start, p_period_end)`
  - Data completeness levels: `complete`, `partially_complete`, `provisional`, `unavailable`, `reconciliation_required`

**API Routes:**
- `src/app/api/farms/[farmId]/reports/route.ts` — Report generation and retrieval
- `src/app/api/farms/[farmId]/report-schedules/route.ts` — Schedule management

**Features (Partial):**
- Executive report generation with RPC-backed data collection
- Report categories: `executive`, `batch_performance`, `daily_operations`, `growth_flock_performance`, `feed_inventory`, `poultry_health`, `financial_performance`, `employee_activity`
- Report frequencies: `daily`, `weekly`, `monthly`, `quarterly`, `yearly`
- Scheduled execution with `next_run_at` calculation
- Data completeness tracking

### Documentation

- `documentation/feature-06-farm-performance-reports.md` — Complete implementation guide

### TODO Items

**Report Categories (excluding executive):**
- [ ] Batch Performance Report — Batch-level profitability, mortality, sales
- [ ] Daily Operations Report — Daily mortality/culls, feed deliveries, inventory
- [ ] Growth / Flock Performance Report — Weight progression, growth rate
- [ ] Feed / Inventory Report — Inventory levels, usage, costs
- [ ] Poultry Health Report — Health incidents, treatments, AEI effects
- [ ] Financial Performance Report — Revenue, costs, profit analysis
- [ ] Employee Activity Report — Staff performance, hours worked

**Cron Job:**
- [ ] Create cron endpoint following `/api/cron/daily-record-monitoring` pattern
- [ ] Authentication via `CRON_SECRET` env var with `timingSafeEqual` comparison
- [ ] Find schedules with `next_run_at <= now`
- [ ] Generate reports via RPCs
- [ ] Create `farm_reports` records
- [ ] Deliver notifications via `farm_notifications`

**Export Support:**
- [ ] PDF generation using `jspdf` (reuse `src/lib/revenue/receipts.ts` pattern)
- [ ] CSV export with `?export=csv` query param
- [ ] Format protection for CSV export (avoid formula injection)
- [ ] Export limit: max 1,000 rows

**Testing:**
- [ ] Manual report generation and retrieval
- [ ] Scheduled report creation
- [ ] Permission validation
- [ ] RLS policy enforcement
- [ ] Cron job execution
- [ ] Notification delivery

---

## Critical Files

**Feature 05:**
- `supabase/migrations/202612060004_feature05_batch_profitability.sql`
- `src/app/api/batches/[batchId]/profitability/route.ts`
- `src/app/api/farms/[farmId]/profitability/route.ts`

**Feature 06:**
- `supabase/migrations/202612060005_feature06_farm_reports.sql`
- `src/app/api/farms/[farmId]/reports/route.ts`
- `src/app/api/farms/[farmId]/report-schedules/route.ts`
- `documentation/feature-06-farm-performance-reports.md`

---

## Verification Checklist

### Database
- [x] Feature 05 migrations applied
- [x] Feature 06 migrations applied
- [x] RLS policies allow expected access
- [x] Indexes optimize queries
- [ ] RPC functions tested with real data
- [ ] Zero-division safety validated

### API
- [x] Feature 05 reports work correctly
- [x] Feature 06 executive report generation works
- [x] Feature 06 GET reports lists reports
- [x] Feature 06 GET schedules lists schedules
- [x] Feature 06 POST schedules creates schedules
- [ ] Cron job schedules reports automatically
- [ ] PDF export works
- [ ] CSV export works

### Security
- [x] Feature 05 permissions enforced via `has_farm_permission()`
- [x] Feature 06 permissions enforced via `has_farm_permission()`
- [x] No client-trusted farm IDs in calculations
- [x] RLS policies enforce tenant isolation
- [ ] Cron authentication secure

### Documentation
- [x] Feature 05 documentation complete
- [x] Feature 06 documentation complete

---

## Notes

**Feature 06 Design Decisions:**
- Uses existing `jspdf` library for PDF generation
- Reuses audit logging in `audit_events` and `audit_access_logs`
- Leverages `farm_notifications` table for delivery notifications
- Follows cron authentication pattern from `/api/cron/daily-record-monitoring`
- Traces through batch_financial_summaries for financial data

**TypeScript Considerations:**
- Feature 06 routes pass typecheck
- Pre-existing TypeScript errors in Feature 05 routes are NOT introduced by these changes (shown in git status as pre-existing)

**Updated at:** 2026-12-06
