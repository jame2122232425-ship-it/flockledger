-- Feature 06: Daily Operations Report RPC
-- Provides daily operations data for the daily_operations report category.
-- Aggregates mortality, culls, feed deliveries, and inventory usage.

create or replace function public.get_daily_operations_report(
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
  v_feed_delivery_count integer;
  v_mortality_sum numeric;
  v_culls_sum numeric;
  v_record_count integer;
  v_inventory_alert_total integer;
begin
  if not public.has_farm_permission(p_farm_id, 'dashboard.view') then
    raise exception 'Access denied.' using errcode = '42501';
  end if;

  -- Count feed deliveries in the period
  select count(*)
  into v_feed_delivery_count
  from public.feed_deliveries
  where farm_id = p_farm_id
    and delivery_date between p_period_start and p_period_end;

  -- Sum mortality from daily_records
  select sum(dead)
  into v_mortality_sum
  from public.daily_records
  where farm_id = p_farm_id
    and record_date between p_period_start and p_period_end;

  -- Sum culls from daily_records
  select sum(culled)
  into v_culls_sum
  from public.daily_records
  where farm_id = p_farm_id
    and record_date between p_period_start and p_period_end;

  -- Count daily records entries
  select count(*)
  into v_record_count
  from public.daily_records
  where farm_id = p_farm_id
    and record_date between p_period_start and p_period_end;

  -- Get inventory alerts count
  select count(*)
  into v_inventory_alert_total
  from public.inventory_alerts
  where farm_id = p_farm_id
    and alert_date >= p_period_start
    and (closed_at is null or closed_at >= p_period_start)
    and (
      closed_at is null
      or (closed_at::date < p_period_end or closed_at::date >= p_period_start)
    );

  return jsonb_build_object(
    'farm_id', p_farm_id,
    'reporting_period_start', p_period_start,
    'reporting_period_end', p_period_end,
    'total_mortality', coalesce(v_mortality_sum, 0)::numeric,
    'total_culls', coalesce(v_culls_sum, 0)::numeric,
    'feed_deliveries_count', v_feed_delivery_count,
    'daily_records_count', v_record_count,
    'inventory_alerts_count', v_inventory_alert_total,
    'feed_deliveries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'delivery_id', fd.id,
        'feed_type', fd.feed_type,
        'delivery_date', fd.delivery_date,
        'quantity_kg', fd.quantity_kg,
        'cost_per_kg', fd.cost_per_kg,
        'total_cost_kes', (fd.quantity_kg * fd.cost_per_kg)::numeric,
        'supplier', fd.supplier,
        'status', fd.status
      ) order by fd.delivery_date desc)
      from public.feed_deliveries fd
      where fd.farm_id = p_farm_id
        and fd.delivery_date between p_period_start and p_period_end
        and fd.deleted_at is null
    ), '[]'::jsonb),
    'daily_records_summary', coalesce((
      select jsonb_agg(jsonb_build_object(
        'record_date', dr.record_date,
        'total_birds', (dr.dead + dr.culled)::numeric,
        'feed_given_kg', dr.feed_given_kg
      ) order by dr.record_date desc)
      from public.daily_records dr
      where dr.farm_id = p_farm_id
        and dr.record_date between p_period_start and p_period_end
      limit 30
    ), '[]'::jsonb),
    'inventory_alerts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'alert_id', ia.id,
        'inventory_type', ia.inventory_type,
        'alert_date', ia.alert_date,
        'current_stock_level', ia.current_stock_level,
        'target_level', ia.target_level,
        'reorder_point', ia.reorder_point,
        'severity', ia.severity,
        'description', ia.description,
        'closed_at', ia.closed_at
      ) order by ia.alert_date desc)
      from public.inventory_alerts ia
      where ia.farm_id = p_farm_id
        and ia.alert_date >= p_period_start
        and (
          ia.closed_at is null
          or (ia.closed_at::date < p_period_end or ia.closed_at::date >= p_period_start)
        )
    ), '[]'::jsonb),
    'data_completeness', case
      when v_feed_delivery_count + v_record_count > 0 then 'complete'
      else 'partially_complete'
    end,
    'generated_at', now()
  );
end;
$$;

notify pgrst, 'reload schema';
