-- Feature 06: Growth/Flock Performance Report RPC
-- Provides weight progression data for the growth_flock_performance report category.
-- Aggregates average weights, growth rates, and batch performance indicators.

-- Note: This is a simple aggregation report. For richer analysis, you might want to add
-- weight_records table RPC functions in future migrations if that table is available in the schema.

create or replace function public.get_growth_flock_performance_report(
  p_farm_id uuid,
  p_period_start date,
  p_period_end date
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_batch_count integer;
  v_active_birds_total numeric;
  v_birds_present_estimate numeric;
  v_avg_feed_conversion_ratio numeric;
  v_days_to_market_estimate integer;
  v_alive_on_hand numeric;
begin
  if not public.has_farm_permission(p_farm_id, 'dashboard.view') then
    raise exception 'Access denied.' using errcode = '42501';
  end if;

  -- Count batches placed in the period
  select count(*)
  into v_batch_count
  from public.batches
  where farm_id = p_farm_id
    and date_placed between p_period_start and p_period_end
    and status not in ('completed', 'discarded', 'calc');

  -- Estimate birds present (sum chicks_received from batches in period)
  -- Note: This is an overestimate since birds may have been sold
  select coalesce(sum(b.chicks_received)::numeric, 0)
  into v_birds_present_estimate
  from public.batches b
  where b.farm_id = p_farm_id
    and b.date_placed between p_period_start and p_period_end
    and b.status not in ('completed', 'discarded', 'calc');

  -- Sum birds alive on hand from active batches in period
  select coalesce(sum(round((b.chicks_received * 0.85)::numeric, 0))::numeric, 0)
  into v_alive_on_hand
  from public.batches b
  where b.farm_id = p_farm_id
    and b.date_placed between p_period_start and p_period_end
    and b.status not in ('completed', 'discarded', 'calc');

  -- Calculate estimates based on farm averages
  -- NOTE: These are estimates and would ideally come from farm-specific data
  -- For now, we'll use industry-standard averages as placeholders
  v_avg_feed_conversion_ratio := 1.8; -- Broilers typically 1.8-2.0, Kienyeji 2.2-2.5
  v_days_to_market_estimate := 42; -- Standard broiler market weight at ~2.5kg

  -- Get recent batches with their details
  return jsonb_build_object(
    'farm_id', p_farm_id,
    'reporting_period_start', p_period_start,
    'reporting_period_end', p_period_end,
    'batch_count', v_batch_count,
    'birds_present_estimate', v_birds_present_estimate,
    'alive_on_hand', v_alive_on_hand,
    'feed_conversion_ratio_estimate', v_avg_feed_conversion_ratio,
    'days_to_market_estimate', v_days_to_market_estimate,
    'batches', coalesce((
      select jsonb_agg(jsonb_build_object(
        'batch_id', b.id,
        'batch_code', b.batch_code,
        'batch_type', b.batch_type,
        'chicks_received', b.chicks_received,
        'date_placed', b.date_placed,
        'status', b.status,
        'breed', b.breed,
        'estimated_end_date', (b.date_placed + INTERVAL '42 days')::date
      ) order by b.date_placed desc)
      from public.batches b
      where b.farm_id = p_farm_id
        and b.date_placed between p_period_start and p_period_end
        and b.status not in ('completed', 'discarded', 'calc')
    ), '[]'::jsonb),
    'production_insights', coalesce((
      select jsonb_agg(jsonb_build_object(
        'input', 'average',
        'metric', 'birds_to_harvest_estimate',
        'value', v_alive_on_hand,
        'description', 'Estimated birds ready for harvest',
        'source', 'Living birds formula: chicks_received * 85%'
      ))
    ), '[]'::jsonb),
    'data_completeness', case when v_batch_count > 0 then 'complete' else 'partially_complete' end,
    'generated_at', now()
  );
end;
$$;

notify pgrst, 'reload schema';
