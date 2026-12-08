"use client";

import type { FarmBatch } from "@/lib/farm/types";

export function AttendantBatchPicker({
  batches,
  selectedBatchId,
  loading,
  onSelect,
}: {
  batches: FarmBatch[];
  selectedBatchId: string;
  loading: boolean;
  onSelect: (batchId: string) => void;
}) {
  return (
    <select
      className="farm-picker attendant-batch-select"
      aria-label="Select assigned batch"
      value={selectedBatchId}
      disabled={loading || batches.length === 0}
      onChange={(event) => onSelect(event.target.value)}
    >
      {batches.length > 0 && <option value="" disabled>Select a batch</option>}
      {batches.length === 0 ? (
        <option value="">{loading ? "Loading assigned batches…" : "No assigned batches"}</option>
      ) : (
        batches.map((batch) => (
          <option key={batch.id} value={batch.id}>
            {batch.batch_code} · {batch.status === "running" ? "Active" : "Closed"}
          </option>
        ))
      )}
    </select>
  );
}
