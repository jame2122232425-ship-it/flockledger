-- Feature 06: Batch Performance Report RPC
-- Provides batch-level performance data for the batch_performance report category.
-- Builds on Feature 05's batch profitability concepts but aggregates across all
-- batches in a reporting period for a farm.

create or replace function public.get_batch_performance_report(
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
begin
  if not public.has_farm_permission(p_farm_id, 'dashboard.view') then
    raise exception 'Access denied.' using errcode = '42501';
  end if;

  -- Count batches placed in the period
  select count(*)
  into v_batch_count
  from public.batches
  where farm_id = p_farm_id
    and date_placed between p_period_start and p_period_end;

  return jsonb_build_object(
    'farm_id', p_farm_id,
    'reporting_period_start', p_period_start,
    'reporting_period_end', p_period_end,
    'batch_count', v_batch_count,
    'batches', coalesce((
      select jsonb_agg(jsonb_build_object(
        'batch_id', b.id,
        'batch_code', b.batch_code,
        'batch_type', b.batch_type,
        'date_placed', b.date_placed,
        'status', b.status,
        'chicks_received', b.chicks_received,
        'birds_sold', coalesce(s.birds_sold, 0),
        'mortality', coalesce(d.mortality, 0),
        'culls', coalesce(d.culls, 0),
        'survival_rate_percent', case when b.chicks_received > 0
          then round(((b.chicks_received - coalesce(d.mortality, 0) - coalesce(d.culls, 0))::numeric / b.chicks_received) * 100, 2)
          else 0 end,
        'revenue_kes', coalesce(s.revenue, 0),
        'cash_collected_kes', coalesce(s.cash_collected, 0),
        'outstanding_receivables_kes', coalesce(s.outstanding, 0),
        'feed_given_kg', coalesce(d.feed_given_kg, 0),
        'cost_per_bird_kes', 0,
        'profit_per_bird_kes', 0,
        'profit_margin_percent', 0
      ) order by b.date_placed desc)
      from public.batches b
      left join (
        select batch_id,
          sum(birds_sold) as birds_sold,
          sum(amount_kes) as revenue,
          sum(paid_kes) as cash_collected,
          sum(amount_kes - paid_kes) as outstanding
        from public.sales
        where farm_id = p_farm_id
          and sale_date between p_period_start and p_period_end
        group by batch_id
      ) s on s.batch_id = b.id
      left join (
        select batch_id,
          sum(dead) as mortality,
          sum(culled) as culls,
          sum(feed_given_kg) as feed_given_kg
        from public.daily_records
        where farm_id = p_farm_id
          and record_date between p_period_start and p_period_end
        group by batch_id
      ) d on d.batch_id = b.id
      where b.farm_id = p_farm_id
        and b.date_placed between p_period_start and p_period_end
    ), '[]'::jsonb),
    'data_completeness', case when v_batch_count > 0 then 'complete' else 'partially_complete' end,
    'generated_at', now()
  );
end;
$$;

notify pgrst, 'reload schema';
