"use client";

import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { generateBatchCode, generateBatchCodeSuffix } from "@/lib/batches/batch-code";
import { dailyRecordCreateSchema } from "@/lib/validation/daily-records";
import { Icon } from "@/components/app-icon";
import { PasswordField } from "@/components/password-input";
import { MobileAccountMenu, type AppTab, type WorkspaceNavItem } from "@/components/mobile-navigation";
import { DashboardMobileNavigation } from "@/components/dashboards/navigation";
import {
  AccountantDashboard,
  InventoryOfficerDashboard,
  ManagerDashboard,
  OwnerDashboard,
  PlatformAdministratorDashboard,
  PoultryAttendantDashboard,
  VeterinarianDashboard,
  type RoleViewProps,
} from "@/components/dashboards/role-views";
import { RequestError, request } from "@/lib/client/request";
import { shortDate, todayInNairobi } from "@/lib/format";
import { localDateInTimeZone } from "@/lib/daily-monitoring/time";
import { getWorkspaceRedirectHref } from "@/lib/workspace-navigation";
import { useNotifications, type FarmNotification } from "@/lib/notifications/use-notifications";
import { NotificationsPage } from "@/components/notifications-page";
import { AttendantBatchPicker } from "@/components/attendant-batch-picker";
import { DailyMonitoringPanel } from "@/components/daily-monitoring-panel";
import type { PageMetadata } from "@/lib/api/pagination";
import type {
  DailyRecord,
  DashboardPayload,
  FarmBatch,
} from "@/lib/farm/types";
import { getAttendantBatchSelection, getDailyBatchDefault } from "@/lib/farm/attendant-batches";

const BatchesPage = dynamic(
  () => import("@/components/farm-list-pages").then((module) => module.BatchesPage),
  { loading: () => <div className="empty-inline">Loading batches…</div> },
);
const DailyPage = dynamic(
  () => import("@/components/farm-list-pages").then((module) => module.DailyPage),
  { loading: () => <div className="empty-inline">Loading daily records…</div> },
);
const GrowthRecordsPage = dynamic(
  () => import("@/components/growth-records-page").then((module) => module.GrowthRecordsPage),
  { loading: () => <div className="empty-inline">Loading flock growth records…</div> },
);
const RevenuePage = dynamic(
  () => import("@/components/revenue-page").then((module) => module.RevenuePage),
  { loading: () => <div className="empty-inline">Loading revenue ledger…</div> },
);
const CashbookPage = dynamic(
  () => import("@/components/cashbook-page").then((module) => module.CashbookPage),
  { loading: () => <div className="empty-inline">Loading cashbook…</div> },
);
const AuditPage = dynamic(
  () => import("@/components/audit-page").then((module) => module.AuditPage),
  { loading: () => <div className="empty-inline">Loading audit history…</div> },
);
const HealthIncidentsPage = dynamic(
  () => import("@/components/health-incidents-page").then((module) => module.HealthIncidentsPage),
  { loading: () => <div className="empty-inline">Loading health incidents…</div> },
);
const InventoryPage = dynamic(
  () => import("@/components/inventory-page").then((module) => module.InventoryPage),
  { loading: () => <div className="empty-inline">Loading inventory…</div> },
);
const BatchAssignmentsPage = dynamic(
  () => import("@/components/batch-assignments-page").then((module) => module.BatchAssignmentsPage),
  { loading: () => <div className="empty-inline">Loading batch assignments...</div> },
);
const ReportsPage = dynamic(
  () => import("@/components/reports-page").then((module) => module.ReportsPage),
  { loading: () => <div className="empty-inline">Loading reports…</div> },
);
type Farm = {
  id: string;
  name: string;
  currency: string;
  timezone: string;
  lifecycle_status: "active" | "suspended" | "pending_setup" | "pending_approval" | "rejected" | "archived";
  role: string;
};

type FarmApplication = {
  id: string;
  farm_id: string;
  status: string;
  farm_name: string;
  decision_reason: string | null;
  created_at: string;
  submitted_at: string | null;
  decided_at: string | null;
};

type PermissionDelegation = {
  id: string;
  user_id: string;
  permission_key: string;
  revoked_at: string | null;
};

function renderRoleDashboard(role: string, props: RoleViewProps) {
  switch (role) {
    case "owner":
      return <OwnerDashboard {...props} />;
    case "manager":
      return <ManagerDashboard {...props} />;
    case "accountant":
      return <AccountantDashboard {...props} />;
    case "attendant":
      return <PoultryAttendantDashboard {...props} />;
    case "veterinarian":
      return <VeterinarianDashboard {...props} />;
    case "inventory_officer":
      return <InventoryOfficerDashboard {...props} />;
    default:
      return <section className="welcome-card"><h1>Workspace access is unavailable</h1><p>This farm role is not recognized. Contact a farm owner for help.</p></section>;
  }
}

const DELEGABLE_MANAGER_PERMISSIONS = [
  ["staff.invite", "Invite eligible staff"],
  ["staff.assign_roles", "Assign eligible staff roles"],
  ["inventory.adjust", "Adjust inventory"],
  ["reports.export", "Export reports"],
] as const;

type Tab = AppTab;
const TAB_CHANGE_EVENT = "flockledger-tab-change";
const ACTIVE_FARM_STORAGE_KEY = "flockledger:active-farm-id";
const ACTIVE_BATCH_STORAGE_KEY_PREFIX = "flockledger:attendant-batch:";

function subscribeToTabChanges(onChange: () => void) {
  window.addEventListener("popstate", onChange);
  window.addEventListener(TAB_CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("popstate", onChange);
    window.removeEventListener(TAB_CHANGE_EVENT, onChange);
  };
}

function getTabFromLocation(): Tab {
  const tab = new URLSearchParams(window.location.search).get("tab");
  return tab === "batches" || tab === "daily" || tab === "performance" || tab === "health" || tab === "inventory"
    || tab === "revenue" || tab === "cashbook" || tab === "audit" || tab === "platform" || tab === "assignments" || tab === "notifications"
    || tab === "reports"
    ? tab
    : "overview";
}

function getServerTabSnapshot(): Tab {
  return "overview";
}

function navigateToTab(tab: Tab) {
  const url = new URL(window.location.href);
  if (tab === "overview") url.searchParams.delete("tab");
  else url.searchParams.set("tab", tab);
  window.history.pushState(null, "", url);
  window.dispatchEvent(new Event(TAB_CHANGE_EVENT));
}

async function requestAllPages<T>(url: string): Promise<T[]> {
  const parsedUrl = new URL(url, window.location.origin);
  const data: T[] = [];
  let page = 1;
  let hasMore = true;
  while (hasMore) {
    parsedUrl.searchParams.set("page", String(page));
    parsedUrl.searchParams.set("pageSize", "100");
    const result = await request<{ data: T[]; pagination: PageMetadata }>(
      `${parsedUrl.pathname}${parsedUrl.search}`,
    );
    data.push(...result.data);
    hasMore = result.pagination.hasMore;
    page += 1;
  }
  return data;
}

function normalizeFarm(row: unknown): Farm | null {
  if (!row || typeof row !== "object") return null;
  const entry = row as {
    farm_id?: string;
    role?: string;
    farms?: Omit<Farm, "role"> | Array<Omit<Farm, "role">> | null;
  };
  const farm = Array.isArray(entry.farms) ? entry.farms[0] : entry.farms;
  if (!farm?.id || !entry.role) return null;
  return { ...farm, role: entry.role };
}

function FarmPicker({
  farms,
  selectedFarmId,
  compact = false,
  canAddFarm,
  onSelect,
  onAddFarm,
}: {
  farms: Farm[];
  selectedFarmId: string;
  compact?: boolean;
  canAddFarm: boolean;
  onSelect: (farmId: string) => void;
  onAddFarm: () => void;
}) {
  const [open, setOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const selectedFarm = farms.find((farm) => farm.id === selectedFarmId);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !pickerRef.current?.contains(event.target)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div className={`farm-picker-control ${compact ? "mobile-farm-picker" : ""}`} ref={pickerRef}>
      <button
        ref={triggerRef}
        className="farm-picker"
        type="button"
        aria-label={`Select farm. Current farm: ${selectedFarm?.name ?? "none"}`}
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen((current) => !current)}
      >
        <span className="farm-avatar">{selectedFarm?.name.slice(0, 1).toUpperCase() ?? "F"}</span>
        <span className="farm-picker-name">{selectedFarm?.name ?? "Select a farm"}</span>
        <span className={`select-chevron ${open ? "open" : ""}`} aria-hidden="true" />
      </button>
      {open && (
        <div className="farm-dropdown" role="group" aria-label="Available farms">
          <span className="farm-dropdown-caption">YOUR FARMS</span>
          {farms.map((farm) => (
            <button
              className={`farm-dropdown-item ${farm.id === selectedFarmId ? "selected" : ""}`}
              type="button"
              key={farm.id}
              aria-pressed={farm.id === selectedFarmId}
              onClick={() => {
                onSelect(farm.id);
                setOpen(false);
                triggerRef.current?.focus();
              }}
            >
              <span className="farm-dropdown-avatar">{farm.name.slice(0, 1).toUpperCase()}</span>
              <span className="farm-dropdown-copy">
                <strong>{farm.name}</strong>
                <small>{farm.role} · {farm.lifecycle_status.replaceAll("_", " ")}</small>
              </span>
              {farm.id === selectedFarmId && <span className="farm-dropdown-check" aria-hidden="true">✓</span>}
            </button>
          ))}
          {canAddFarm && <>
            <div className="farm-dropdown-divider" />
            <button
              className="farm-dropdown-add"
              type="button"
              onClick={() => {
                setOpen(false);
                onAddFarm();
              }}
            >
              <span>Add new farm</span>
            </button>
          </>}
        </div>
      )}
    </div>
  );
}

