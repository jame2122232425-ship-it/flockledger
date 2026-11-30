import { createFarmRecordCollection } from "@/lib/api/farm-record-collection";
import { broodingObservationCreateSchema } from "@/lib/validation/brooding-observations";

export const { GET, POST } = createFarmRecordCollection({
  table: "brooding_observations",
  fields: "id, farm_id, batch_id, observation_date, observation_time, brooder_temp_c, house_temp_c, house_temp_min_c, house_temp_max_c, humidity_percent, chick_behavior, behavior_details, action_taken, initials, created_at",
  orderBy: "observation_date",
  supportsBatchFilter: true,
  createSchema: broodingObservationCreateSchema,
  toDatabaseRecord: (record) => ({
    farm_id: record.farmId,
    batch_id: record.batchId,
    observation_date: record.observationDate,
    observation_time: record.observationTime,
    brooder_temp_c: record.brooderTempC ?? null,
    house_temp_c: record.houseTempC ?? null,
    house_temp_min_c: record.houseTempMinC ?? null,
    house_temp_max_c: record.houseTempMaxC ?? null,
    humidity_percent: record.humidityPercent ?? null,
    chick_behavior: record.chickBehavior ?? null,
    behavior_details: record.behaviorDetails ?? null,
    action_taken: record.actionTaken ?? null,
    initials: record.initials ?? null,
  }),
});
