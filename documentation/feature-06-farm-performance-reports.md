# Feature 06: Automated Farm Performance Reports

**Status:** ✅ Database migration complete, API routes created
**Priority:** Feature 06 — Automated Farm Performance Reports
**Date:** 2026-12-06

## Overview

Automated farm performance reports with multiple report categories, scheduled generation, strict RLS policies, PDF/CSV export support, role-based access, and data quality transparency.

## Design Decisions

### Database Schema

**`farm_reports` table**
- Stores generated report snapshots with `data_completeness` tracking (`complete`, `partially_complete`, `provisional`, `unavailable`, `reconciliation_required`)
- Supports multiple report categories: `executive`, `batch_performance`, `daily_operations`, `growth_flock_performance`, `feed_inventory`, `poultry_health`, `financial_performance`, `employee_activity`
- Report versioning via `report_version` to track updates to the same period

**`farm_report_schedules` table**
- Defines automated report schedules with `frequency` enum: `daily`, `weekly`, `monthly`, `quarterly`, `yearly`
- `level_of_approval` enum: `unreviewed`, `vet_reviewed`, `accountant_reviewed`, `owner_reviewed`
- `reporting_period_offset` (1-30 days) for scheduling reports for past periods
- `recipients` array with option for `email` or internal user_id notifications

### Permission Model

- **Select reports:** `dashboard.view` permission
- **Create schedules:** `staff.manage` permission
- **Modify schedules:** Either `staff.manage` OR `finance.corrections.approve`
- **Farms filtered by:** `has_farm_permission(farm_id, permission)`

### Data Integrity

**SQL enforcement:**
- Check constraints on `data_completeness` enum values
- Check constraints on `last_run_status` enum values (success, failed, pending)
- Enum types for category and frequency for database-level validation

**Business logic enforcement:**
- RPC function sanitizes all fields via `security definer`
- Zero-division safety in profitability calculations
- Permission checks via `has_farm_permission()` RPC before data access
- Generated column validation via isUuid, proper numeric types for money

### Integration Points

**Uses existing infrastructure:**
- `jspdf` library (via `src/lib/revenue/receipts.ts`) for PDF generation
- `farm_notifications` table for delivery notifications
- `/api/cron/daily-record-monitoring` auth pattern for cron job security
- Audit logging in audit_events and audit_access_logs tables
- `batch_financial_summaries` table for financial data
- Daily records for mortality and culls

## API Endpoints

### `GET /api/farms/[farmId]/reports`

List farm reports with optional category and period filters.

**Query Params:**
- `category` (optional): Filter by report category
- `periodStart` (optional): ISO 8601 datetime filter
- `periodEnd` (optional): ISO 8601 datetime filter
- `page` (default: 1): Page number
- `pageSize` (default: 20): Items per page

**Response:** Paginated list of reports with `data_completeness` metadata.

### `POST /api/farms/[farmId]/reports`

Generate a new farm performance report.

**Input Options:**

1. **Executive Report (recommended):**
   ```json
   {
     "category": "executive",
     "periodStart": "2026-12-01T00:00:00Z",  // Optional, defaults to last 7 days
     "periodEnd": "2026-12-06T23:59:59Z"
   }
   ```

2. **Manual Report Generation (other categories):**
   ```json
   {
     "category": "batch_performance",
     "periodStart": "2026-12-01T00:00:00Z",
     "periodEnd": "2026-12-06T23:59:59Z"
   }
   ```

**Response:** Created report with status 201.

---

### `GET /api/farms/[farmId]/report-schedules`

List report scheduling configurations.

**Query Params:**
- `page` (default: 1): Page number
- `pageSize` (default: 20): Items per page

**Response:** Paginated list of schedules with `active`, `next_run_at`, `frequency` metadata.

### `POST /api/farms/[farmId]/report-schedules`

Create a new automated report schedule.

**Request Body:**
```json
{
  "scheduleName": "Weekly Executive Report",
  "category": "executive",
  "frequency": "weekly",         // daily, weekly, monthly, quarterly, yearly
  "recipients": ["user@example.com"],  // Optional
  "reporting_period_offset": 7,  // Offset for past period (1-30)
  "is_active": true
}
```

**Response:** Created schedule with `next_run_at` calculated based on frequency.

**Permissions:**
- `staff.manage` for create
- Either `staff.manage` OR `finance.corrections.approve` for modify

## Client-Side Considerations

### Creating Reports

```typescript
// Create executive report
await fetch(`/api/farms/${farmId}/reports`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    category: 'executive',
    periodStart: '2026-12-01T00:00:00Z',
    periodEnd: '2026-12-06T23:59:59Z'
  })
});
```

### Creating Schedules

```typescript
// Create weekly schedule
await fetch(`/api/farms/${farmId}/report-schedules`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    scheduleName: 'Weekly Executive',
    category: 'executive',
    frequency: 'weekly',
    reporting_period_offset: 7,
    is_active: true
  })
});
```

## Pending Implementation

