import { describe, expect, it } from "vitest";
import { formatFarmBatchCode, generateBatchCode, generateBatchCodeSuffix } from "../src/lib/batches/batch-code";
import { batchCreateSchema } from "../src/lib/validation/batches";

const batchInput = {
  farmId: "11111111-1111-4111-8111-111111111111",
  batchCode: "BAT-0D4E7C3D",
  batchType: "Broiler",
  strain: "Cobb 500",
  datePlaced: "2026-11-12",
  chicksReceived: 100,
};

describe("generateBatchCode", () => {
  it("generates a twelve-character batch ID", () => {
    expect(generateBatchCode("2026-11-12", "0D4E7C3D"))
      .toBe("BAT-0D4E7C3D");
  });

  it("rejects invalid dates and suffixes", () => {
    expect(generateBatchCode("2026-02-30", "0D4E7C3D")).toBe("");
    expect(generateBatchCode("2026-11-12", "0D4E7C3")).toBe("");
  });

  it("creates an eight-character uppercase alphanumeric suffix", () => {
    expect(generateBatchCodeSuffix()).toMatch(/^[A-Z0-9]{8}$/);
  });

  it("formats Rosy broiler and Kienyeji IDs using placement month", () => {
    expect(formatFarmBatchCode({ prefix: "RPF", batchType: "Broiler", datePlaced: "2026-11-12", sequence: 1 }))
      .toBe("RPF-BR-2611-01");
    expect(formatFarmBatchCode({ prefix: "RPF", batchType: "Kienyeji", datePlaced: "2026-11-12", sequence: 2 }))
      .toBe("RPF-KJ-2611-02");
  });

  it("includes a validated house identifier only when provided", () => {
    expect(formatFarmBatchCode({ prefix: "RPF", batchType: "Broiler", datePlaced: "2026-11-12", sequence: 1, houseIdentifier: "A" }))
      .toBe("RPF-BR-A-2611-01");
    expect(formatFarmBatchCode({ prefix: "ABC", batchType: "Broiler", datePlaced: "2026-12-01", sequence: 1 }))
      .toBe("ABC-BR-2612-01");
    expect(formatFarmBatchCode({ prefix: "RPF", batchType: "Broiler", datePlaced: "2026-11-12", sequence: 1, houseIdentifier: "house 1" }))
      .toBe("");
  });

  it("keeps the legacy ID valid while leaving structured IDs to the database", () => {
    expect(batchCreateSchema.safeParse(batchInput).success).toBe(true);
    expect(batchCreateSchema.safeParse({ ...batchInput, batchCode: "BAT-0D4E7C3" }).success).toBe(false);
    expect(batchCreateSchema.safeParse({ ...batchInput, batchCode: "RPF-BR-2611-01" }).success).toBe(false);
    expect(batchCreateSchema.safeParse({ ...batchInput, batchCode: undefined, houseIdentifier: "a" }).success).toBe(true);
    expect(batchCreateSchema.safeParse({ ...batchInput, batchCode: undefined, houseIdentifier: "House A" }).success).toBe(false);
  });
});
