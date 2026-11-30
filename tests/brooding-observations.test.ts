import { describe, expect, it } from "vitest";
import { broodingObservationCreateSchema } from "../src/lib/validation/brooding-observations";

const base = {
  farmId: "11111111-1111-4111-8111-111111111111",
  batchId: "22222222-2222-4222-8222-222222222222",
  observationDate: "2026-11-29",
  observationTime: "08:30:00",
};

describe("brooding observation temperatures", () => {
  it("accepts an ordered house temperature range", () => {
    expect(broodingObservationCreateSchema.safeParse({
      ...base,
      houseTempMinC: 28.5,
      houseTempMaxC: 32,
    }).success).toBe(true);
  });

  it("rejects a minimum above the maximum", () => {
    const result = broodingObservationCreateSchema.safeParse({
      ...base,
      houseTempMinC: 33,
      houseTempMaxC: 30,
    });
    expect(result.success).toBe(false);
  });

  it("continues to accept historical single-temperature observations", () => {
    expect(broodingObservationCreateSchema.safeParse({
      ...base,
      houseTempC: 30,
    }).success).toBe(true);
  });
});
