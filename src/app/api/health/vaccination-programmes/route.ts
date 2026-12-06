import { readJsonBody } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { apiError, isUuid } from "@/lib/api";
import { parsePagination, paginationMetadata, paginationRange } from "@/lib/api/pagination";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const programmeSchema = z.object({
  farmId: z.string().uuid(),
  batchId: z.string().uuid().nullable().optional(),
  programName: z.string().trim().min(1).max(128),
  vaccineName: z.string().trim().min(1).max(128),
  targetAgeDays: z.number().int().min(0),
  scheduledDate: z.string().optional(),
  doseRoute: z.string().trim().max(64).optional(),
  notes: z.string().trim().max(500).optional(),
  administered: z.boolean().default(false),
});

const selectFields =
  "id, farm_id, batch_id, program_name, vaccine_name, target_age_days, scheduled_date, dose_route, administered, notes, created_at";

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
      .from("vaccination_programmes")
      .select(`${selectFields}, *, farm:public.farms(name)`, { count: "exact" })
      .eq("farm_id", farmId)
      .order("scheduled_date", { ascending: true })
      .range(from, to);
    if (error) {
      if (error.code === "42501") return apiError("Health records access is restricted.", 403);
      console.error("Failed to load vaccination programmes:", error.code);
      return apiError("Could not load vaccination programmes.", 500);
    }

    return NextResponse.json({
      data,
      pagination: paginationMetadata(count ?? 0, pagination),
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
      return apiError(error.message, 503);
    }
    console.error("Unexpected vaccination programme list error:", error);
    return apiError("Could not load vaccination programmes.", 500);
  }
}

export async function POST(request: NextRequest) {
  const bodyResult = await readJsonBody(request, 64 * 1024);
  if (!bodyResult.ok) return apiError(bodyResult.message, bodyResult.status);
  const body: unknown = bodyResult.value;
  const parsed = programmeSchema.safeParse(body);
  if (!parsed.success) return apiError("Provide valid vaccination programme details.", 400);

  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);

    const { data, error } = await supabase
      .from("vaccination_programmes")
      .insert({
        farm_id: parsed.data.farmId,
        batch_id: parsed.data.batchId ?? null,
        program_name: parsed.data.programName,
        vaccine_name: parsed.data.vaccineName,
        target_age_days: parsed.data.targetAgeDays,
        scheduled_date: parsed.data.scheduledDate ?? null,
        dose_route: parsed.data.doseRoute ?? null,
        notes: parsed.data.notes ?? null,
        administered: parsed.data.administered,
      })
      .select(`${selectFields}, farm:public.farms(name)`)
      .single();
    if (error) {
      if (error.code === "42501") return apiError("Health records access is restricted.", 403);
      if (error.code === "23503" || error.code === "23514") return apiError("The programme does not match this farm or batch.", 400);
      console.error("Failed to create vaccination programme:", error.code);
      return apiError("Could not create vaccination programme.", 500);
    }

    return NextResponse.json({ data }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
      return apiError(error.message, 503);
    }
    console.error("Unexpected vaccination programme creation error:", error);
    return apiError("Could not create vaccination programme.", 500);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json();
    const { programmeId, farmId, administered } = body;

    if (!programmeId || !farmId) return apiError("Missing programmeId or farmId.", 400);

    try {
      const supabase = await createSupabaseServerClient();
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user) return apiError("Authentication required.", 401);

      const { error } = await supabase
        .from("vaccination_programmes")
        .update({ administered: administered })
        .eq("id", programmeId)
        .eq("farm_id", farmId);

      if (error) {
        if (error.code === "42501") return apiError("Health records access is restricted.", 403);
        console.error("Failed to update vaccination programme:", error.code);
        return apiError("Could not update vaccination programme.", 500);
      }

      return NextResponse.json({ success: true });
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
        return apiError(error.message, 503);
      }
      console.error("Unexpected vaccination programme update error:", error);
      return apiError("Could not update vaccination programme.", 500);
    }
  } catch (error) {
    console.error("Unexpected error parsing patch body:", error);
    return apiError("Invalid request body.", 400);
  }
}