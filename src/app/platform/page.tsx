import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { PlatformAdministratorDashboard } from "@/components/dashboards/role-views";
import { createSupabaseServerClient } from "@/lib/supabase/server";

async function AuthenticatedPlatform() {
  // Supabase auth reads token expiry timestamps internally. Keep the entire
  // session and platform-admin checks out of prerendering.
  await connection();

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const { data: isPlatformAdmin } = await supabase.rpc("is_platform_admin");
  if (isPlatformAdmin !== true) redirect("/app");

  return <PlatformAdministratorDashboard />;
}

export default function PlatformPage() {
  return (
    <Suspense fallback={<div className="empty-inline">Loading platform controls…</div>}>
      <AuthenticatedPlatform />
    </Suspense>
  );
}
