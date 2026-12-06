import { readJsonBody } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { apiError, isUuid } from "@/lib/api";
import { parsePagination, paginationMetadata, paginationRange } from "@/lib/api/pagination";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const incidentSchema = z.object({
  farmId: z.string().uuid(),
  batchId: z.string().uuid().nullable().optional(),
  incidentDate: z.iso.date(),
  summary: z.string().trim().min(1).max(255),
  observedSigns: z.string().trim().min(1).max(4000),
  birdsAffected: z.number().int().min(0),
  immediateActions: z.string().trim().max(4000).nullable().optional(),
  status: z.enum(["reported", "investigating", "resolved", "closed"]).default("reported"),
  severity: z.enum(["low", "moderate", "high", "critical"]).default("moderate"),
});

const selectFields =
  "id, farm_id, batch_id, incident_date, status, severity, summary, observed_signs, birds_affected, immediate_actions, suspected_cause, reported_by, resolved_at, created_at";

export async function GET(request: NextRequest) {
  const pagination = parsePagination(request.nextUrl.searchParams);
  const farmId = request.nextUrl.searchParams.get("farmId");
  if (!pagination) return apiError("Provide valid page and pageSize values (1-100).", 400);
  if (!farmId || !isUuid(farmId)) return apiError("Provide a valid farm ID.", 400);

  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);

    const { from, to } = paginationRange(pagination);
    const { data, error, count } = await supabase
      .from("health_incidents")
      .select(`${selectFields}, *, reported_by:auth.users(id, email)`, { count: "exact" })
      .eq("farm_id", farmId)
      .order("incident_date", { ascending: false })
      .order("created_at", { ascending: false })
      .range(from, to);
    if (error) {
      if (error.code === "42501") return apiError("Health records access is restricted.", 403);
      console.error("Failed to load health incidents:", error.code);
      return apiError("Could not load health incidents.", 500);
    }

    return NextResponse.json({
      data,
      pagination: paginationMetadata(count ?? 0, pagination),
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
      return apiError(error.message, 503);
    }
    console.error("Unexpected health incident list error:", error);
    return apiError("Could not load health incidents.", 500);
  }
}

export async function POST(request: NextRequest) {
  const bodyResult = await readJsonBody(request, 64 * 1024);
  if (!bodyResult.ok) return apiError(bodyResult.message, bodyResult.status);
  const body: unknown = bodyResult.value;
  const parsed = incidentSchema.safeParse(body);
  if (!parsed.success) return apiError("Provide valid health incident details.", 400);

  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);

    const { data, error } = await supabase
      .from("health_incidents")
      .insert({
        farm_id: parsed.data.farmId,
        batch_id: parsed.data.batchId ?? null,
        incident_date: parsed.data.incidentDate,
        status: parsed.data.status,
        severity: parsed.data.severity,
        summary: parsed.data.summary,
        observed_signs: parsed.data.observedSigns,
        birds_affected: parsed.data.birdsAffected,
        immediate_actions: parsed.data.immediateActions ?? null,
        reported_by: user.id,
      })
      .select(`${selectFields}, reported_by:auth.users(id, email)`)
      .single();
    if (error) {
      if (error.code === "42501") return apiError("Health incident reporting permission required.", 403);
      if (error.code === "23503" || error.code === "23514") return apiError("The incident does not match this farm or batch.", 400);
      console.error("Failed to report health incident:", error.code);
      return apiError("Could not report health incident.", 500);
    }

    return NextResponse.json({ data }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
      return apiError(error.message, 503);
    }
    console.error("Unexpected health incident creation error:", error);
    return apiError("Could not report health incident.", 500);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const body = await request.json();
    const { incidentId, farmId, status, severity } = body;

    if (!incidentId || !farmId) return apiError("Missing incidentId or farmId.", 400);

    try {
      const supabase = await createSupabaseServerClient();
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user) return apiError("Authentication required.", 401);

      // Build update object dynamically
      const updates: Record<string, unknown> = {};
      if (status) updates.status = status;
      if (severity !== undefined) updates.severity = severity;

      const { error } = await supabase
        .from("health_incidents")
        .update(updates)
        .eq("id", incidentId)
        .eq("farm_id", farmId);

      if (error) {
        if (error.code === "42501") return apiError("Health incident update permission required.", 403);
        console.error("Failed to update health incident:", error.code);
        return apiError("Could not update health incident.", 500);
      }

      return NextResponse.json({ success: true });
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
        return apiError(error.message, 503);
      }
      console.error("Unexpected health incident update error:", error);
      return apiError("Could not update health incident.", 500);
    }
  } catch (error) {
    console.error("Unexpected error parsing update body:", error);
    return apiError("Invalid request body.", 400);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json();
    const { incidentId, farmId, resolvedAt } = body;

    if (!incidentId || !farmId) return apiError("Missing incidentId or farmId.", 400);

    try {
      const supabase = await createSupabaseServerClient();
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user) return apiError("Authentication required.", 401);

      const updateData: Record<string, unknown> = {};
      if (resolvedAt) {
        updateData.resolved_at = resolvedAt;
        updateData.status = "resolved";
      }

      const { error } = await supabase
        .from("health_incidents")
        .update(updateData)
        .eq("id", incidentId)
        .eq("farm_id", farmId);

      if (error) {
        if (error.code === "42501") return apiError("Health incident close permission required.", 403);
        console.error("Failed to close health incident:", error.code);
        return apiError("Could not close health incident.", 500);
      }

      return NextResponse.json({ success: true });
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
        return apiError(error.message, 503);
      }
      console.error("Unexpected health incident close error:", error);
      return apiError("Could not close health incident.", 500);
    }
  } catch (error) {
    console.error("Unexpected error parsing patch body:", error);
    return apiError("Invalid request body.", 400);
  }
}