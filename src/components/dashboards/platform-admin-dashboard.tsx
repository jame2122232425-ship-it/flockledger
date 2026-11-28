"use client";

import dynamic from "next/dynamic";
import { RoleDashboard } from "@/components/dashboards/role-dashboard";

const PlatformAdminPage = dynamic(
  () => import("@/components/platform-admin-page").then((module) => module.PlatformAdminPage),
  { loading: () => <div className="empty-inline">Loading platform controls…</div> },
);

export function PlatformAdminDashboard() {
  return (
    <>
      <RoleDashboard role="platform_admin" farmId={null} farmName="Platform" />
      <div id="applications">
        <PlatformAdminPage />
      </div>
      <div id="governance" aria-label="Platform governance" />
    </>
  );
}
