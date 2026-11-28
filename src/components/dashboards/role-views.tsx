"use client";

import { PlatformAdminDashboard } from "@/components/dashboards/platform-admin-dashboard";
import { RoleDashboard } from "@/components/dashboards/role-dashboard";
import type { DashboardTab } from "@/lib/dashboards/types";

export type RoleViewProps = {
  farmId: string;
  farmName: string;
  timezone?: string;
  currency?: string;
  onTabChange: (tab: DashboardTab) => void;
  onAddDaily: () => void;
};

export function OwnerDashboard(props: RoleViewProps) {
  return <RoleDashboard role="owner" {...props} />;
}

export function ManagerDashboard(props: RoleViewProps) {
  return <RoleDashboard role="manager" {...props} />;
}

export function AccountantDashboard(props: RoleViewProps) {
  return <RoleDashboard role="accountant" {...props} />;
}

export function PoultryAttendantDashboard(props: RoleViewProps) {
  return <RoleDashboard role="attendant" {...props} />;
}

export function VeterinarianDashboard(props: RoleViewProps) {
  return <RoleDashboard role="veterinarian" {...props} />;
}

export function InventoryOfficerDashboard(props: RoleViewProps) {
  return <RoleDashboard role="inventory_officer" {...props} />;
}

export function PlatformAdministratorDashboard() {
  return <PlatformAdminDashboard />;
}
