import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { NextResponse } from "next/server";
import { apiError, isUuid } from "@/lib/api";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type TemplateReport = {
  id: string;
  farm_id: string;
  title: string;
  category: string;
  reporting_period_start: string;
  reporting_period_end: string;
  data: Record<string, unknown>;
  data_completeness: string | null;
  generated_at: string;
  generated_by: string | null;
  generation_method: string | null;
  report_version: number;
};

function serializeForInlineScript(value: unknown) {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character] ?? character);
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ farmId: string; reportId: string }> },
) {
  const { farmId, reportId } = await params;
  if (!isUuid(farmId) || !isUuid(reportId)) return apiError("Valid farm and report IDs are required.", 400);

  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);

    const { data: allowed, error: permissionError } = await supabase.rpc("has_farm_permission", {
      target_farm_id: farmId,
      required_permission: "reports.view",
    });
    if (permissionError || !allowed) return apiError("Access denied - insufficient permissions.", 403);

    const { data: canExport, error: exportPermissionError } = await supabase.rpc("has_farm_permission", {
      target_farm_id: farmId,
      required_permission: "reports.export",
    });
    if (exportPermissionError) {
      console.error("Could not verify report export permission:", exportPermissionError.code);
      return apiError("Could not verify report permissions.", 500);
    }

    const { data: report, error: reportError } = await supabase.from("farm_reports")
      .select("id, farm_id, title, category, reporting_period_start, reporting_period_end, data, data_completeness, generated_at, generated_by, generation_method, report_version")
      .eq("farm_id", farmId)
      .eq("id", reportId)
      .maybeSingle();
    if (reportError || !report) {
      if (reportError) console.error("Could not load formatted report:", { code: reportError.code });
      return apiError("Report not found.", 404);
    }

    const reportRow = report as TemplateReport;
    let generatedBy = "System";
    if (reportRow.generated_by) {
      generatedBy = "Farm member";
      const admin = createSupabaseAdminClient();
      const [profileResult, membershipResult] = await Promise.all([
        admin.from("profiles").select("full_name").eq("id", reportRow.generated_by).maybeSingle(),
        admin.from("farm_memberships").select("role").eq("farm_id", farmId).eq("user_id", reportRow.generated_by).maybeSingle(),
      ]);
      const name = profileResult.data?.full_name;
      const role = membershipResult.data?.role;
      generatedBy = [name, role ? `(${role.replaceAll("_", " ")})` : ""].filter(Boolean).join(" ") || generatedBy;
    }

    const templatePath = join(process.cwd(), "reports", "farm_report_template.html");
    const template = await readFile(templatePath, "utf8");
    const nonce = randomBytes(18).toString("base64");
    const templateData = {
      ...reportRow.data,
      id: reportRow.id,
      farm_id: reportRow.farm_id,
      title: reportRow.title,
      category: reportRow.category,
      reporting_period_start: reportRow.reporting_period_start,
      reporting_period_end: reportRow.reporting_period_end,
      data_completeness: reportRow.data_completeness ?? reportRow.data.data_completeness,
      generated_at: reportRow.generated_at,
      generated_by: generatedBy,
      generation_method: reportRow.generation_method,
      report_version: reportRow.report_version,
    };
    const html = template
      .replace("window.FLOCKLEDGER_REPORT_DATA = null;", `window.FLOCKLEDGER_REPORT_DATA = ${serializeForInlineScript(templateData)};`)
      .replace("window.FLOCKLEDGER_REPORT_CAN_EXPORT = false;", `window.FLOCKLEDGER_REPORT_CAN_EXPORT = ${canExport === true};`)
      .replace("<title>FlockLedger Farm Report Template</title>", `<title>${escapeHtml(reportRow.title)}</title>`)
      .replaceAll("__CSP_NONCE__", nonce);

    return new NextResponse(html, {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Disposition": "inline",
        "Cache-Control": "private, no-store",
        "Content-Security-Policy": `default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; sandbox allow-scripts allow-modals`,
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "no-referrer",
      },
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) return apiError(error.message, 503);
    console.error("Unexpected formatted report error:", error);
    return apiError("Could not open formatted report.", 500);
  }
}
