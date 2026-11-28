"use client";

import { shortDate, dateTimeInNairobi } from "@/lib/format";
import { DASHBOARD_CONFIG } from "@/lib/dashboards/config";
import { formatDashboardValue } from "@/lib/dashboards/format";
import { useDashboard } from "@/lib/dashboards/use-dashboard";
import type {
  DashboardAlert,
  DashboardRole,
  DashboardTab,
  DashboardTable,
} from "@/lib/dashboards/types";
import {
  AlertPanel,
  ChartCard,
  DashboardLayout,
  DataTable,
  EmptyState,
  ErrorState,
  KPICard,
  KPIGrid,
  LoadingState,
  QuickActions,
  RecentActivity,
  TaskList,
  type QuickAction,
} from "@/components/dashboards/ui";

export function RoleDashboard({
  role,
  farmId,
  farmName,
  timezone = "Africa/Nairobi",
  currency = "KES",
  onTabChange,
  onAddDaily,
}: {
  role: DashboardRole;
  farmId: string | null;
  farmName: string;
  timezone?: string;
  currency?: string;
  onTabChange?: (tab: DashboardTab) => void;
  onAddDaily?: () => void;
}) {
  const config = DASHBOARD_CONFIG[role];
  const { data, loading, error, reload } = useDashboard(role, farmId);

  const quickActions: QuickAction[] = config.quickActions.map((action) => ({
    ...action,
    onClick: action.primary && !action.tab && !action.href ? onAddDaily : undefined,
  }));

  if (loading && !data) {
    return (
      <DashboardLayout
        eyebrow={config.eyebrow}
        title={config.title(farmName)}
        subtitle={config.subtitle}
        dateLabel="Updating…"
      >
        <LoadingState />
      </DashboardLayout>
    );
  }

  if (error || !data) {
    return (
      <DashboardLayout
        eyebrow={config.eyebrow}
        title={config.title(farmName)}
        subtitle={config.subtitle}
        dateLabel="Update unavailable"
      >
        <ErrorState message={error || "No dashboard data was returned."} onRetry={reload} />
      </DashboardLayout>
    );
  }

  const alerts = [...deriveAlerts(data.tables), ...(data.alerts ?? [])];
  if (data.unavailable?.length) {
    alerts.push({
      id: "unavailable",
      tone: "info",
      title: "Data visibility notes",
      detail: data.unavailable.join(" · "),
    });
  }

  const series = orderBy(config.seriesOrder, data.series ?? [], (item) => item.key);
  const tables = orderBy(config.tableOrder, data.tables ?? [], (item) => item.key);

  return (
    <DashboardLayout
      eyebrow={config.eyebrow}
      title={config.title(farmName)}
      subtitle={config.subtitle}
      dateLabel={`Updated ${shortDate(data.generatedAt.slice(0, 10))}`}
    >
      <section className="dash-banner">
        <div>
          <p className="eyebrow">{config.eyebrow}</p>
          <h2>{config.bannerTitle(data.summary ?? {})}</h2>
          <p>{config.bannerDetail}</p>
        </div>
        {config.bannerAction ? (
          <QuickActions actions={[config.bannerAction]} onTabChange={onTabChange} />
        ) : null}
      </section>

      <QuickActions actions={quickActions} onTabChange={onTabChange} />

      <KPIGrid>
        {config.metrics.map((metric) => (
          <KPICard
            key={metric.key}
            label={metric.label}
            value={formatDashboardValue(data.summary?.[metric.key], metric.format)}
            note={metric.note}
            onClick={metric.tab && onTabChange ? () => onTabChange(metric.tab!) : undefined}
          />
        ))}
      </KPIGrid>

      <AlertPanel alerts={alerts} onTabChange={onTabChange} />

      {data.tasks?.length ? <TaskList tasks={data.tasks} onTabChange={onTabChange} /> : null}

      {series.length ? (
        <section className="dash-section" id="analytics">
          <div className="dash-section-heading">
            <div><p className="eyebrow">ANALYTICS</p><h2>Performance trends</h2></div>
          </div>
          <div className="dash-chart-grid">
            {series.map((item) => <ChartCard key={item.key} series={item} />)}
          </div>
        </section>
      ) : (
        <EmptyState title="No analytics yet" detail="Charts appear once there is enough recorded activity." />
      )}

      {tables.length ? (
        <section className="dash-section" id="records">
          <div className="dash-section-heading">
            <div><p className="eyebrow">DETAIL</p><h2>Role records</h2></div>
          </div>
          <div className="dash-table-grid">
            {tables.map(({ key, ...table }) => <DataTable key={key} {...table} />)}
          </div>
        </section>
      ) : null}

      {data.activity?.length ? <RecentActivity activity={data.activity} onTabChange={onTabChange} /> : null}

      <footer className="dash-footer">
        <span>Timezone · {timezone}</span>
        <span>Currency · {currency}</span>
        <span>Generated · {dateTimeInNairobi(data.generatedAt)}</span>
      </footer>
    </DashboardLayout>
  );
}

function orderBy<T>(order: string[], items: T[], keyOf: (item: T) => string): T[] {
  const position = (item: T) => {
    const index = order.indexOf(keyOf(item));
    return index === -1 ? order.length : index;
  };
  return [...items].sort((a, b) => position(a) - position(b));
}

function deriveAlerts(tables: DashboardTable[]): DashboardAlert[] {
  const alerts: DashboardAlert[] = [];
  const rules: Array<{ key: string; tone: DashboardAlert["tone"]; title: string; detail: string; tab: DashboardTab }> = [
    { key: "inventory_alerts", tone: "warning", title: "Inventory items need review", detail: "One or more items are at or below reorder level.", tab: "inventory" },
    { key: "low_stock", tone: "warning", title: "Low stock items", detail: "Review balances and plan replenishment.", tab: "inventory" },
    { key: "veterinary_alerts", tone: "danger", title: "Recent health incidents", detail: "Open health records for follow-up.", tab: "health" },
    { key: "active_incidents", tone: "danger", title: "Active health incidents", detail: "Clinical follow-up is needed.", tab: "health" },
    { key: "pending_adjustments", tone: "warning", title: "Pending adjustment requests", detail: "Adjustment requests are awaiting a decision.", tab: "inventory" },
    { key: "pending_corrections", tone: "warning", title: "Pending corrections", detail: "Financial correction requests need review.", tab: "revenue" },
    { key: "operational_corrections", tone: "info", title: "Operational corrections recorded", detail: "Review changes to production records.", tab: "daily" },
  ];

  for (const rule of rules) {
    const table = tables.find((item) => item.key === rule.key);
    if (table?.rows?.length) {
      alerts.push({
        id: `derived-${rule.key}`,
        tone: rule.tone,
        title: `${table.rows.length} · ${rule.title}`,
        detail: rule.detail,
        tab: rule.tab,
      });
    }
  }

  const checklist = tables.find((item) => item.key === "daily_checklist");
  const outstanding = checklist?.rows?.filter((row) => row.status === "Not logged").length ?? 0;
  if (outstanding) {
    alerts.push({
      id: "derived-checklist",
      tone: "warning",
      title: `${outstanding} assigned batch${outstanding === 1 ? "" : "es"} not logged today`,
      detail: "Submit today’s daily records.",
      tab: "daily",
    });
  }

  return alerts;
}
