-- Rebuild the feed inventory report from the existing feed_deliveries schema.
-- Deliveries store bags and kg_per_bag; they do not store quantity_kg,
-- deleted_at, or a delivery status.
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

  select coalesce(sum(fd.bags * fd.kg_per_bag), 0)::numeric,
         coalesce(sum(fd.bags * fd.price_per_bag), 0)::numeric,
         array_agg(distinct fd.feed_type)
  into v_total_feed_kg, v_total_feed_cost_kes, v_distinct_feed_types
  from public.feed_deliveries fd
  where fd.farm_id = p_farm_id
    and fd.delivery_date between p_period_start and p_period_end;

  select coalesce(sum(b.chicks_received)::numeric, 0)
  into v_birds_present
  from public.batches b
  where b.farm_id = p_farm_id
    and b.date_placed <= p_period_end
    and (b.date_sold_out is null or b.date_sold_out >= p_period_start);

  return jsonb_build_object(
    'farm_id', p_farm_id,
    'reporting_period_start', p_period_start,
    'reporting_period_end', p_period_end,
    'total_feed_kg', v_total_feed_kg,
    'total_feed_cost_kes', v_total_feed_cost_kes,
    'feed_types_delivered', coalesce(v_distinct_feed_types, '{}'),
    'birds_present', v_birds_present,
    'feed_cost_per_bird_kes', case when v_birds_present > 0 then v_total_feed_cost_kes / v_birds_present else 0 end,
    'feed_deliveries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'delivery_id', fd.id,
        'feed_type', fd.feed_type,
        'delivery_date', fd.delivery_date,
        'quantity_kg', fd.bags * fd.kg_per_bag,
        'bags', fd.bags,
        'kg_per_bag', fd.kg_per_bag,
        'price_per_bag', fd.price_per_bag,
        'total_cost_kes', fd.bags * fd.price_per_bag,
        'supplier', fd.supplier,
        'batch_id', fd.batch_id
      ) order by fd.delivery_date desc, fd.created_at desc)
      from public.feed_deliveries fd
      where fd.farm_id = p_farm_id
        and fd.delivery_date between p_period_start and p_period_end
    ), '[]'::jsonb),
    'data_completeness', case
      when exists (
        select 1 from public.feed_deliveries fd
        where fd.farm_id = p_farm_id
          and fd.delivery_date between p_period_start and p_period_end
      ) then 'complete'
      else 'partially_complete'
    end,
    'generated_at', now()
  );
end;
$$;

notify pgrst, 'reload schema';
