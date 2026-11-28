import Link from "next/link";
import { Icon } from "@/components/app-icon";
import {
  formatDashboardValue,
  type DashboardFormat,
} from "@/lib/dashboards/format";
import type {
  DashboardActivity,
  DashboardAlert,
  DashboardColumn,
  DashboardSeries,
  DashboardTab,
  DashboardTask,
  DashboardValue,
} from "@/lib/dashboards/types";

export function DashboardHeader({
  eyebrow,
  title,
  subtitle,
  dateLabel,
}: {
  eyebrow: string;
  title: string;
  subtitle: string;
  dateLabel: string;
}) {
  return (
    <header className="dash-header">
      <div>
        <p className="eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        <p className="dash-subtitle">{subtitle}</p>
      </div>
      <span className="dash-date"><span className="status-dot" />{dateLabel}</span>
    </header>
  );
}

export function DashboardLayout({
  eyebrow,
  title,
  subtitle,
  dateLabel,
  children,
}: {
  eyebrow: string;
  title: string;
  subtitle: string;
  dateLabel: string;
  children: React.ReactNode;
}) {
  return (
    <div className="dash-layout">
      <DashboardHeader eyebrow={eyebrow} title={title} subtitle={subtitle} dateLabel={dateLabel} />
      <div className="dash-layout-main">{children}</div>
    </div>
  );
}

export function KPICard({
  label,
  value,
  note,
  onClick,
}: {
  label: string;
  value: string;
  note?: string;
  onClick?: () => void;
}) {
  const content = (
    <>
      <span className="dash-kpi-label">{label}</span>
      <strong className="dash-kpi-value">{value}</strong>
      {note ? <span className="dash-kpi-note">{note}</span> : null}
    </>
  );
  return onClick ? (
    <button type="button" className="dash-kpi-card dash-kpi-button" onClick={onClick} aria-label={`${label}: ${value}. ${note ?? ""}`}>
      {content}
    </button>
  ) : (
    <article className="dash-kpi-card">{content}</article>
  );
}

export function KPIGrid({
  children,
  label = "Key metrics",
}: {
  children: React.ReactNode;
  label?: string;
}) {
  return <section className="dash-kpi-grid" aria-label={label}>{children}</section>;
}

const CHART_COLORS = ["#15803d", "#0f766e", "#f59e0b", "#6366f1", "#94a3b8", "#be123c"];

export function ChartCard({ series }: { series: DashboardSeries }) {
  const points = series.points ?? [];
  const hasData = points.some((point) => point.value !== null);

  return (
    <section className="dash-card dash-chart-card">
      <div className="dash-card-heading">
        <div>
          <p className="eyebrow">ANALYTICS</p>
          <h2>{series.title}</h2>
        </div>
        {series.unit ? <span className="dash-unit">{series.unit.toUpperCase()}</span> : null}
      </div>
      {!hasData ? (
        <EmptyState title="No data to chart yet" detail="Records will appear here once activity is captured." compact />
      ) : series.type === "donut" ? (
        <DonutChart series={series} />
      ) : series.type === "line" ? (
        <LineChart series={series} />
      ) : (
        <BarChart series={series} />
      )}
    </section>
  );
}

function formatPoint(value: number | null | undefined, format?: DashboardFormat) {
  return formatDashboardValue(value, format ?? "number", 1);
}

function BarChart({ series }: { series: DashboardSeries }) {
  const values = series.points.flatMap((point) => [point.value ?? 0, point.secondary ?? 0]);
  const max = Math.max(1, ...values.map((value) => Math.abs(value)));
  return (
    <div className="dash-bars" role="img" aria-label={`${series.title} bar chart`}>
      {series.points.map((point, index) => (
        <div className="dash-bar-group" key={`${point.label}-${index}`}>
          <div className="dash-bar-stack">
            <span className="dash-bar primary" style={{ height: `${Math.max(2, Math.abs(point.value ?? 0) / max * 100)}%` }} title={formatPoint(point.value, series.unit)} />
            {point.secondary !== undefined ? (
              <span className="dash-bar secondary" style={{ height: `${Math.max(2, Math.abs(point.secondary ?? 0) / max * 100)}%` }} title={formatPoint(point.secondary, series.unit)} />
            ) : null}
          </div>
          <span className="dash-bar-label">{point.label}</span>
        </div>
      ))}
    </div>
  );
}

