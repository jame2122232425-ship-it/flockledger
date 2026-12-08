import type { FarmBatch } from "@/lib/farm/types";

export function getAttendantBatchSelection(
  batches: FarmBatch[],
  preferredBatchId: string | null,
): string {
  if (preferredBatchId && batches.some((batch) => batch.id === preferredBatchId)) {
    return preferredBatchId;
  }
  return batches.find((batch) => batch.status === "running")?.id
    ?? batches[0]?.id
    ?? "";
}

export function getDailyBatchDefault(
  role: string,
  selectedBatchId: string,
  runningBatchIds: string[],
): string {
  return role === "attendant" && runningBatchIds.includes(selectedBatchId)
    ? selectedBatchId
    : "";
}
