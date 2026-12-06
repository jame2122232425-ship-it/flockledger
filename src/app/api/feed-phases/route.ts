import { readJsonBody } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  paginationMetadata,
  paginationRange,
  parsePagination,
} from "@/lib/api/pagination";

const createSchema = z.object({
  farmId: z.string().uuid(),
  phaseName: z.string().trim().min(1).max(64),
  startDay: z.number().int().min(0),
  endDay: z.number().int().min(0),
  notes: z.string().trim().max(500).nullable().optional(),
}).refine((v) => v.endDay >= v.startDay, { message: "End day must be >= start day.", path: ["endDay"] });

const fields = "id, farm_id, phase_name, start_day, end_day, notes, created_at";

export async function GET(request: NextRequest) {
  const pagination = parsePagination(request.nextUrl.searchParams);
  if (!pagination) return apiError("Provide valid page and pageSize values (1-100).", 400);
  const farmId = request.nextUrl.searchParams.get("farmId");
  if (!farmId || !z.string().uuid().safeParse(farmId).success) return apiError("Provide a valid farmId.", 400);

  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);

    const { data: permissions, error: permError } = await supabase.rpc(
      "get_my_farm_permissions",
      { p_farm_id: farmId },
    );
    if (permError || !(permissions ?? []).includes("inventory.view")) {
      return apiError("Feed phases access is restricted.", 403);
    }

    const { from, to } = paginationRange(pagination);
    const { data, error, count } = await supabase.from("feed_phases").select(fields, { count: "exact" })
      .eq("farm_id", farmId)
      .order("start_day", { ascending: true })
      .range(from, to);
    if (error) {
      console.error("Failed to load feed phases:", error.code);
      return apiError("Could not load feed phases.", 500);
    }

    return NextResponse.json({
      data,
      pagination: paginationMetadata(count ?? 0, pagination),
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
      return apiError(error.message, 503);
    }
    console.error("Unexpected feed phases list error:", error);
    return apiError("Could not load feed phases.", 500);
  }
}

export async function POST(request: NextRequest) {
  const bodyResult = await readJsonBody(request, 64 * 1024);
  if (!bodyResult.ok) return apiError(bodyResult.message, bodyResult.status);
  const body: unknown = bodyResult.value;
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid feed phase.", details: parsed.error.flatten() }, { status: 400 });
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return apiError("Authentication required.", 401);

    const { data: permissions, error: permError } = await supabase.rpc(
      "get_my_farm_permissions",
      { p_farm_id: parsed.data.farmId },
    );
    if (permError || !(permissions ?? []).includes("inventory.manage")) {
      return apiError("Feed phase management permission required.", 403);
    }

    const phase = parsed.data;
    const { data, error } = await supabase.from("feed_phases").insert({
      farm_id: phase.farmId,
      phase_name: phase.phaseName,
      start_day: phase.startDay,
      end_day: phase.endDay,
      notes: phase.notes ?? null,
    }).select(fields).single();

    if (error) {
      if (error.code === "42501") return apiError("You cannot manage feed phases for this farm.", 403);
      console.error("Failed to create feed phase:", error.code);
      return apiError("Could not create feed phase.", 500);
    }

    return NextResponse.json({ data }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Supabase is not configured")) {
      return apiError(error.message, 503);
    }
    console.error("Unexpected feed phase creation error:", error);
    return apiError("Could not create feed phase.", 500);
  }
}