export default function FlockLedgerApp({
  initialAuthMode = "sign-in",
  initialAuthError = "",
}: {
  initialAuthMode?: "sign-in" | "sign-up" | "forgot-password" | "reset-password";
  initialAuthError?: string;
}) {
  const router = useRouter();
  const isRecoveryMode = initialAuthMode === "forgot-password" || initialAuthMode === "reset-password";
  const [authenticated, setAuthenticated] = useState<boolean | null>(isRecoveryMode ? false : null);
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false);
  const [authMode, setAuthMode] = useState<"sign-in" | "sign-up" | "forgot-password" | "reset-password">(initialAuthMode);
  const [authError, setAuthError] = useState(initialAuthError);
  const [authNotice, setAuthNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [farms, setFarms] = useState<Farm[]>([]);
  const [farmListLoaded, setFarmListLoaded] = useState(false);
  const [farmApplications, setFarmApplications] = useState<FarmApplication[]>([]);
  const [farmBatches, setFarmBatches] = useState<FarmBatch[]>([]);
  const [attendantBatchId, setAttendantBatchId] = useState("");
  const [focusedBatchId, setFocusedBatchId] = useState("");
  const [farmId, setFarmId] = useState("");
  const [farmError, setFarmError] = useState("");
  const [teamMembers, setTeamMembers] = useState<Array<{ user_id: string; role: string; created_at: string; profiles?: { full_name: string | null } | null }>>([]);
  const [teamInvitations, setTeamInvitations] = useState<Array<{ id: string; email: string; role: string; status: string }>>([]);
  const [permissionDelegations, setPermissionDelegations] = useState<PermissionDelegation[]>([]);
  const [delegationManagerId, setDelegationManagerId] = useState("");
  const [delegationPermissions, setDelegationPermissions] = useState<string[]>([]);
  const [farmPermissionState, setFarmPermissionState] = useState<{ farmId: string; permissions: string[] } | null>(null);
  const [teamError, setTeamError] = useState("");
  const [teamNotice, setTeamNotice] = useState("");
  const [teamSetupLink, setTeamSetupLink] = useState("");
  const [teamTemporaryPassword, setTeamTemporaryPassword] = useState("");
  const invitationIdempotencyKey = useRef<string | null>(null);
  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [dailyRefreshVersion, setDailyRefreshVersion] = useState(0);
  const [dailyRecordLookup, setDailyRecordLookup] = useState<{
    key: string;
    record?: DailyRecord;
    error?: string;
  } | null>(null);
  const [batchType, setBatchType] = useState<"Broiler" | "Kienyeji">("Broiler");
  const [batchDatePlaced, setBatchDatePlaced] = useState("");
  const [batchHouse, setBatchHouse] = useState("");
  const [batchHouseIdentifier, setBatchHouseIdentifier] = useState("");
  const [batchCodeSuffix, setBatchCodeSuffix] = useState("");
  const [batchIdSettings, setBatchIdSettings] = useState<{
    configured: boolean;
    prefix: string | null;
    includeHouseIdentifier: boolean;
  } | null>(null);
  const [batchIdPrefix, setBatchIdPrefix] = useState("");
  const [batchIdIncludeHouse, setBatchIdIncludeHouse] = useState(false);
  const [batchIdPreview, setBatchIdPreview] = useState<{ key: string; code: string } | null>(null);
  const tab = useSyncExternalStore(
    subscribeToTabChanges,
    getTabFromLocation,
    getServerTabSnapshot,
  );
  const [dialog, setDialog] = useState<"batch" | "daily" | "farm" | "team" | null>(null);
  const [dialogError, setDialogError] = useState("");
  const farmRegistrationIdempotencyKey = useRef<string | null>(null);
  const [dailyBatchId, setDailyBatchId] = useState("");
  const [dailyRecordDate, setDailyRecordDate] = useState("");
  const [feedback, setFeedback] = useState("");
  const [pageError, setPageError] = useState("");
  const [loadingDashboard, setLoadingDashboard] = useState(true);
  const dashboardRequestId = useRef(0);
  const dialogCardRef = useRef<HTMLElement>(null);


  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(""), 5000);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  useEffect(() => {
    if (!pageError) return;
    const timer = window.setTimeout(() => setPageError(""), 5000);
    return () => window.clearTimeout(timer);
  }, [pageError]);

  useEffect(() => {
    if (authenticated !== true) return;
    let active = true;
    request<{ isPlatformAdmin: boolean }>("/api/platform/session")
      .then((result) => {
        if (active) setIsPlatformAdmin(result.isPlatformAdmin);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setIsPlatformAdmin(false);
        setPageError(error instanceof Error ? error.message : "Could not load platform access.");
      });
    return () => {
      active = false;
    };
  }, [authenticated]);

  useEffect(() => {
    if (authenticated !== true) return;
    const workspaceHref = getWorkspaceRedirectHref(window.location);
    if (workspaceHref) router.replace(workspaceHref);
  }, [authenticated, router]);

  useEffect(() => {
    if (!authNotice) return;
    const timer = window.setTimeout(() => setAuthNotice(""), 5000);
    return () => window.clearTimeout(timer);
  }, [authNotice]);

  useEffect(() => {
    if (!authError || authError === initialAuthError) return;
    const timer = window.setTimeout(() => setAuthError(""), 5000);
    return () => window.clearTimeout(timer);
  }, [authError, initialAuthError]);

  useEffect(() => {
    if (!dialogError) return;
    const timer = window.setTimeout(() => setDialogError(""), 5000);
    return () => window.clearTimeout(timer);
  }, [dialogError]);

  useEffect(() => {
    if (!dialog) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const frame = window.requestAnimationFrame(() => dialogCardRef.current?.focus());

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setDialog(null);
        return;
      }
      if (event.key !== "Tab" || !dialogCardRef.current) return;
      const focusable = Array.from(
        dialogCardRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.offsetParent !== null || element === document.activeElement);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogCardRef.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus();
    };
  }, [dialog]);

  useEffect(() => {
    if (!farmError) return;
    const timer = window.setTimeout(() => setFarmError(""), 5000);
    return () => window.clearTimeout(timer);
  }, [farmError]);

  const activeFarm = farms.find((farm) => farm.id === farmId) ?? null;
  const legacyBatchCode = useMemo(
    () => generateBatchCode(batchDatePlaced, batchCodeSuffix),
    [batchCodeSuffix, batchDatePlaced],
  );
  const batchIdPreviewKey = `${farmId}:${batchType}:${batchDatePlaced}:${batchHouseIdentifier.trim().toUpperCase()}:${batchIdSettings?.prefix ?? ""}:${batchIdSettings?.includeHouseIdentifier ?? false}`;
  const batchPreviewPending = Boolean(
    batchIdSettings?.configured
    && batchDatePlaced
    && (!batchIdSettings.includeHouseIdentifier || /^[A-Z0-9]{1,8}$/.test(batchHouseIdentifier.trim().toUpperCase()))
    && batchIdPreview?.key !== batchIdPreviewKey,
  );
  const generatedBatchCode = batchIdSettings?.configured
    ? batchIdPreview?.key === batchIdPreviewKey ? batchIdPreview.code : ""
    : legacyBatchCode;
  const batches = useMemo(() => dashboard?.data ?? [], [dashboard]);
  const runningBatches = farmBatches.filter((batch) => batch.status === "running");
  const dailyRecordLookupKey = `${farmId}:${dailyBatchId}:${dailyRecordDate}`;
  const existingDailyRecord = dailyRecordLookup?.key === dailyRecordLookupKey
    ? dailyRecordLookup.record
    : undefined;
  const dailyRecordLookupLoading = dialog === "daily"
    && Boolean(farmId && dailyBatchId && dailyRecordDate)
    && dailyRecordLookup?.key !== dailyRecordLookupKey;
  const dailyRecordLookupFailed = dailyRecordLookup?.key === dailyRecordLookupKey
    && Boolean(dailyRecordLookup.error);
  const farmIsActive = activeFarm?.lifecycle_status === "active";
  const notifications = useNotifications(farmId, authenticated === true && Boolean(activeFarm));
  const isFarmOwner = activeFarm?.role === "owner";
  const canRegisterFarm = authenticated === true && farmListLoaded
    && (farms.length === 0 || farms.some((farm) => farm.role === "owner"));
  const farmPermissions = farmPermissionState?.farmId === farmId ? farmPermissionState.permissions : [];
  const hasPermission = (permission: string) => isFarmOwner || farmPermissions.includes(permission);
  const canViewAudit = isFarmOwner || farmPermissions.some((permission) => permission.startsWith("audit.view."));
  const canViewReports = hasPermission("reports.view");
  const canManageReports = hasPermission("reports.manage");
  const canViewTeam = hasPermission("staff.view");
  const canInviteStaff = farmIsActive && hasPermission("staff.invite");
  const canAssignRoles = farmIsActive && hasPermission("staff.assign_roles");
  const canEditRecords = farmIsActive && hasPermission("production.record");
  const canCreateBatches = farmIsActive && hasPermission("batches.create");
  const canCloseBatches = farmIsActive && hasPermission("batches.close");
  const canViewFinance = hasPermission("finance.view");
  const canViewSales = hasPermission("sales.view") || canViewFinance;
  const canViewBatches = hasPermission("batches.view") || hasPermission("batches.view.assigned");
  const canViewDailyRecords = hasPermission("production.view") || hasPermission("production.record");
  const canViewInventory = farmIsActive && hasPermission("inventory.view");
  const canManageInventory = farmIsActive && hasPermission("inventory.manage");
  const canRequestInventoryAdjustment = farmIsActive && hasPermission("inventory.adjust.request");
  const canApproveInventoryAdjustment = farmIsActive && hasPermission("inventory.adjust");
  const canCreateSales = farmIsActive && hasPermission("finance.sales.create");
  const canRecordPayments = farmIsActive && hasPermission("finance.payments.record");
  const canViewHealth = hasPermission("health.view") || hasPermission("health.coordinate");
  const canCoordinateHealth = farmIsActive && hasPermission("health.coordinate");
  const canRecordClinical = farmIsActive
    && (isFarmOwner || activeFarm?.role === "veterinarian" && hasPermission("health.record"));

  useEffect(() => {
    if (dialog !== "batch" || !farmId) return;
    let current = true;
    request<{ data: { configured: boolean; prefix: string | null; includeHouseIdentifier: boolean } }>(
      `/api/farms/${encodeURIComponent(farmId)}/batch-id-settings`,
    ).then(({ data }) => {
      if (current) {
        setBatchIdSettings(data);
        setBatchIdPrefix(data.prefix ?? "");
        setBatchIdIncludeHouse(data.includeHouseIdentifier);
      }
    }).catch((error: unknown) => {
      if (current) {
        setBatchIdSettings(null);
        setDialogError(error instanceof Error ? error.message : "Could not load batch ID settings.");
      }
    });
    return () => { current = false; };
  }, [dialog, farmId]);

  useEffect(() => {
    if (dialog !== "batch" || !farmId || !batchIdSettings?.configured || !batchDatePlaced) return;
    if (batchIdSettings.includeHouseIdentifier && !/^[A-Z0-9]{1,8}$/.test(batchHouseIdentifier.trim().toUpperCase())) {
      return;
    }
    let current = true;
    const query = new URLSearchParams({ farmId, batchType, datePlaced: batchDatePlaced });
    if (batchIdSettings.includeHouseIdentifier) query.set("houseIdentifier", batchHouseIdentifier.trim().toUpperCase());
    request<{ data: { batchCode: string | null } }>(`/api/batches/preview?${query}`)
      .then(({ data }) => {
        if (current) {
          setBatchIdPreview(data.batchCode ? { key: batchIdPreviewKey, code: data.batchCode } : null);
        }
      }).catch((error: unknown) => {
        if (current) {
          setBatchIdPreview(null);
          setDialogError(error instanceof Error ? error.message : "Could not preview the batch ID.");
        }
      });
    return () => { current = false; };
  }, [dialog, farmId, batchIdSettings, batchDatePlaced, batchType, batchHouseIdentifier, batchIdPreviewKey]);
  const pendingInvitations = teamInvitations.filter((invitation) => invitation.status === "pending");
  const batchNames = useMemo(() => new Map([
    ...batches.map((batch) => [batch.batch_id, batch.batch_code] as const),
    ...farmBatches.map((batch) => [batch.id, batch.batch_code] as const),
  ]), [batches, farmBatches]);

  const workspaceRole = activeFarm?.role ?? "member";
  const selectedAttendantBatch = workspaceRole === "attendant"
    ? farmBatches.find((batch) => batch.id === attendantBatchId) ?? null
    : null;

  function selectAttendantBatch(batchId: string) {
    if (workspaceRole !== "attendant" || !farmBatches.some((batch) => batch.id === batchId)) return;
    setAttendantBatchId(batchId);
    setFocusedBatchId(batchId);
    setDailyBatchId(batchId);
    window.localStorage.setItem(`${ACTIVE_BATCH_STORAGE_KEY_PREFIX}${farmId}`, batchId);
  }

  const workspaceNavItems: WorkspaceNavItem[] = [
    {
      id: "overview",
      label: workspaceRole === "attendant" ? "My work" : workspaceRole === "veterinarian" ? "Health overview" : workspaceRole === "accountant" ? "Finance overview" : workspaceRole === "inventory_officer" ? "Stock overview" : "Overview",
      icon: "overview",
    },
    ...(canViewBatches ? [{ id: "batches" as const, label: workspaceRole === "attendant" ? "My batches" : "Flock batches", icon: "batch" as const }] : []),
    ...(canViewDailyRecords ? [{ id: "daily" as const, label: workspaceRole === "attendant" ? "Daily log" : "Daily records", icon: "daily" as const }] : []),
    ...(canViewDailyRecords ? [{ id: "performance" as const, label: "Weights & brooding", icon: "feed" as const }] : []),
    ...(canViewHealth ? [{ id: "health" as const, label: workspaceRole === "veterinarian" ? "Clinical & biosecurity" : "Health incidents", icon: "health" as const }] : []),
    ...(canViewInventory ? [{ id: "inventory" as const, label: workspaceRole === "inventory_officer" ? "Stock control" : "Inventory", icon: "feed" as const }] : []),
    ...(canViewSales ? [{ id: "revenue" as const, label: workspaceRole === "accountant" ? "Revenue & receipts" : workspaceRole === "manager" ? "Sales activity" : "Revenue & cash", icon: "sales" as const }] : []),
    ...(canViewFinance ? [{ id: "cashbook" as const, label: "Cashbook", icon: "cash" as const }] : []),
    ...(canViewAudit ? [{ id: "audit" as const, label: workspaceRole === "accountant" ? "Financial audit" : "Audit history", icon: "sales" as const }] : []),
    ...(canViewReports ? [{ id: "reports" as const, label: workspaceRole === "accountant" ? "Financial reports" : "Reports", icon: "report" as const }] : []),
    { id: "notifications", label: "Notifications", icon: "notification" },
    ...(isPlatformAdmin ? [{ id: "platform" as const, label: "Platform administration", icon: "overview" as const }] : []),
  ];
  const mobileTabOrder: AppTab[] = workspaceRole === "attendant"
    ? ["overview", "batches", "daily", "health", "reports"]
    : workspaceRole === "veterinarian"
      ? ["overview", "health", "batches", "reports"]
      : workspaceRole === "inventory_officer"
        ? ["overview", "inventory", "reports"]
        : workspaceRole === "accountant"
          ? ["overview", "revenue", "batches", "audit", "reports"]
          : ["overview", "batches", "daily", "inventory", "revenue", "reports"];
  const mobileNavItems = mobileTabOrder
    .map((id) => workspaceNavItems.find((item) => item.id === id))
    .filter((item): item is WorkspaceNavItem => Boolean(item));

  useEffect(() => {
    if (authenticated !== true || !farmId) {
      return;
    }

    let active = true;
    request<{ data: string[] }>(`/api/farms/${encodeURIComponent(farmId)}/permissions`)
      .then((result) => {
        if (active) setFarmPermissionState({ farmId, permissions: result.data });
      })
      .catch((error: unknown) => {
        if (!active) return;
        setFarmPermissionState({ farmId, permissions: [] });
        setPageError(error instanceof Error ? error.message : "Could not load farm permissions.");
      });

    return () => {
      active = false;
    };
  }, [authenticated, farmId]);

  useEffect(() => {
    if (dialog !== "daily" || !farmId || !dailyBatchId || !dailyRecordDate) return;

    let active = true;
    const controller = new AbortController();
    const params = new URLSearchParams({
      farmId,
      batchId: dailyBatchId,
      from: dailyRecordDate,
      to: dailyRecordDate,
      page: "1",
      pageSize: "1",
    });
    request<{ data: DailyRecord[] }>(`/api/daily-records?${params.toString()}`, {
      signal: controller.signal,
    }).then((result) => {
      if (active) setDailyRecordLookup({
        key: dailyRecordLookupKey,
        record: result.data[0],
      });
    }).catch((error: unknown) => {
      if (active) {
        const message = error instanceof Error ? error.message : "Could not check the existing daily record.";
        setDailyRecordLookup({ key: dailyRecordLookupKey, error: message });
        setDialogError(message);
      }
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [dailyBatchId, dailyRecordDate, dailyRecordLookupKey, dialog, farmId]);

  function openDialog(
    nextDialog: "batch" | "daily" | "farm" | "team",
    dailyDefaults?: { batchId: string; recordDate: string },
  ) {
    setDialogError("");
    setFarmError("");
    setTeamError("");
    setTeamNotice("");
    if (nextDialog === "farm" && !canRegisterFarm) {
      setFeedback("Only a farm owner can create or add another farm.");
      return;
    }
    if (nextDialog === "team" && !canViewTeam) {
      setFeedback("Your farm role does not include team access.");
      return;
    }
    if (nextDialog === "daily") {
      setDailyBatchId(dailyDefaults?.batchId ?? getDailyBatchDefault(
        workspaceRole,
        attendantBatchId,
        runningBatches.map((batch) => batch.id),
      ));
      setDailyRecordDate(dailyDefaults?.recordDate ?? localDateInTimeZone(new Date(), activeFarm?.timezone ?? "Africa/Nairobi"));
    }
    if (nextDialog === "batch") {
      setBatchType("Broiler");
      setBatchDatePlaced(todayInNairobi());
      setBatchHouse("");
      setBatchHouseIdentifier("");
      setBatchCodeSuffix(generateBatchCodeSuffix());
      setBatchIdSettings(null);
      setBatchIdPreview(null);
    }
    setDialog(nextDialog);
  }

  async function saveBatchIdSettings() {
    if (!activeFarm || !isFarmOwner) return;
    setBusy(true);
    setDialogError("");
    try {
      const { data } = await request<{ data: { configured: boolean; prefix: string; includeHouseIdentifier: boolean } }>(
        `/api/farms/${encodeURIComponent(activeFarm.id)}/batch-id-settings`,
        {
          method: "PUT",
          body: JSON.stringify({ prefix: batchIdPrefix.trim().toUpperCase(), includeHouseIdentifier: batchIdIncludeHouse }),
        },
      );
      setBatchIdSettings(data);
      setBatchIdPreview(null);
      setFeedback("Batch ID settings saved.");
    } catch (error) {
      setDialogError(error instanceof Error ? error.message : "Could not save batch ID settings.");
    } finally {
      setBusy(false);
    }
  }

  function handleFarmSelection(nextFarmId: string) {
    if (nextFarmId === farmId) return;
    dashboardRequestId.current += 1;
    setLoadingDashboard(true);
    setDashboard(null);
    setFarmBatches([]);
    setPageError("");
    setFeedback("");
    setFarmId(nextFarmId);
    navigateToTab("overview");
  }

  const loadFarms = useCallback(async (preferredFarmId?: string) => {
    setFarmListLoaded(false);
    setLoadingDashboard(true);
    await request<{ data: { accepted: number } }>("/api/invitations/accept", { method: "POST" }).catch(() => undefined);
    const [farmRows, applicationRows] = await Promise.all([
      requestAllPages<unknown>(`${window.location.origin}/api/farms`),
      requestAllPages<FarmApplication>(`${window.location.origin}/api/farm-applications`),
    ]);
    const loadedFarms = farmRows.map(normalizeFarm).filter((farm): farm is Farm => farm !== null);
    const savedFarmId = preferredFarmId ?? window.localStorage.getItem(ACTIVE_FARM_STORAGE_KEY);
    setFarms(loadedFarms);
    setFarmApplications(applicationRows);
    setFarmListLoaded(true);
    setFarmBatches([]);
    setDashboard(null);
    setFarmId((current) =>
      loadedFarms.find((farm) => farm.id === savedFarmId)?.id
      ?? loadedFarms.find((farm) => farm.id === current)?.id
      ?? loadedFarms[0]?.id
      ?? "",
    );
    setAuthenticated(true);
    return loadedFarms;
  }, []);

  useEffect(() => {
    if (isRecoveryMode) return;
    let active = true;
    request<{ data: { accepted: number } }>("/api/invitations/accept", { method: "POST" })
      .catch(() => ({ data: { accepted: 0 } }))
      .then(() => Promise.all([
        requestAllPages<unknown>(`${window.location.origin}/api/farms`),
        requestAllPages<FarmApplication>(`${window.location.origin}/api/farm-applications`),
      ]))
      .then(([farmRows, applicationRows]) => {
        if (!active) return;
        const loadedFarms = farmRows.map(normalizeFarm).filter((farm): farm is Farm => farm !== null);
        const savedFarmId = window.localStorage.getItem(ACTIVE_FARM_STORAGE_KEY);
        setFarms(loadedFarms);
        setFarmApplications(applicationRows);
        setFarmListLoaded(true);
        setFarmId(
          loadedFarms.find((farm) => farm.id === savedFarmId)?.id
          ?? loadedFarms[0]?.id
          ?? "",
        );
        setAuthenticated(true);
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (error instanceof RequestError && error.status === 401) {
          setAuthenticated(false);
          setIsPlatformAdmin(false);
          return;
        }
        setPageError(error instanceof Error ? error.message : "Could not load your farms.");
        setAuthenticated(true);
      });
    return () => {
      active = false;
    };
  }, [isRecoveryMode]);

  useEffect(() => {
    if (farmId) window.localStorage.setItem(ACTIVE_FARM_STORAGE_KEY, farmId);
  }, [farmId]);

  const refreshDashboard = useCallback(async (selectedFarmId: string) => {
    const requestId = ++dashboardRequestId.current;
    const [dashboardResult, batchesResult, dailyResult] = await Promise.allSettled([
      request<DashboardPayload>(
        `/api/dashboard?farmId=${encodeURIComponent(selectedFarmId)}&pageSize=25`,
      ),
      requestAllPages<FarmBatch>(
        `/api/batches?farmId=${encodeURIComponent(selectedFarmId)}`,
      ),
      requestAllPages<DailyRecord>(
        `/api/daily-records?farmId=${encodeURIComponent(selectedFarmId)}&from=${todayInNairobi()}&to=${todayInNairobi()}`,
      ),
    ]);
    if (requestId !== dashboardRequestId.current) return;

    const errors: string[] = [];
    if (dashboardResult.status === "fulfilled") {
      setDashboard(dashboardResult.value);
    } else {
      setDashboard(null);
      errors.push(dashboardResult.reason instanceof Error
        ? dashboardResult.reason.message
        : "Could not load farm performance.");
    }
    if (batchesResult.status === "fulfilled") {
      setFarmBatches(batchesResult.value);
    } else {
      setFarmBatches([]);
      errors.push(batchesResult.reason instanceof Error
        ? batchesResult.reason.message
        : "Could not load farm batches.");
    }
    if (farms.find((farm) => farm.id === selectedFarmId)?.role === "attendant") {
      const assignedBatches = batchesResult.status === "fulfilled" ? batchesResult.value : [];
      const storageKey = `${ACTIVE_BATCH_STORAGE_KEY_PREFIX}${selectedFarmId}`;
      const selectedBatchId = getAttendantBatchSelection(
        assignedBatches,
        window.localStorage.getItem(storageKey),
      );
      setAttendantBatchId(selectedBatchId);
      setFocusedBatchId(selectedBatchId);
      setDailyBatchId(selectedBatchId);
      if (batchesResult.status === "fulfilled") {
        if (selectedBatchId) window.localStorage.setItem(storageKey, selectedBatchId);
        else window.localStorage.removeItem(storageKey);
      }
    }
    if (dailyResult.status === "fulfilled") {
      setDailyRefreshVersion((version) => version + 1);
    } else {
        errors.push(dailyResult.reason instanceof Error
        ? dailyResult.reason.message
        : "Could not load daily records.");
    }
    setPageError(errors[0] ?? "");
    setLoadingDashboard(false);
  }, [farms]);

  useEffect(() => {
    let active = true;
    if (authenticated && farmId) {
      void Promise.resolve().then(() => {
        if (active) void refreshDashboard(farmId);
      });
    }
    return () => {
      active = false;
    };
  }, [authenticated, farmId, refreshDashboard]);

  async function handleAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setAuthError("");
    setAuthNotice("");
    const formData = new FormData(event.currentTarget);

    try {
      if (authMode === "forgot-password") {
        await request("/api/auth/password-reset", {
          method: "POST",
          body: JSON.stringify({ email: String(formData.get("email") ?? "") }),
        });
        setAuthNotice("If an account exists for that email, we'll send a password reset link.");
        return;
      }

      if (authMode === "reset-password") {
        const password = String(formData.get("password") ?? "");
        const confirmPassword = String(formData.get("confirmPassword") ?? "");
        if (password !== confirmPassword) {
          setAuthError("The passwords do not match.");
          return;
        }
        await request("/api/auth/password-update", {
          method: "POST",
          body: JSON.stringify({ password }),
        });
        router.replace("/app");
        return;
      }

      const body: Record<string, string> = {
        email: String(formData.get("email") ?? ""),
        password: String(formData.get("password") ?? ""),
      };
      if (authMode === "sign-up") body.fullName = String(formData.get("fullName") ?? "");

      const result = await request<{ data: { emailConfirmationRequired?: boolean; requiresPasswordChange?: boolean } }>(
        `/api/auth/${authMode}`,
        { method: "POST", body: JSON.stringify(body) },
      );
      if (authMode === "sign-up" && result.data.emailConfirmationRequired) {
        setAuthNotice("Account created. Confirm your email, then sign in to continue.");
        setAuthMode("sign-in");
        return;
      }
      if (result.data.requiresPasswordChange) {
        router.push("/staff/setup?change_password=1");
        return;
      }
      await loadFarms();
    } catch (error) {
      if (authMode === "reset-password" && error instanceof RequestError && error.status === 401) {
        setAuthError("That reset link is invalid or expired. Request a new one.");
      } else {
        setAuthError(error instanceof Error ? error.message : "Could not complete authentication.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut() {
    setBusy(true);
    try {
      await request("/api/auth/sign-out", { method: "POST" });
      setAuthenticated(false);
      setFarms([]);
      setFarmListLoaded(false);
      setFarmBatches([]);
      setFarmId("");
      setDashboard(null);
      setAuthNotice("You have been signed out.");
      router.replace("/login");
    } catch (error) {
      setPageError(error instanceof Error ? error.message : "Could not sign out.");
    } finally {
      setBusy(false);
    }
  }

  async function handleFarmCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canRegisterFarm) {
      setFarmError("Only an owner can add another farm. Register your first farm to become its owner.");
      return;
    }
    setBusy(true);
    setFarmError("");
    const form = new FormData(event.currentTarget);
    const name = String(form.get("farmName") ?? "").trim();
    const openingCashBalanceKes = Number(form.get("openingBalance") || 0);
    farmRegistrationIdempotencyKey.current ??= crypto.randomUUID();
    try {
      const result = await request<{ data: { id: string; farmId: string; status: string; role: string } }>("/api/farms", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": farmRegistrationIdempotencyKey.current,
        },
        body: JSON.stringify({ name, openingCashBalanceKes }),
      });
      setDialog(null);
      try {
        await loadFarms(result.data.farmId);
      } catch (error) {
        setLoadingDashboard(false);
        setPageError(
          error instanceof Error
            ? `Farm was registered, but the workspace could not be refreshed. ${error.message}`
            : "Farm was registered, but the workspace could not be refreshed. Reload the page.",
        );
        return;
      }
      farmRegistrationIdempotencyKey.current = null;
      setFeedback(`Farm ${name} is ready. Your account is its owner.`);
    } catch (error) {
      setFarmError(error instanceof Error ? error.message : "Could not create farm.");
    } finally {
      setBusy(false);
    }
  }

  async function loadTeam() {
    if (!activeFarm || !canViewTeam) return;
    setTeamError("");
    setTeamNotice("");
    setBusy(true);
    try {
      const membersResult = await requestAllPages<{ user_id: string; role: string; created_at: string }>(
        `${window.location.origin}/api/farms/${encodeURIComponent(activeFarm.id)}/members`,
      );
      const invitationsResult = canInviteStaff
        ? await requestAllPages<{ id: string; email: string; role: string; status: string }>(
          `${window.location.origin}/api/farms/${encodeURIComponent(activeFarm.id)}/invitations`,
        )
        : [];
      setTeamMembers(membersResult);
      setTeamInvitations(invitationsResult);
      if (isFarmOwner) {
        const { data: delegationData } = await request<{ data: PermissionDelegation[] }>(
          `/api/farms/${encodeURIComponent(activeFarm.id)}/permission-delegations`,
        );
        setPermissionDelegations(delegationData);
        const firstManager = membersResult.find((member) => member.role === "manager")?.user_id ?? "";
        setDelegationManagerId((current) => current || firstManager);
        const selectedManager = delegationManagerId || firstManager;
        setDelegationPermissions(delegationData
          .filter((entry) => entry.user_id === selectedManager && !entry.revoked_at)
          .map((entry) => entry.permission_key));
      }
    } catch (error) {
      setTeamError(error instanceof Error ? error.message : "Could not load team details.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveManagerPermissions() {
    if (!activeFarm || !isFarmOwner || !delegationManagerId) return;
    setTeamError("");
    setTeamNotice("");
    setBusy(true);
    try {
      await request(`/api/farms/${encodeURIComponent(activeFarm.id)}/permission-delegations`, {
        method: "PUT",
        body: JSON.stringify({
          managerUserId: delegationManagerId,
          permissions: delegationPermissions,
        }),
      });
      setTeamNotice("Manager permissions updated.");
      await loadTeam();
    } catch (error) {
      setTeamError(error instanceof Error ? error.message : "Could not update manager permissions.");
      setBusy(false);
    }
  }

  async function handleInviteMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeFarm || !canInviteStaff) return;
    const formElement = event.currentTarget;
    setTeamError("");
    setTeamNotice("");
    setTeamSetupLink("");
    setTeamTemporaryPassword("");
    const form = new FormData(formElement);
    setBusy(true);
    const idempotencyKey = invitationIdempotencyKey.current ?? crypto.randomUUID();
    invitationIdempotencyKey.current = idempotencyKey;
    try {
      const result = await request<{ data: { id: string; setupUrl?: string; temporaryPassword?: string } }>(
        `/api/farms/${encodeURIComponent(activeFarm.id)}/invitations`,
        {
          method: "POST",
          headers: { "Idempotency-Key": idempotencyKey },
          body: JSON.stringify({
            email: String(form.get("email") ?? ""),
            fullName: String(form.get("fullName") ?? "").trim() || undefined,
            role: String(form.get("role") ?? "attendant"),
            password: String(form.get("password") ?? ""),
          }),
        },
      );
      invitationIdempotencyKey.current = null;
      formElement.reset();
      setTeamSetupLink(result.data.setupUrl ?? "");
      setTeamTemporaryPassword(result.data.temporaryPassword ?? "");
      setTeamNotice("Staff account created. Send the setup link and temporary password securely.");
      await loadTeam();
    } catch (error) {
      if (
        error instanceof RequestError
        && error.status > 0
        && error.status < 500
        && !error.message.includes("already been processed or is still in progress")
      ) {
        invitationIdempotencyKey.current = null;
      }
      setTeamError(error instanceof Error ? error.message : "Could not create invitation.");
      setBusy(false);
    }
  }

  async function handleUpdateMemberRole(userId: string, role: "manager" | "attendant" | "accountant" | "veterinarian" | "inventory_officer" | "owner") {
    if (!activeFarm || !canAssignRoles) return;
    setTeamError("");
    setTeamNotice("");
    setBusy(true);
    try {
      await request(`/api/farms/${encodeURIComponent(activeFarm.id)}/members`, {
        method: "PATCH",
        body: JSON.stringify({ userId, role }),
      });
      setTeamNotice("Member role updated.");
      await loadTeam();
    } catch (error) {
      setTeamError(error instanceof Error ? error.message : "Could not update member role.");
      setBusy(false);
    }
  }

  async function handleRemoveMember(userId: string) {
    if (!activeFarm || !isFarmOwner) return;
    setTeamError("");
    setTeamNotice("");
    setBusy(true);
    try {
      await request(
        `/api/farms/${encodeURIComponent(activeFarm.id)}/members?userId=${encodeURIComponent(userId)}`,
        { method: "DELETE" },
      );
      setTeamNotice("Member removed.");
      await loadTeam();
    } catch (error) {
      setTeamError(error instanceof Error ? error.message : "Could not remove member.");
      setBusy(false);
    }
  }

  async function handleBatchCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeFarm) return;
    if (!generatedBatchCode) {
      setDialogError("Choose a valid placement date to generate the batch ID.");
      return;
    }
    setBusy(true);
    setFeedback("");
    setPageError("");
    const form = new FormData(event.currentTarget);
    const body = {
      farmId: activeFarm.id,
      batchCode: batchIdSettings?.configured ? undefined : legacyBatchCode,
      houseIdentifier: batchIdSettings?.configured && batchIdSettings.includeHouseIdentifier
        ? batchHouseIdentifier.trim().toUpperCase()
        : null,
      batchType,
      house: String(form.get("house") ?? "").trim() || null,
      rearingSystem: String(form.get("rearingSystem") ?? "").trim() || null,
      datePlaced: String(form.get("datePlaced") ?? ""),
      source: String(form.get("source") ?? "").trim() || null,
      strain: String(form.get("strain") ?? "").trim(),
      chicksOrdered: Number(form.get("chicksOrdered") || 0),
      chicksReceived: Number(form.get("chicksReceived") || 0),
    };
    try {
      const created = await request<{ data: { batch_code: string } }>("/api/batches", {
        method: "POST",
        body: JSON.stringify(body),
      });
      setDialog(null);
      setFeedback(`Batch ${created.data.batch_code} created successfully.`);
      await refreshDashboard(activeFarm.id);
    } catch (error) {
      if (error instanceof RequestError && error.status === 409) {
        setBatchCodeSuffix(generateBatchCodeSuffix());
        await refreshDashboard(activeFarm.id);
        setDialogError(`${error.message} A new batch ID was generated; submit again.`);
      } else {
        setDialogError(error instanceof Error ? error.message : "Could not create batch.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleDailyCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeFarm) return;
    setFeedback("");
    setPageError("");
    const form = new FormData(event.currentTarget);
    const nullableNumber = (key: string) => {
      const value = String(form.get(key) ?? "").trim();
      return value ? Number(value) : null;
    };
    const changes = {
      recordDate: String(form.get("recordDate") ?? ""),
      dead: Number(form.get("dead") || 0),
      culled: Number(form.get("culled") || 0),
      feedGivenKg: Number(form.get("feedGivenKg") || 0),
      feedLeftKg: Number(form.get("feedLeftKg") || 0),
      waterLiters: Number(form.get("waterLiters") || 0),
      tempMinC: nullableNumber("tempMinC"),
      tempMaxC: nullableNumber("tempMaxC"),
      litter: String(form.get("litter") ?? "").trim() || null,
      initials: String(form.get("initials") ?? "").trim() || null,
      remarks: String(form.get("remarks") ?? "").trim() || null,
    };
    const body = {
      farmId: activeFarm.id,
      batchId: String(form.get("batchId") ?? ""),
      ...changes,
    };
    const parsedBody = dailyRecordCreateSchema.safeParse(body);
    if (!parsedBody.success) {
      setDialogError(parsedBody.error.issues.map((issue) => issue.message).join(" "));
      return;
    }
    const existing = existingDailyRecord;
    setBusy(true);
    try {
      if (existing) {
        if (!canEditRecords) {
          setDialogError("A daily record already exists for this batch and date. Ask a farm manager to update it.");
          return;
        }
        await request(`/api/records/daily-records/${existing.id}`, {
          method: "PATCH",
          body: JSON.stringify({ farmId: activeFarm.id, changes }),
        });
      } else {
        await request("/api/daily-records", { method: "POST", body: JSON.stringify(body) });
      }
      setDialog(null);
      setFeedback(existing ? "Daily record updated and audit logged." : "Daily record saved.");
      await refreshDashboard(activeFarm.id);
    } catch (error) {
      setDialogError(error instanceof Error ? error.message : "Could not save daily record.");
    } finally {
      setBusy(false);
    }
  }

  if (authenticated === null) {
    return (
      <main className="loading-screen" aria-live="polite">
        <div className="loading-mark"><Icon name="bird" /></div>
        <p>Opening your farm workspace…</p>
      </main>
    );
  }

  if (!authenticated || authMode === "forgot-password" || authMode === "reset-password") {
    return (
      <main className="auth-page">
        <section className="auth-story">
          <Link className="brand-lockup" href="/" aria-label="FlockLedger home">
            <span className="brand-mark"><Icon name="bird" /></span>
            <span>FlockLedger</span>
          </Link>
          <div className="auth-story-copy">
            <p className="eyebrow">Good records grow good farms</p>
            <h1>Your whole flock,<br />in good hands.</h1>
            <p className="story-description">
              One calm workspace for your poultry batches, daily records, flock health, and farm finances.
            </p>
            <div className="story-note">
              <span className="story-note-icon"><Icon name="sales" /></span>
              <span><strong>Made for the work on your farm</strong><small>Clear records. Better decisions. One day at a time.</small></span>
            </div>
          </div>
          <p className="auth-footer">Private farm records · KES · Africa/Nairobi</p>
        </section>
        <section className="auth-panel">
          <div className="auth-form-wrap">
            <p className="eyebrow">
              {authMode === "sign-in"
                ? "Welcome back"
                : authMode === "sign-up"
                  ? "Get started"
                  : authMode === "forgot-password"
                    ? "Account recovery"
                    : "Choose a new password"}
            </p>
            <h2>
              {authMode === "sign-in"
                ? "Sign in to your farm"
                : authMode === "sign-up"
                  ? "Create your account"
                  : authMode === "forgot-password"
                    ? "Forgot your password?"
                    : "Reset your password"}
            </h2>
            <p className="muted-copy">
              {authMode === "sign-in"
                ? "Your records are right where you left them."
                : authMode === "sign-up"
                  ? "Set up your account to start managing your poultry records."
                  : authMode === "forgot-password"
                    ? "Enter the email linked to your account and we’ll send recovery instructions if it’s registered."
                    : "Enter and confirm a new password for your account."}
            </p>
            {authNotice && <div className="notice success-notice" role="status">{authNotice}</div>}
            {authError && <div className="notice error-notice" role="alert">{authError}</div>}
            <form className="form-stack auth-form" onSubmit={handleAuth}>
              {authMode === "sign-up" && (
                <label>
                  Full name
                  <input name="fullName" autoComplete="name" required maxLength={128} placeholder="Your name" />
                </label>
              )}
              {authMode !== "reset-password" && (
                <label>
                  Email address
                  <input name="email" type="email" autoComplete="email" required placeholder="you@example.com" />
                </label>
              )}
              {(authMode === "sign-in" || authMode === "sign-up" || authMode === "reset-password") && (
                <PasswordField
                  label={authMode === "reset-password" ? "New password" : "Password"}
                  name="password"
                  autoComplete={authMode === "sign-in" ? "current-password" : "new-password"}
                  required
                  minLength={authMode === "sign-in" ? 1 : 8}
                  maxLength={128}
                  placeholder={authMode === "sign-in" ? "Enter your password" : "At least 8 characters"}
                />
              )}
              {authMode === "reset-password" && (
                <PasswordField label="Confirm new password" name="confirmPassword" autoComplete="new-password" required minLength={8} maxLength={128} />
              )}
              {authMode === "sign-in" && (
                <p className="auth-forgot-link"><Link href="/forgot-password">Forgot password?</Link></p>
              )}
              <button className="button button-primary button-wide" type="submit" disabled={busy}>
                {busy
                  ? "Please wait…"
                  : authMode === "sign-in"
                    ? "Sign in"
                    : authMode === "sign-up"
                      ? "Create account"
                      : authMode === "forgot-password"
                        ? "Send reset link"
                        : "Update password"}
              </button>
            </form>
            {authMode === "sign-in" || authMode === "sign-up" ? (
              <p className="auth-switch">
                {authMode === "sign-in" ? "New to FlockLedger?" : "Already have an account?"}{" "}
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode(authMode === "sign-in" ? "sign-up" : "sign-in");
                    setAuthError("");
                    setAuthNotice("");
                  }}
                >
                  {authMode === "sign-in" ? "Create an account" : "Sign in"}
                </button>
              </p>
            ) : (
              <p className="auth-switch"><Link href="/login">Back to sign in</Link></p>
            )}
          </div>
          <p className="auth-legal">Your farm data is private and protected by role-based access.</p>
        </section>
      </main>
    );
  }

  const selectedTabTitle = tab === "assignments" ? "Batch assignments" : workspaceNavItems.find((item) => item.id === tab)?.label ?? "Overview";

  function openNotification(notification: FarmNotification) {
    if (!notification.read_at) void notifications.markRead(notification.id);
    const targetTab = new URL(notification.href, window.location.origin).searchParams.get("tab");
    const allowedTabs: AppTab[] = ["overview", "batches", "daily", "performance", "health", "inventory", "revenue", "cashbook", "audit", "notifications"];
    navigateToTab(targetTab && allowedTabs.includes(targetTab as AppTab) ? targetTab as AppTab : "notifications");
  }

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <Link className="brand-lockup sidebar-brand" href="/" aria-label="FlockLedger home">
          <span className="brand-mark"><Icon name="bird" /></span>
          <span>FlockLedger</span>
        </Link>
        <div className="farm-picker-wrap">
          <span className="nav-caption">{workspaceRole === "attendant" ? "YOUR BATCHES" : "YOUR FARM"}</span>
          {workspaceRole === "attendant" ? (
            <AttendantBatchPicker
              batches={farmBatches}
              selectedBatchId={attendantBatchId}
              loading={loadingDashboard}
              onSelect={selectAttendantBatch}
            />
          ) : farms.length > 0 ? (
            <FarmPicker farms={farms} selectedFarmId={farmId} canAddFarm={canRegisterFarm} onSelect={handleFarmSelection} onAddFarm={() => openDialog("farm")} />
          ) : (
            canRegisterFarm && <button className="farm-picker add-farm-picker" type="button" onClick={() => openDialog("farm")}>
              <span>Register new farm</span>
            </button>
          )}
          {farms.length > 0 && <span className="farm-role">{activeFarm?.role} account</span>}
        </div>
        <nav className="side-nav" aria-label="Main navigation">
          <span className="nav-caption">WORKSPACE</span>
          {workspaceNavItems.map(({ id, label, icon }) => (
            <button
              className={`nav-link ${tab === id ? "active" : ""}`}
              type="button"
              key={id}
              aria-label={label}
              aria-current={tab === id ? "page" : undefined}
              title={label}
              onClick={() => navigateToTab(id)}
            >
              <span className="nav-icon"><Icon name={icon} /></span>
              <span className="nav-label">{label}</span>
              {id === "batches" && runningBatches.length > 0 && <span className="nav-count" aria-label={`${runningBatches.length} active batches`}>{runningBatches.length}</span>}
              {id === "notifications" && notifications.unreadCount > 0 && <span className="nav-count notification-nav-count" aria-label={`${notifications.unreadCount} unread notifications`}>{notifications.unreadCount > 99 ? "99+" : notifications.unreadCount}</span>}
            </button>
          ))}
          {canViewTeam && (
            <button
              className="nav-link"
              type="button"
              aria-label="Manage team"
              title="Manage team"
              onClick={() => {
                openDialog("team");
                void loadTeam();
              }}
            >
              <span className="nav-icon"><Icon name="bird" /></span>
              <span className="nav-label">Team</span>
            </button>
          )}
          <button
            className="nav-link sidebar-signout"
            type="button"
            onClick={handleSignOut}
            disabled={busy}
            aria-label="Sign out"
            title="Sign out"
          >
            <span className="nav-icon" aria-hidden="true">
              <svg width={17} height={17} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path d="M10 5H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h5" />
                <path d="M14 8l4 4-4 4M18 12H8" />
              </svg>
            </span>
            Sign out
          </button>
        </nav>
        <div className="sidebar-bottom">
          <button className="profile-button" type="button" aria-label="Sign out" title="Sign out" onClick={handleSignOut} disabled={busy}>
            <span className="profile-avatar">{activeFarm?.role?.slice(0, 1).toUpperCase() ?? "F"}</span>
            <span className="profile-text"><strong>{activeFarm?.role ?? "Farm member"}</strong><small>Sign out</small></span>
            <span className="profile-arrow" aria-hidden="true">↗</span>
          </button>
        </div>
      </aside>

      <section className="main-panel">
        <header className="topbar">
          <div className="breadcrumb"><span>Workspace</span><span className="crumb-separator">/</span><strong>{selectedTabTitle}</strong></div>
          <div className="topbar-actions">
            <span className="date-chip"><span className="status-dot" />{shortDate(todayInNairobi())}</span>
            <button className="notification-bell" type="button" aria-label={`Notifications${notifications.unreadCount ? `, ${notifications.unreadCount} unread` : ""}`} title="Notifications" onClick={() => navigateToTab("notifications")}>
              <Icon name="notification" />
              {notifications.unreadCount > 0 && <span>{notifications.unreadCount > 99 ? "99+" : notifications.unreadCount}</span>}
            </button>
            <div className="topbar-farm-picker">
              {workspaceRole === "attendant" ? <div className="topbar-picker-controls">
                {farms.length > 0 ? (
                  <FarmPicker farms={farms} selectedFarmId={farmId} canAddFarm={canRegisterFarm} onSelect={handleFarmSelection} onAddFarm={() => openDialog("farm")} />
                ) : (
                  canRegisterFarm && <button className="farm-picker add-farm-picker" type="button" onClick={() => openDialog("farm")}>
                    <span>Register new farm</span>
                  </button>
                )}
                <div className="topbar-attendant-batch-control">
                  <span>YOUR BATCHES</span>
                  <AttendantBatchPicker
                    batches={farmBatches}
                    selectedBatchId={attendantBatchId}
                    loading={loadingDashboard}
                    onSelect={selectAttendantBatch}
                  />
                </div>
              </div> : farms.length > 0 ? (
                <FarmPicker farms={farms} selectedFarmId={farmId} canAddFarm={canRegisterFarm} onSelect={handleFarmSelection} onAddFarm={() => openDialog("farm")} />
              ) : (
                canRegisterFarm && <button className="farm-picker add-farm-picker" type="button" onClick={() => openDialog("farm")}>
                  <span>Register new farm</span>
                </button>
              )}
            </div>
            {(tab === "daily" && canEditRecords) || (tab !== "revenue" && tab !== "cashbook" && tab !== "performance" && tab !== "audit" && tab !== "platform" && tab !== "assignments" && tab !== "daily" && tab !== "reports" && canCreateBatches) ? (
              <button className="button button-primary topbar-add" type="button" disabled={!farmIsActive} onClick={() => openDialog(tab === "daily" ? "daily" : "batch")}>
                {tab === "daily" ? "Add daily record" : "New batch"}
              </button>
            ) : null}
            <MobileAccountMenu
              canViewTeam={canViewTeam}
              busy={busy}
              extraLinks={[
                { label: `Notifications${notifications.unreadCount > 0 ? ` (${notifications.unreadCount})` : ""}`, onClick: () => navigateToTab("notifications") },
                ...(canViewReports ? [{ label: "Reports", onClick: () => navigateToTab("reports") }] : []),
                ...(canViewHealth ? [{ label: "Health incidents", onClick: () => navigateToTab("health") }] : []),
                ...(canViewDailyRecords ? [{ label: "Weights & brooding", onClick: () => navigateToTab("performance") }] : []),
                ...(canViewInventory ? [{ label: "Inventory", onClick: () => navigateToTab("inventory") }] : []),
                ...(canViewFinance ? [{ label: "Cashbook", onClick: () => navigateToTab("cashbook") }] : []),
                ...(canViewAudit && activeFarm ? [{ label: "Audit history", onClick: () => navigateToTab("audit") }] : []),
                ...(isPlatformAdmin ? [{ label: "Platform administration", onClick: () => navigateToTab("platform") }] : []),
              ]}
              onTeam={() => { openDialog("team"); void loadTeam(); }}
              onSignOut={() => void handleSignOut()}
            />
          </div>
        </header>

        <div className="page-content">
          {pageError && <div className="notice error-notice page-notice" role="alert">{pageError}<button type="button" aria-label="Dismiss error" onClick={() => setPageError("")}>×</button></div>}
          {feedback && <div className="notice success-notice page-notice" role="status">{feedback}<button type="button" aria-label="Dismiss message" onClick={() => setFeedback("")}>×</button></div>}
          {workspaceRole === "attendant" && <div className="attendant-batch-context" role="status">
            <span className="attendant-batch-context-label">CURRENT BATCH</span>
            {selectedAttendantBatch ? <>
              <strong>{selectedAttendantBatch.batch_code}</strong>
              <span>{selectedAttendantBatch.batch_type}{selectedAttendantBatch.house ? ` · ${selectedAttendantBatch.house}` : ""} · {selectedAttendantBatch.status === "running" ? "Active" : "Closed"}</span>
            </> : <strong>{loadingDashboard ? "Loading assigned batches…" : "No assigned batches"}</strong>}
          </div>}
          {!farmListLoaded ? (
            <section className="welcome-card" aria-live="polite">
              <p className="eyebrow">FARM ACCESS</p>
              <h1>Could not verify your farm access</h1>
              <p>Load your farm memberships again before opening workspace controls.</p>
              {pageError && <p className="inline-error" role="alert">{pageError}</p>}
              <button className="button button-primary" type="button" onClick={() => {
                setPageError("");
                void loadFarms().catch((error: unknown) => setPageError(error instanceof Error ? error.message : "Could not load your farms."));
              }}>Retry</button>
            </section>
          ) : !farms.length ? (
            isPlatformAdmin && tab === "platform" ? (
              <PlatformAdministratorDashboard />
            ) : <section className="welcome-card">
              <span className="welcome-icon"><Icon name="bird" /></span>
              <p className="eyebrow">A GOOD PLACE TO BEGIN</p>
              <h1>Register your farm workspace</h1>
              <p>Create your farm to get immediate owner access, invite staff, and start recording farm activity. Verify your email before registering.</p>
              {farmApplications.filter((application) => application.status === "pending_setup" || application.status === "pending_approval").map((application) => (
                <div className="notice" role="status" key={application.id}>
                  <strong>{application.farm_name}</strong> was submitted under the previous approval process. Register below to create an active owner workspace.
                </div>
              ))}
              {canRegisterFarm && <button className="button button-primary" type="button" onClick={() => openDialog("farm")}>Register your farm</button>}
              {farmError && <p className="inline-error" role="alert">{farmError}</p>}
            </section>
          ) : !activeFarm ? (
            <div className="loading-card">Loading selected farm…</div>
          ) : tab === "notifications" ? (
            <NotificationsPage
              items={notifications.items}
              unreadCount={notifications.unreadCount}
              loading={notifications.loading}
              error={notifications.error}
              onRefresh={notifications.refresh}
              onMarkRead={notifications.markRead}
              onMarkAllRead={notifications.markAllRead}
              onOpen={openNotification}
            />
          ) : tab === "platform" ? (
            isPlatformAdmin
              ? <PlatformAdministratorDashboard />
              : <section className="welcome-card"><h1>Platform access is restricted</h1><p>This area is available only to platform administrators.</p></section>
          ) : !farmIsActive && tab !== "audit" ? (
            <section className="welcome-card">
              <span className="welcome-icon"><Icon name="bird" /></span>
              <p className="eyebrow">FARM ACCESS</p>
              <h1>{activeFarm.lifecycle_status === "suspended" ? "Farm access is read-only" : "Farm is not active"}</h1>
              <p>{activeFarm.lifecycle_status === "suspended"
                ? "You can review permitted records, but changes are disabled while the farm is suspended."
                : "This farm cannot record transactions until its status is active."}</p>
            </section>
          ) : tab === "overview" ? (
            renderRoleDashboard(activeFarm.role, {
              farmId: activeFarm.id,
              farmName: activeFarm.name,
              timezone: activeFarm.timezone,
              currency: activeFarm.currency,
              onTabChange: navigateToTab,
              onAddDaily: () => openDialog("daily"),
            })
          ) : tab === "assignments" ? (
            isFarmOwner
              ? <BatchAssignmentsPage key={activeFarm.id} farmId={activeFarm.id} focusedBatchId={focusedBatchId} onBack={() => { navigateToTab("overview"); openDialog("team"); void loadTeam(); }} />
              : <section className="welcome-card"><h1>Batch assignments are restricted</h1><p>Only a farm owner can assign batches to attendants.</p></section>
          ) : tab === "batches" ? (
            canViewBatches
              ? <BatchesPage key={farmId} farmId={farmId} initialDashboard={dashboard} loading={loadingDashboard} canCreate={canCreateBatches} canEdit={farmIsActive && hasPermission("batches.update")} canClose={canCloseBatches} canViewFinance={canViewFinance} onViewRecords={canViewDailyRecords ? (batchId) => { if (workspaceRole === "attendant") selectAttendantBatch(batchId); else { setFocusedBatchId(batchId); setDailyBatchId(batchId); } navigateToTab("daily"); } : undefined} onAssignStaff={isFarmOwner ? (batchId) => { setFocusedBatchId(batchId); navigateToTab("assignments"); } : undefined} onAdd={() => openDialog("batch")} />
              : <section className="welcome-card"><h1>Batch access is restricted</h1><p>Your farm role does not include access to batch records.</p></section>
          ) : tab === "daily" ? (
            canViewDailyRecords
              ? <>
                <DailyMonitoringPanel
                  key={farmId}
                  farmId={farmId}
                  refreshVersion={dailyRefreshVersion}
                  canManageSettings={activeFarm?.role === "owner" || activeFarm?.role === "manager"}
                  canRecord={canEditRecords}
                  onRecord={(batchId, recordDate) => {
                    if (workspaceRole === "attendant") selectAttendantBatch(batchId);
                    else setFocusedBatchId(batchId);
                    openDialog("daily", { batchId, recordDate });
                  }}
                />
                <DailyPage key={`${farmId}:${focusedBatchId}`} farmId={farmId} batchNames={batchNames} initialBatchId={focusedBatchId} refreshVersion={dailyRefreshVersion} canRecord={canEditRecords} onAdd={() => openDialog("daily")} />
              </>
              : <section className="welcome-card"><h1>Daily records access is restricted</h1><p>Your farm role does not include access to production records.</p></section>
          ) : tab === "performance" ? (
            canViewDailyRecords
              ? <GrowthRecordsPage key={farmId} farmId={farmId} batches={farmBatches} canRecord={canEditRecords} />
              : <section className="welcome-card"><h1>Flock records access is restricted</h1><p>Your farm role does not include access to production records.</p></section>
          ) : tab === "health" ? (
            canViewHealth
              ? <HealthIncidentsPage key={activeFarm.id} farmId={activeFarm.id} batches={farmBatches} canReport={canCoordinateHealth} canRecordClinical={canRecordClinical} />
              : <section className="welcome-card"><h1>Health access is restricted</h1><p>Your farm role does not include access to health records.</p></section>
          ) : tab === "inventory" ? (
            canViewInventory
              ? <InventoryPage
                key={activeFarm.id}
                farmId={activeFarm.id}
                canManage={canManageInventory}
                canRequest={canRequestInventoryAdjustment}
                canApprove={canApproveInventoryAdjustment}
                batches={farmBatches}
              />
              : <section className="welcome-card"><h1>Inventory access is restricted</h1><p>Your farm role does not include access to inventory.</p></section>
          ) : tab === "revenue" ? (
            canViewSales ? (
              <RevenuePage
                key={activeFarm.id}
                farmId={activeFarm.id}
                farmName={activeFarm.name}
                role={activeFarm.role}
                batches={farmBatches}
                loadingBatches={loadingDashboard}
                canCreateSales={canCreateSales}
                canRecordPayments={canRecordPayments}
                canViewPaymentHistory={canViewFinance}
                canDownloadReceipts={canViewFinance}
                onFeedback={setFeedback}
              />
            ) : <section className="welcome-card"><h1>Sales access is restricted</h1><p>Your farm role does not include access to sales records.</p></section>
          ) : tab === "cashbook" ? (
            canViewFinance && activeFarm
              ? <CashbookPage key={activeFarm.id} farmId={activeFarm.id} batches={farmBatches} canCreate={farmIsActive && hasPermission("finance.cashbook.create")} />
              : <section className="welcome-card"><h1>Cashbook access is restricted</h1><p>Your farm role does not include access to financial records.</p></section>
          ) : tab === "audit" ? (
            canViewAudit
              ? <AuditPage
                key={activeFarm.id}
                farmId={activeFarm.id}
                role={activeFarm.role}
                permissions={farmPermissions}
              />
              : <section className="welcome-card"><h1>Audit access is restricted</h1><p>Your farm role does not include audit history access.</p></section>
          ) : tab === "reports" ? (
            canViewReports
              ? <ReportsPage key={activeFarm.id} farmId={activeFarm.id} canManageReports={canManageReports} />
              : <section className="welcome-card"><h1>Reports access is restricted</h1><p>Your farm role does not include access to farm reports.</p></section>
          ) : null}
        </div>
      </section>

      <DashboardMobileNavigation
        tab={tab}
        batchCount={runningBatches.length}
        items={mobileNavItems}
        onChange={navigateToTab}
      />

      {dialog && (dialog !== "farm" || canRegisterFarm) && (
        <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setDialog(null); }}>
          <section
            ref={dialogCardRef}
            className={`dialog-card ${dialog === "daily" ? "daily-dialog-card" : ""} ${dialog === "team" ? "team-dialog-card" : ""}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="dialog-title"
            tabIndex={-1}
          >
            <div className="dialog-heading">
              <div>
                <p className="eyebrow">{dialog === "farm" ? "CONTROLLED ONBOARDING" : dialog === "batch" ? "FLOCK MANAGEMENT" : dialog === "team" ? "OWNER CONTROLS" : "DAILY HOUSE LOG"}</p>
                <h2 id="dialog-title">{dialog === "farm" ? "Apply for a farm" : dialog === "batch" ? "Start a new batch" : dialog === "team" ? "Manage your team" : "Record today’s activity"}</h2>
                {dialog === "batch" && <p className="dialog-description">Set the flock identity and placement details to start tracking this batch.</p>}
                {dialog === "daily" && <p className="dialog-description">Choose a flock and date, then record what happened in the house.</p>}
                {dialog === "team" && <p className="dialog-description">Invite staff, manage roles, and control what each person can access.</p>}
              </div>
              <button className="dialog-close" type="button" aria-label="Close dialog" onClick={() => setDialog(null)}>×</button>
            </div>
            {dialog === "team" ? (
              <div className="team-dialog">
                {teamNotice && <div className="notice success-notice" role="status">{teamNotice}</div>}
                {teamError && <div className="notice error-notice" role="alert">{teamError}</div>}
                <section className="team-overview-strip" aria-label="Team overview">
                  <article><strong>{teamMembers.length}</strong><span>Farm members</span></article>
                  <article><strong>{teamMembers.filter((member) => member.role === "manager").length}</strong><span>Managers</span></article>
                  <article><strong>{pendingInvitations.length}</strong><span>Pending invitations</span></article>
                </section>
                {teamSetupLink && (
                  <section className="team-setup-credentials">
                    <strong>One-time staff setup</strong>
                    <label>
                      Setup link
                      <div>
                        <input readOnly value={teamSetupLink} />
                        <button type="button" onClick={() => void navigator.clipboard.writeText(teamSetupLink)}>Copy link</button>
                      </div>
                    </label>
                    {teamTemporaryPassword && (
                      <label>
                        Temporary password
                        <div>
                          <input readOnly value={teamTemporaryPassword} />
                          <button type="button" onClick={() => void navigator.clipboard.writeText(teamTemporaryPassword)}>Copy password</button>
                        </div>
                      </label>
                    )}
                    <p>This link expires after 7 days and becomes inactive after password setup.</p>
                  </section>
                )}
                {canInviteStaff ? <form
                  className="form-stack team-invite-form"
                  onSubmit={handleInviteMember}
                  onChange={() => { invitationIdempotencyKey.current = null; }}
                >
                  <div className="team-invite-intro">
                    <div><p className="eyebrow">TEAM SETUP</p><h3>Invite a team member</h3><p>Create a staff account and assign the right farm role.</p></div>
                    <span>Role-based access</span>
                  </div>
                  <div className="team-invite-grid">
                    <label>
                      Full name
                      <input name="fullName" required maxLength={128} placeholder="Staff member name" />
                    </label>
                    <label>
                      Worker email
                      <input name="email" type="email" required autoComplete="email" placeholder="worker@example.com" />
                    </label>
                    <PasswordField
                      label="Temporary password"
                      name="password"
                      required
                      minLength={8}
                      maxLength={128}
                      autoComplete="new-password"
                      placeholder="At least 8 characters"
                    />
                    <label>
                      Role
                      <select name="role" defaultValue="attendant">
                        {isFarmOwner && <option value="manager">Manager</option>}
                        <option value="attendant">Worker (Attendant)</option>
                        <option value="veterinarian">Veterinarian</option>
                        <option value="accountant">Accountant</option>
                        <option value="inventory_officer">Inventory officer</option>
                      </select>
                    </label>
                  </div>
                  <button className="button button-primary" type="submit" disabled={busy}>
                    {busy ? "Please wait…" : "Invite team member"}
                  </button>
                </form> : <p className="team-empty">Staff invitations are not included in your current farm permissions.</p>}

                {isFarmOwner && teamMembers.some((member) => member.role === "manager") && (
                  <section className="team-section">
                    <div className="team-section-heading"><h3>Manager permissions</h3></div>
                    <p className="dialog-description">Grant only these additional permissions. Managers cannot grant permissions or promote anyone to owner or manager.</p>
                    <label>
                      Manager
                      <select
                        value={delegationManagerId}
                        onChange={(event) => {
                          const userId = event.target.value;
                          setDelegationManagerId(userId);
                          setDelegationPermissions(permissionDelegations
                            .filter((entry) => entry.user_id === userId && !entry.revoked_at)
                            .map((entry) => entry.permission_key));
                        }}
                      >
                        {teamMembers.filter((member) => member.role === "manager").map((manager) => (
                          <option key={manager.user_id} value={manager.user_id}>{manager.user_id.slice(0, 8)}</option>
                        ))}
                      </select>
                    </label>
                    <div className="team-delegation-options">
                      {DELEGABLE_MANAGER_PERMISSIONS.map(([permission, label]) => (
                        <label key={permission}>
                          <input
                            type="checkbox"
                            checked={delegationPermissions.includes(permission)}
                            onChange={(event) => setDelegationPermissions((current) => event.target.checked
                              ? [...current, permission]
                              : current.filter((value) => value !== permission))}
                          />
                          <span>{label}</span>
                        </label>
                      ))}
                    </div>
                    <button className="button button-secondary" type="button" onClick={() => void handleSaveManagerPermissions()} disabled={busy || !delegationManagerId}>
                      {busy ? "Saving…" : "Save manager permissions"}
                    </button>
                  </section>
                )}

                <section className="team-section">
                  <div className="team-section-heading"><h3>Farm members</h3><span>{teamMembers.length}</span></div>
                  {teamMembers.length === 0 ? (
                    <p className="team-empty" role={busy ? "status" : undefined}>{busy ? "Loading farm members…" : "No team members yet. Invite your first staff member above."}</p>
                  ) : (
                    <div className="team-list">
                      {teamMembers.map((member) => (
                        <div className="team-row" key={member.user_id}>
                          <div>
                            <strong>{member.profiles?.full_name || (member.role === "attendant" ? "Worker (Attendant)" : member.role.replaceAll("_", " "))}</strong>
                            <small>{member.role === "owner" ? "Farm owner" : `Member · ${member.user_id.slice(0, 8)} · Joined ${shortDate(member.created_at.slice(0, 10))}`}</small>
                          </div>
                          {member.role === "owner" ? (
                            <span className="team-owner-badge">Owner</span>
                          ) : canAssignRoles && (isFarmOwner || member.role !== "manager") ? (
                            <div className="team-row-actions">
                              <select
                                aria-label="Change member role"
                                value={member.role}
                                onChange={(event) => void handleUpdateMemberRole(
                                  member.user_id,
                                  event.target.value as "manager" | "attendant" | "accountant" | "veterinarian" | "inventory_officer",
                                )}
                                disabled={busy}
                              >
                                {isFarmOwner && <option value="manager">Manager</option>}
                                <option value="attendant">Worker (Attendant)</option>
                                <option value="veterinarian">Veterinarian</option>
                                <option value="accountant">Accountant</option>
                                <option value="inventory_officer">Inventory officer</option>
                              </select>
                              {isFarmOwner && <button type="button" onClick={() => void handleRemoveMember(member.user_id)} disabled={busy}>Remove</button>}
                            </div>
                          ) : <span className="team-owner-badge">{member.role}</span>}
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {isFarmOwner && (
                  <section className="team-section team-assignment-entry">
                    <div className="team-section-heading"><h3>Attendant batch access</h3></div>
                    <p className="dialog-description">Choose active batches for each attendant on a dedicated assignment page. Each attendant&apos;s access is saved separately.</p>
                    {!farmIsActive ? (
                      <p className="team-empty">Batch assignments can be changed while the farm is active.</p>
                    ) : (
                      <button className="button button-secondary" type="button" onClick={() => { setDialog(null); navigateToTab("assignments"); }}>
                        Manage batch assignments
                      </button>
                    )}
                  </section>
                )}

                <section className="team-section team-invitations-section">
                    <div className="team-section-heading"><h3>Pending invitations</h3><span>{pendingInvitations.length}</span></div>
                    {pendingInvitations.length === 0 ? (
                      <p className="team-empty">No invitations are currently waiting for a response.</p>
                    ) : (
                    <div className="team-list">
                      {pendingInvitations.map((invitation) => (
                        <div className="team-row" key={invitation.id}>
                          <div><strong>{invitation.email}</strong><small>{invitation.role === "attendant" ? "Worker (Attendant)" : invitation.role.replaceAll("_", " ")}</small></div>
                          <span className={`team-status ${invitation.status}`}>{invitation.status}</span>
                        </div>
                      ))}
                    </div>
                    )}
                </section>
              </div>
            ) : dialog === "farm" && canRegisterFarm ? (
              <form className="form-stack dialog-form" onSubmit={handleFarmCreate} onChange={() => { farmRegistrationIdempotencyKey.current = null; }}>
                <p className="dialog-description">Your farm becomes active and your account becomes its owner as soon as registration succeeds.</p>
                <label>Farm name<input name="farmName" required autoFocus maxLength={128} placeholder="e.g. Green Valley Poultry" /></label>
                <label>Opening cash balance <span className="field-note">KES</span><input name="openingBalance" type="number" min="0" step="0.01" defaultValue="0" /><small>Captured once when your farm is created.</small></label>
                {farmError && <p className="inline-error" role="alert">{farmError}</p>}
                <div className="dialog-actions"><button type="button" className="button button-quiet" onClick={() => setDialog(null)}>Cancel</button><button type="submit" className="button button-primary" disabled={busy}>{busy ? "Creating farm…" : "Create farm"}</button></div>
              </form>
            ) : dialog === "batch" ? (
              <form className="form-stack dialog-form batch-registration-form" onSubmit={handleBatchCreate}>
                <section className="batch-form-section" aria-labelledby="batch-identity-heading">
                  <div className="batch-form-section-heading"><span>01</span><div><h3 id="batch-identity-heading">Flock identity</h3><p>Choose the bird type and enter its breed.</p></div></div>
                  <div className="form-grid">
                    <label>Batch type<select name="batchType" value={batchType} onChange={(event) => {
                      if (event.target.value === "Broiler" || event.target.value === "Kienyeji") {
                        setBatchType(event.target.value);
                      }
                    }}><option value="Broiler">Broiler</option><option value="Kienyeji">Kienyeji</option></select></label>
                    <label className="batch-breed-field"><span className="batch-field-label">Breed <span className="required-tag">Required</span></span><input name="strain" required autoFocus maxLength={128} placeholder="e.g. Cobb 500, Kuroiler, Sasso" /><small>Use the breed name shown by your supplier.</small></label>
                  </div>
                </section>
                <section className="batch-form-section" aria-labelledby="batch-placement-heading">
                  <div className="batch-form-section-heading"><span>02</span><div><h3 id="batch-placement-heading">Placement details</h3><p>Record when the flock arrived and where it is housed.</p></div></div>
                  <div className="form-grid">
                    <label>Batch ID<input name="batchCode" value={generatedBatchCode} readOnly aria-readonly="true" maxLength={64} placeholder="Generated from batch details" /><small className="generated-field-note">Generated automatically and cannot be edited.</small></label>
                    {batchIdSettings?.configured && batchIdSettings.includeHouseIdentifier && <label>House ID<input name="houseIdentifier" value={batchHouseIdentifier} onChange={(event) => setBatchHouseIdentifier(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8))} required maxLength={8} placeholder="e.g. A" /><small>Used in the batch ID; letters and numbers only.</small></label>}
                    <label>Date placed<input name="datePlaced" type="date" required value={batchDatePlaced} onChange={(event) => setBatchDatePlaced(event.target.value)} /></label>
                    <label>Birds received<input name="chicksReceived" type="number" min="1" step="1" required /></label>
                    <label>Birds ordered<input name="chicksOrdered" type="number" min="0" step="1" defaultValue="0" /></label>
                    <label>House<input name="house" maxLength={64} placeholder="e.g. House 1" value={batchHouse} onChange={(event) => setBatchHouse(event.target.value)} /></label>
                    <label>Rearing system<input name="rearingSystem" maxLength={64} placeholder="e.g. Deep litter" /></label>
                    <label>Source / supplier<input name="source" maxLength={128} placeholder="Optional" /></label>
                  </div>
                </section>
                {batchIdSettings?.configured && <p className="generated-field-note batch-id-preview-note">{batchPreviewPending ? "Preparing batch ID preview…" : "The database assigns the next number when you create the batch. The preview may advance if another user creates a batch first."}</p>}
                {isFarmOwner && <details className="batch-id-settings">
                  <summary>Batch ID settings</summary>
                  <div className="form-grid">
                    <label>Farm prefix<input value={batchIdPrefix} onChange={(event) => setBatchIdPrefix(event.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 8))} minLength={2} maxLength={8} placeholder="RPF" /></label>
                    <label className="checkbox-label"><input type="checkbox" checked={batchIdIncludeHouse} onChange={(event) => setBatchIdIncludeHouse(event.target.checked)} /> Include house ID in batch IDs</label>
                  </div>
                  <p className="generated-field-note">Use a 2–8 letter prefix. Settings apply only to this farm.</p>
                  <button type="button" className="button button-quiet" onClick={() => void saveBatchIdSettings()} disabled={busy || !batchIdSettings}>{busy ? "Saving…" : "Save batch ID settings"}</button>
                </details>}
                {dialogError && <p className="inline-error" role="alert">{dialogError}</p>}
                <div className="dialog-actions"><button type="button" className="button button-quiet" onClick={() => setDialog(null)}>Cancel</button><button type="submit" className="button button-primary" disabled={busy || loadingDashboard || !batchIdSettings || batchPreviewPending || !generatedBatchCode}>{busy ? "Saving…" : loadingDashboard ? "Loading batches…" : "Create batch"}</button></div>
              </form>
            ) : (
              <form
                key={existingDailyRecord?.id ?? "new-daily-record"}
                className="form-stack dialog-form daily-record-form"
                onSubmit={handleDailyCreate}
              >
                <div className="daily-form-scroll">
                  <div className="daily-form-layout">
                  <section className="daily-form-section flock-section">
                    <div className="form-section-heading"><div><h3>Flock and date</h3><p>One daily log per batch, per date.</p></div></div>
                    <div className="form-grid">
                      <label>Active batch<select name="batchId" required value={dailyBatchId} onChange={(event) => { setDialogError(""); setDailyBatchId(event.target.value); }}><option value="" disabled>Select a running batch</option>{runningBatches.map((batch) => <option key={batch.id} value={batch.id}>{batch.batch_code} · {batch.batch_type}{batch.house ? ` · ${batch.house}` : ""}</option>)}</select></label>
                      <label>Date<input name="recordDate" type="date" required value={dailyRecordDate} onChange={(event) => { setDialogError(""); setDailyRecordDate(event.target.value); }} /></label>
                    </div>
                  </section>
                  <section className="daily-form-section flock-count-section">
                    <div className="form-section-heading"><div><h3>Flock count</h3><p>Losses recorded for this day.</p></div></div>
                    <div className="form-grid">
                      <label>Deaths<input name="dead" type="number" min="0" step="1" defaultValue={existingDailyRecord?.dead ?? 0} /></label>
                      <label>Culled<input name="culled" type="number" min="0" step="1" defaultValue={existingDailyRecord?.culled ?? 0} /></label>
                    </div>
                  </section>
                  <section className="daily-form-section feed-section">
                    <div className="form-section-heading"><div><h3>Feed and water</h3><p>Feed consumed = given − left over.</p></div></div>
                    <div className="form-grid form-grid-three">
                      <label><span className="unit-suffix">kg</span><input name="feedGivenKg" type="number" min="0" step="0.001" defaultValue={existingDailyRecord?.feed_given_kg ?? 0} /></label>
                      <label><span className="unit-suffix">kg</span><input name="feedLeftKg" type="number" min="0" step="0.001" defaultValue={existingDailyRecord?.feed_left_kg ?? 0} /></label>
                      <label><span className="unit-suffix">L</span><input name="waterLiters" type="number" min="0" step="0.001" defaultValue={existingDailyRecord?.water_liters ?? 0} /></label>
                    </div>
                  </section>
                  <section className="daily-form-section">
                    <div className="form-section-heading"><div><h3>House conditions</h3><p>Temperature and litter.</p></div></div>
                    <div className="form-grid">
                      <label><span className="unit-suffix">°C</span><input name="tempMinC" type="number" min="-20" max="80" step="0.1" defaultValue={existingDailyRecord?.temp_min_c ?? ""} /></label>
                      <label><span className="unit-suffix">°C</span><input name="tempMaxC" type="number" min="-20" max="80" step="0.1" defaultValue={existingDailyRecord?.temp_max_c ?? ""} /></label>
                      <label className="field-span">Litter condition<input name="litter" maxLength={128} placeholder="e.g. Dry, slightly damp" defaultValue={existingDailyRecord?.litter ?? ""} /></label>
                    </div>
                  </section>
                  <section className="daily-form-section notes-section">
                    <div className="form-section-heading"><div><h3>Notes</h3><p>Optional observations.</p></div></div>
                    <div className="form-grid">
                      <label><span className="unit-suffix">Initials</span><input name="initials" maxLength={16} placeholder="Optional" defaultValue={existingDailyRecord?.initials ?? ""} /></label>
                      <label className="field-span">Observations<textarea name="remarks" rows={3} maxLength={2000} placeholder="Anything to note about today?" defaultValue={existingDailyRecord?.remarks ?? ""}></textarea></label>
                    </div>
                  </section>
                  </div>
                  {existingDailyRecord && (
                    <div className={`record-exists-note ${canEditRecords ? "editable" : ""}`} role="status">
                      {canEditRecords
                        ? "A log already exists for this batch and date. Saving changes will add an audit entry."
                        : "A log already exists for this batch and date. Ask a farm owner or manager to update it."}
                    </div>
                  )}
                  {!runningBatches.length && <p className="inline-error">There are no running batches to record against. Create a batch first.</p>}
                  {dialogError && <p className="inline-error" role="alert">{dialogError}</p>}
                </div>
                <div className="dialog-actions"><button type="button" className="button button-quiet" onClick={() => setDialog(null)}>Cancel</button><button type="submit" className="button button-primary" disabled={busy || dailyRecordLookupLoading || dailyRecordLookupFailed || !runningBatches.length || (Boolean(existingDailyRecord) && !canEditRecords)}>{busy ? "Saving…" : dailyRecordLookupLoading ? "Checking record…" : existingDailyRecord ? canEditRecords ? "Update daily record" : "Already recorded" : "Save daily record"}</button></div>
              </form>
            )}
          </section>
        </div>
      )}
    </main>
  );
}

