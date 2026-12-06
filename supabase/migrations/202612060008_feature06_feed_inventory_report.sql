-- Feature 06: Feed Inventory Report RPC
-- Provides feed inventory data for the feed_inventory report category.
-- Aggregates feed deliveries, consumption tracking, and inventory status.

create or replace function public.get_feed_inventory_report(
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
  v_total_feed_kg numeric;
  v_total_feed_cost_kes numeric;
  v_distinct_feed_types text[];
  v_birds_present numeric;
begin
  if not public.has_farm_permission(p_farm_id, 'dashboard.view') then
    raise exception 'Access denied.' using errcode = '42501';
  end if;

  -- Total feed received in the period (kg)
  select sum(fd.quantity_kg)::numeric
  into v_total_feed_kg
  from public.feed_deliveries fd
  where fd.farm_id = p_farm_id
    and fd.delivery_date between p_period_start and p_period_end
    and fd.deleted_at is null;

  -- Total feed cost in the period
  select sum(fd.quantity_kg * fd.price_per_bag)::numeric
  into v_total_feed_cost_kes
  from public.feed_deliveries fd
  where fd.farm_id = p_farm_id
    and fd.delivery_date between p_period_start and p_period_end
    and fd.deleted_at is null;

  -- Distinct feed types delivered
  select array_agg(distinct fd.feed_type)::text[]
  into v_distinct_feed_types
  from public.feed_deliveries fd
  where fd.farm_id = p_farm_id
    and fd.delivery_date between p_period_start and p_period_end
    and fd.deleted_at is null;

  -- Estimate birds present (sum chicks_received from batches in period)
  select coalesce(sum(b.chicks_received)::numeric, 0)
  into v_birds_present
  from public.batches b
  where b.farm_id = p_farm_id
    and b.date_placed between p_period_start and p_period_end;

  -- Get recent feed deliveries for the period
  return jsonb_build_object(
    'farm_id', p_farm_id,
    'reporting_period_start', p_period_start,
    'reporting_period_end', p_period_end,
    'total_feed_kg', coalesce(v_total_feed_kg, 0),
    'total_feed_cost_kes', coalesce(v_total_feed_cost_kes, 0),
    'feed_types_delivered', coalesce(v_distinct_feed_types, '{}'),
    'birds_present', coalesce(v_birds_present, 0),
    'feed_cost_per_bird_kes', case when v_birds_present > 0 then coalesce(v_total_feed_cost_kes, 0) / v_birds_present else 0 end,
    'feed_deliveries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'delivery_id', fd.id,
        'feed_type', fd.feed_type,
        'delivery_date', fd.delivery_date,
        'quantity_kg', fd.quantity_kg,
        'bags', fd.bags,
        'price_per_bag', fd.price_per_bag,
        'total_cost_kes', (fd.quantity_kg * fd.price_per_bag)::numeric,
        'supplier', fd.supplier,
        'status', fd.status
      ) order by fd.delivery_date desc)
      from public.feed_deliveries fd
      where fd.farm_id = p_farm_id
        and fd.delivery_date between p_period_start and p_period_end
        and fd.deleted_at is null
    ), '[]'::jsonb),
    'data_completeness', case
      when v_total_feed_kg is not null then 'complete'
      else 'partially_complete'
    end,
    'generated_at', now()
  );
end;
$$;

notify pgrst, 'reload schema';
