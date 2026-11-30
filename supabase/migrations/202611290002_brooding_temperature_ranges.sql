alter table public.brooding_observations
  add column house_temp_min_c numeric(5, 1),
  add column house_temp_max_c numeric(5, 1),
  drop constraint if exists brooding_observations_check,
  add constraint brooding_house_temperature_bounds
    check (
      (house_temp_min_c is null or house_temp_min_c between -20 and 80)
      and (house_temp_max_c is null or house_temp_max_c between -20 and 80)
    ),
  add constraint brooding_house_temperature_range
    check (
      house_temp_min_c is null
      or house_temp_max_c is null
      or house_temp_min_c <= house_temp_max_c
    ),
  add constraint brooding_has_observation
    check (
      brooder_temp_c is not null
      or house_temp_c is not null
      or house_temp_min_c is not null
      or house_temp_max_c is not null
      or humidity_percent is not null
      or chick_behavior is not null
    );
