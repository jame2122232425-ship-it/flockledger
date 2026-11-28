import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import FlockLedgerApp from "@/components/flockledger-app";
import { createSupabaseServerClient } from "@/lib/supabase/server";

async function AuthenticatedApp() {
  // Supabase auth reads token expiry timestamps internally. Keep the entire
  // session check out of prerendering under Cache Components.
  await connection();

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  return <FlockLedgerApp initialAuthMode="sign-in" />;
}

export default function AppPage() {
  return (
    <Suspense fallback={<div className="empty-inline">Loading your workspace…</div>}>
      <AuthenticatedApp />
    </Suspense>
  );
}
