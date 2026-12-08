/* @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AttendantBatchPicker } from "@/components/attendant-batch-picker";
import { getAttendantBatchSelection, getDailyBatchDefault } from "@/lib/farm/attendant-batches";
import type { FarmBatch } from "@/lib/farm/types";

const assignedBatches: FarmBatch[] = [
  {
    id: "batch-active",
    batch_code: "FL-2026-01",
    batch_type: "Broiler",
    house: "House 1",
    status: "running",
  },
  {
    id: "batch-closed",
    batch_code: "FL-2025-08",
    batch_type: "Kienyeji",
    house: null,
    status: "closed",
  },
];

afterEach(cleanup);

describe("attendant batch selection", () => {
  it("offers only the provided assigned batches and reports a change", () => {
    const onSelect = vi.fn();
    render(
      <AttendantBatchPicker
        batches={assignedBatches}
        selectedBatchId="batch-active"
        loading={false}
        onSelect={onSelect}
      />,
    );

    const select = screen.getByRole("combobox", { name: "Select assigned batch" });
    expect(within(select).getByRole("option", { name: "FL-2026-01 · Active" })).toBeTruthy();
    expect(within(select).getByRole("option", { name: "FL-2025-08 · Closed" })).toBeTruthy();

    fireEvent.change(select, { target: { value: "batch-closed" } });
    expect(onSelect).toHaveBeenCalledWith("batch-closed");
  });

  it("shows a clear empty state when no batches are assigned", () => {
    render(<AttendantBatchPicker batches={[]} selectedBatchId="" loading={false} onSelect={vi.fn()} />);
    expect(screen.getByRole("combobox", { name: "Select assigned batch" }).textContent).toContain("No assigned batches");
    expect(screen.getByRole("combobox", { name: "Select assigned batch" }).hasAttribute("disabled")).toBe(true);
  });

  it("restores a valid selection or defaults to an active assigned batch", () => {
    expect(getAttendantBatchSelection(assignedBatches, "batch-closed")).toBe("batch-closed");
    expect(getAttendantBatchSelection(assignedBatches, "unassigned-batch")).toBe("batch-active");
    expect(getAttendantBatchSelection([], "unassigned-batch")).toBe("");
  });

  it("preselects the current running batch for an attendant's daily record", () => {
    expect(getDailyBatchDefault("attendant", "batch-active", ["batch-active"])).toBe("batch-active");
    expect(getDailyBatchDefault("attendant", "batch-closed", ["batch-active"])).toBe("");
    expect(getDailyBatchDefault("manager", "batch-active", ["batch-active"])).toBe("");
  });
});
