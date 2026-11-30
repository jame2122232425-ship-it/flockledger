import { z } from "zod";

export const broodingObservationCreateSchema = z.object({
  farmId: z.string().uuid(),
  batchId: z.string().uuid(),
  observationDate: z.iso.date(),
  observationTime: z.iso.time(),
  brooderTempC: z.number().min(-20).max(80).nullable().optional(),
  houseTempC: z.number().min(-20).max(80).nullable().optional(),
  houseTempMinC: z.number().min(-20).max(80).nullable().optional(),
  houseTempMaxC: z.number().min(-20).max(80).nullable().optional(),
  humidityPercent: z.number().min(0).max(100).nullable().optional(),
  chickBehavior: z.enum(["spread", "huddled", "panting", "other"]).nullable().optional(),
  behaviorDetails: z.string().trim().max(1000).nullable().optional(),
  actionTaken: z.string().trim().max(2000).nullable().optional(),
  initials: z.string().trim().max(16).nullable().optional(),
}).refine((value) => value.brooderTempC != null || value.houseTempC != null
  || value.houseTempMinC != null || value.houseTempMaxC != null
  || value.humidityPercent != null || value.chickBehavior != null,
"Enter at least one observation.")
  .refine(
    (value) => value.houseTempMinC == null || value.houseTempMaxC == null
      || value.houseTempMinC <= value.houseTempMaxC,
    { message: "Minimum house temperature cannot exceed maximum temperature.", path: ["houseTempMaxC"] },
  );
