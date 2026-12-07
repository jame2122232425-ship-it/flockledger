import { NextRequest, NextResponse } from "next/server";
import { apiError, isUuid } from "@/lib/api";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ farmId: string; reportId: string }> }
) {
  const { farmId, reportId } = await params;

  if (!isUuid(farmId) || !isUuid(reportId)) {
    return apiError("Valid farm and report IDs are required.", 400);
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);

    // Verify user has farm permission (dashboard.view or staff.manage)
    const { data: permissions, error: permError } = await supabase
      .rpc("has_farm_permission", { target_farm_id: farmId, required_permission: "dashboard.view" });
    if (permError || !permissions) return apiError("Access denied - insufficient permissions.", 403);

    // Delete the report record ensuring it belongs to the specified farm
    const { data: deletedReport, error: deleteError } = await supabase
      .from("farm_reports")
      .delete()
      .eq("farm_id", farmId)
      .eq("id", reportId)
      .select("id")
      .maybeSingle();

    if (deleteError) {
      if (deleteError.code === "42501") return apiError("Access denied.", 403);
      console.error("Error deleting farm report:", deleteError);
      return apiError("Could not delete report.", 500);
    }

    if (!deletedReport) {
      return apiError("Report not found.", 404);
    }

    return NextResponse.json({ data: { id: reportId }, message: "Report deleted successfully" });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
      return apiError(error.message, 503);
    }
    console.error("Unexpected error deleting report:", error);
    return apiError("Could not delete report.", 500);
  }
}