### Report Categories (excluding executive which is complete)

1. **Batch Performance Report**
   - Batch-level profitability, mortality, sales data
   - Cost per bird, profit margin, survival rate

2. **Daily Operations Report**
   - Daily mortality/culls, feed deliveries, inventory levels
   - Equipment usage, safety incidents

3. **Growth / Flock Performance Report**
   - Weight progression by age group
   - Growth rate metrics
   - Breed performance comparisons

4. **Feed / Inventory Report**
   - Feed inventory levels
   - Feed inventory use per batch
   - Feed costs vs. projected requirements

5. **Poultry Health Report**
   - Health incidents analysis
   - Treatment frequency and cost
   - AEI (Average Egg Incubation) effects
   - Vaccination schedules

6. **Financial Performance Report**
   - Revenue by source
   - Cost by category (feed, health, labor, utilities)
   - Profitability metrics by batch
   - Cash flow analysis

7. **Employee Activity Report**
   - Staff performance metrics
   - Time worked by employee
   - Task completion rates

### Cron Job Implementation ✅

**Status:** COMPLETED

**Implementation:**
- `src/app/api/cron/generate-farm-reports/route.ts` — Main cron endpoint
- `src/lib/generate-farm-reports/cron-auth.ts` — CRON_SECRET bearer authentication with timingSafeEqual

**Features:**
- Bearer token authentication using CRON_SECRET environment variable
- Cryptographically secure comparison via `timingSafeEqual`
- Finds active schedules where `next_run_at <= now`
- Generates reports via appropriate RPC functions (executive, batch_performance)
- Limitation: Only `executive` and `batch_performance` categories implemented; others return warnings
- TODO: Notification delivery via `farm_notifications` table

### PDF Export

Reuse `jspdf` pattern from `src/lib/revenue/receipts.ts`:

```typescript
import { jsPDF } from "jspdf";

export function generateReportPdf(data: any, farmName: string) {
  const doc = new jsPDF();
  doc.setFontSize(18);
  doc.text(`${farmName} - Executive Report`, 10, 20);
  // ... populate with report data
  return doc;
}
```

### Data Completeness Tracking

Integration with `check_data_completeness()` function:

```sql
-- Calling after report generation
SELECT check_data_completeness(p_farm_id, p_report_data) INTO v_completeness;
```

## Security

### SQL Injection Prevention

- All IDs validated via `isUuid()` helper
- User input escaped via Supabase client (automatic)
- No direct SQL string concatenation for critical queries

### RBAC Enforcement

- `has_farm_permission(farm_id, permission)` RPC validates permission before data access
- No client-trusted farm IDs or amounts
- Cryptographic comparison for cron token (`timingSafeEqual`)

### Data Isolation

- RLS policies ensure users only access their farm's reports/schedules
- `@security definer` functions bypass RLS for data access (not for permission checks)
- Generated reports include `farm_id` for tenant isolation

## Performance

### Optimization Strategies

- Indexes on `farm_id`, `category`, `reporting_period_start`, `reporting_period_end`
- Pagination limits to 100 rows max per page
- RPC functions use `coalesce()` for null-safe aggregation
- `RANDOM()` used sparingly to avoid performance impact

### Caching Considerations

- Report versions enable cache invalidation strategy
- `data_completeness` flag indicates if re-fetch is needed
- BHitt scan pattern for dynamic date queries

## Testing Checklist

### Database
- ✅ Migration applied without errors
- ✅ Tables created with correct constraints
- ✅ Indexes exist and optimize queries
- ✅ RLS policies allow expected access
- ⏳ RPC functions work with test data

### API
- ✅ GET reports lists reports with filters
- ✅ POST executive report generates data via RPC and saves to farm_reports
- ✅ GET schedules lists schedules
- ✅ POST schedules creates schedule with calculated next_run_at
- ⏳ Cron job endpoint generates reports on schedule
- ⏳ PDF export works for report data
- ⏳ CSV export works for reports

### Integration
- ⏳ Notifications delivered to recipients
- ⏳ Report generation logs to audit_events
- ⏳ Data completeness checks work correctly

## Future Enhancements

1. **Template-based Reports:** Custom report layouts per category
2. **Comparison Reports:** Period-over-period vs same period last year
3. **Custom Data Filters:** Allow users to specify which metrics to include
4. **Collaborative Review:** Add reviewer assignment and approval workflow
5. **Webhook Delivery:** Send reports to external systems via webhook

## Migration Files

- `202612060005_feature06_farm_reports.sql` — Core schema and RPC

## Related Files

- `src/app/api/farms/[farmId]/reports/route.ts` — Report endpoints
- `src/app/api/farms/[farmId]/report-schedules/route.ts` — Schedule endpoints
- `src/lib/revenue/receipts.ts` — PDF generation pattern
- `src/lib/dashboards/config.ts` — Dashboard metric configurations
- `src/app/api/cron/daily-record-monitoring/route.ts` — Cron authentication pattern