function LineChart({ series }: { series: DashboardSeries }) {
  const width = 640;
  const height = 180;
  const values = series.points.map((point) => point.value ?? 0);
  const max = Math.max(1, ...values.map((value) => Math.abs(value)));
  const min = Math.min(0, ...values);
  const span = max - min || 1;
  const coordinates = series.points.map((point, index) => {
    const x = series.points.length === 1 ? width / 2 : (index / (series.points.length - 1)) * width;
    const y = height - ((Math.abs(point.value ?? 0) - min) / span) * (height - 20) - 10;
    return `${x},${y}`;
  });

  return (
    <div className="dash-line-wrap" role="img" aria-label={`${series.title} line chart`}>
      <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="dash-line-chart">
        <polyline points={coordinates.join(" ")} fill="none" stroke="#15803d" strokeWidth="3" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="dash-line-labels">
        {series.points.map((point, index) => <span key={`${point.label}-${index}`}>{point.label}</span>)}
      </div>
    </div>
  );
}

function DonutChart({ series }: { series: DashboardSeries }) {
  const positive = series.points.filter((point) => (point.value ?? 0) > 0);
  const total = positive.reduce((sum, point) => sum + Number(point.value ?? 0), 0);
  const { segments } = positive.reduce<{ cursor: number; segments: string[] }>(
    (accumulator, point, index) => {
      const share = total ? Number(point.value ?? 0) / total * 100 : 0;
      const end = accumulator.cursor + share;
      return {
        cursor: end,
        segments: [
          ...accumulator.segments,
          `${CHART_COLORS[index % CHART_COLORS.length]} ${accumulator.cursor}% ${end}%`,
        ],
      };
    },
    { cursor: 0, segments: [] },
  );
  const gradient = segments.length ? `conic-gradient(${segments.join(", ")})` : "#e2e8f0";

  return (
    <div className="dash-donut-layout">
      <div className="dash-donut" style={{ background: gradient }} role="img" aria-label={`${series.title} breakdown`}>
        <span>{formatDashboardValue(total, series.unit)}</span>
      </div>
      <ul className="dash-donut-legend">
        {positive.map((point, index) => (
          <li key={`${point.label}-${index}`}>
            <span style={{ background: CHART_COLORS[index % CHART_COLORS.length] }} />
            <span>{point.label}</span>
            <strong>{formatDashboardValue(point.value, series.unit)}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function AlertPanel({
  alerts,
  onTabChange,
}: {
  alerts: DashboardAlert[];
  onTabChange?: (tab: DashboardTab) => void;
}) {
  if (!alerts.length) return null;
  return (
    <section className="dash-card" id="alerts">
      <div className="dash-card-heading">
        <div><p className="eyebrow">ATTENTION</p><h2>Alerts</h2></div>
        <span className="dash-count">{alerts.length}</span>
      </div>
      <ul className="dash-alerts">
        {alerts.map((alert) => (
          <li key={alert.id} className={`dash-alert ${alert.tone}`}>
            <span className="dash-alert-dot" aria-hidden="true" />
            <span><strong>{alert.title}</strong>{alert.detail ? <small>{alert.detail}</small> : null}</span>
            {alert.tab && onTabChange ? (
              <button type="button" className="text-button" onClick={() => onTabChange(alert.tab!)}>Open</button>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

export type QuickAction = {
  label: string;
  primary?: boolean;
  tab?: DashboardTab;
  href?: string;
  onClick?: () => void;
};

export function QuickActions({
  actions,
  onTabChange,
}: {
  actions: QuickAction[];
  onTabChange?: (tab: DashboardTab) => void;
}) {
  if (!actions.length) return null;
  return (
    <section className="dash-quick-actions" aria-label="Quick actions">
      {actions.map((action) => {
        const className = `button ${action.primary ? "button-primary" : "button-quiet"}`;
        if (action.href) {
          return <Link key={action.label} href={action.href} className={className}>{action.label}</Link>;
        }
        if (action.onClick) {
          return <button key={action.label} type="button" className={className} onClick={action.onClick}>{action.label}</button>;
        }
        if (action.tab) {
          return <button key={action.label} type="button" className={className} onClick={() => onTabChange?.(action.tab!)}>{action.label}</button>;
        }
        return null;
      })}
    </section>
  );
}

export function DataTable({
  title,
  columns,
  rows,
}: {
  title: string;
  columns: DashboardColumn[];
  rows: Array<Record<string, DashboardValue>>;
}) {
  return (
    <section className="dash-card dash-table-card">
      <div className="dash-card-heading">
        <div><p className="eyebrow">RECORDS</p><h2>{title}</h2></div>
        <span className="dash-count">{rows.length}</span>
      </div>
      {rows.length ? (
        <div className="dash-table-wrap">
          <table className="dash-table">
            <thead>
              <tr>{columns.map((column) => <th key={column.key} scope="col">{column.label}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {columns.map((column) => (
                    <td key={column.key} data-label={column.label}>
                      {formatDashboardValue(row[column.key], column.format ?? "text")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState title="No records yet" detail="This section will fill as records are added." compact />
      )}
    </section>
  );
}

export function RecentActivity({ activity, onTabChange }: { activity: DashboardActivity[]; onTabChange?: (tab: DashboardTab) => void }) {
  const latestActivity = activity.slice(0, 5);
  return (
    <section className="dash-card" id="recent-activity">
      <div className="dash-card-heading">
        <div><p className="eyebrow">ACTIVITY</p><h2>Recent activity</h2></div>
        <span className="dash-count">{latestActivity.length}</span>
      </div>
      {latestActivity.length ? (
        <ul className="dash-activity">
          {latestActivity.map((item) => (
            <li key={item.id}>
              <span className="dash-activity-dot" aria-hidden="true" />
              <span><strong>{item.title}</strong>{item.detail ? <small>{item.detail}</small> : null}</span>
              {item.at ? <time>{item.at}</time> : null}
              {item.tab ? (
                <button type="button" className="text-button" onClick={() => onTabChange?.(item.tab!)}>Open</button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title="No recent activity" detail="Changes and submissions will appear here." compact />
      )}
    </section>
  );
}

export function TaskList({ tasks, onTabChange }: { tasks: DashboardTask[]; onTabChange?: (tab: DashboardTab) => void }) {
  if (!tasks.length) return null;
  return (
    <section className="dash-card" id="action-queue">
      <div className="dash-card-heading">
        <div><p className="eyebrow">WORK QUEUE</p><h2>Tasks</h2></div>
        <span className="dash-count">{tasks.filter((task) => !task.complete).length} open</span>
      </div>
      <ul className="dash-tasks">
        {tasks.map((task) => (
          <li key={task.id} className={task.complete ? "complete" : undefined}>
            <span className="dash-task-check" aria-hidden="true">{task.complete ? "✓" : ""}</span>
            <span><strong>{task.title}</strong>{task.detail ? <small>{task.detail}</small> : null}{task.due ? <small>Due {task.due}</small> : null}</span>
            {task.tab ? (
              <button type="button" className="text-button" onClick={() => onTabChange?.(task.tab!)}>Open</button>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function EmptyState({
  title,
  detail,
  action,
  onClick,
  compact = false,
}: {
  title: string;
  detail: string;
  action?: string;
  onClick?: () => void;
  compact?: boolean;
}) {
  return (
    <div className={`dash-empty ${compact ? "compact" : ""}`}>
      <span className="dash-empty-icon"><Icon name="bird" /></span>
      <strong>{title}</strong>
      <p>{detail}</p>
      {action && onClick ? <button type="button" className="text-button" onClick={onClick}>{action} →</button> : null}
    </div>
  );
}

export function LoadingState({ label = "Loading dashboard…" }: { label?: string }) {
  return (
    <div className="dash-state" role="status" aria-live="polite">
      <span className="dash-spinner" aria-hidden="true" />
      <strong>{label}</strong>
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="dash-state error" role="alert">
      <strong>Dashboard could not be loaded</strong>
      <p>{message}</p>
      {onRetry ? <button type="button" className="button button-primary" onClick={onRetry}>Try again</button> : null}
    </div>
  );
}
