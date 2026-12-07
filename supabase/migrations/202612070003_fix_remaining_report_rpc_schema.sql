-- Align the remaining report RPCs with the current FlockLedger schema.

create or replace function public.get_farm_executive_report(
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
  v_active_batches integer := 0;
  v_new_batches integer := 0;
  v_closed_batches integer := 0;
  v_birds_placed numeric := 0;
  v_live_population numeric := 0;
  v_birds_sold numeric := 0;
  v_mortality numeric := 0;
  v_culls numeric := 0;
  v_total_revenue numeric := 0;
  v_cash_collected numeric := 0;
  v_outstanding_receivables numeric := 0;
  v_total_costs numeric := 0;
  v_net_profit numeric := 0;
  v_financial_report jsonb;
begin
  if not public.has_farm_permission(p_farm_id, 'dashboard.view') then
    raise exception 'Access denied.' using errcode = '42501';
  end if;

  select count(*)::integer
    into v_active_batches
  from public.batches batch
  where batch.farm_id = p_farm_id
    and batch.date_placed <= p_period_end
    and (batch.date_sold_out is null or batch.date_sold_out >= p_period_start);

  select count(*)::integer, coalesce(sum(batch.chicks_received), 0)
    into v_new_batches, v_birds_placed
  from public.batches batch
  where batch.farm_id = p_farm_id
    and batch.date_placed between p_period_start and p_period_end;

  select count(*)::integer
    into v_closed_batches
  from public.batches batch
  where batch.farm_id = p_farm_id
    and batch.date_sold_out between p_period_start and p_period_end;

  select coalesce(sum(greatest(
      batch.chicks_received - coalesce(losses.total_losses, 0) - coalesce(sales.total_birds_sold, 0), 0)
    ), 0)
    into v_live_population
  from public.batches batch
  left join lateral (
    select sum(record.dead + record.culled) as total_losses
    from public.daily_records record
    where record.farm_id = batch.farm_id
      and record.batch_id = batch.id
      and record.record_date <= p_period_end
  ) losses on true
  left join lateral (
    select sum(sale.birds_sold) as total_birds_sold
    from public.sales sale
    where sale.farm_id = batch.farm_id
      and sale.batch_id = batch.id
      and sale.sale_date <= p_period_end
  ) sales on true
  where batch.farm_id = p_farm_id
    and batch.date_placed <= p_period_end
    and (batch.date_sold_out is null or batch.date_sold_out > p_period_end);

  select coalesce(sum(sale.birds_sold), 0)
    into v_birds_sold
  from public.sales sale
  where sale.farm_id = p_farm_id
    and sale.sale_date between p_period_start and p_period_end;

  select coalesce(sum(record.dead), 0), coalesce(sum(record.culled), 0)
    into v_mortality, v_culls
  from public.daily_records record
  where record.farm_id = p_farm_id
    and record.record_date between p_period_start and p_period_end;

  v_financial_report := public.get_financial_performance_report(
    p_farm_id, p_period_start, p_period_end
  );
  v_total_revenue := coalesce((v_financial_report ->> 'total_revenue_kes')::numeric, 0);
  v_cash_collected := coalesce((v_financial_report ->> 'total_cash_collected_kes')::numeric, 0);
  v_outstanding_receivables := coalesce((v_financial_report ->> 'total_outstanding_kes')::numeric, 0);

  select coalesce(sum(expense.amount_kes), 0)
    into v_total_costs
  from public.batch_attributable_expenses expense
  where expense.farm_id = p_farm_id
    and expense.expense_date between p_period_start and p_period_end;

  v_net_profit := v_total_revenue - v_total_costs;

  return jsonb_build_object(
    'farm_id', p_farm_id,
    'reporting_period_start', p_period_start,
    'reporting_period_end', p_period_end,
    'overview', jsonb_build_object(
      'active_batches', v_active_batches,
      'new_batches', v_new_batches,
      'closed_batches', v_closed_batches,
      'birds_placed', v_birds_placed,
      'live_population', v_live_population,
      'birds_sold', v_birds_sold,
      'mortality', v_mortality,
      'culls', v_culls,
      'survival_rate_percent', case when v_birds_placed > 0
        then round(((v_birds_placed - v_mortality - v_culls)::numeric / v_birds_placed) * 100, 2)
        else 0 end
    ),
    'financials', jsonb_build_object(
      'recognized_revenue', v_total_revenue,
      'cash_collected', v_cash_collected,
      'outstanding_receivables', v_outstanding_receivables,
      'total_costs', v_total_costs,
      'net_profit', v_net_profit,
      'costs_basis', 'Batch attributable expenses dated within the reporting period'
    ),
    'data_completeness', case when v_active_batches > 0 or v_new_batches > 0
      then 'complete' else 'partially_complete' end,
    'generated_at', now()
  );
end;
$$;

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
  v_feed_delivery_count integer := 0;
  v_mortality_sum numeric := 0;
  v_culls_sum numeric := 0;
  v_record_count integer := 0;
  v_inventory_alert_total integer := 0;
begin
  if not public.has_farm_permission(p_farm_id, 'dashboard.view') then
    raise exception 'Access denied.' using errcode = '42501';
  end if;

  select count(*)::integer into v_feed_delivery_count
  from public.feed_deliveries delivery
  where delivery.farm_id = p_farm_id
    and delivery.delivery_date between p_period_start and p_period_end;

  select coalesce(sum(record.dead), 0), coalesce(sum(record.culled), 0), count(*)::integer
    into v_mortality_sum, v_culls_sum, v_record_count
  from public.daily_records record
  where record.farm_id = p_farm_id
    and record.record_date between p_period_start and p_period_end;

  select count(*)::integer into v_inventory_alert_total
  from public.inventory_alerts alert
  where alert.farm_id = p_farm_id
    and (alert.created_at at time zone 'Africa/Nairobi')::date between p_period_start and p_period_end;

  return jsonb_build_object(
    'farm_id', p_farm_id,
    'reporting_period_start', p_period_start,
    'reporting_period_end', p_period_end,
    'total_mortality', v_mortality_sum,
    'total_culls', v_culls_sum,
    'feed_deliveries_count', v_feed_delivery_count,
    'daily_records_count', v_record_count,
    'inventory_alerts_count', v_inventory_alert_total,
    'feed_deliveries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'delivery_id', delivery.id,
        'feed_type', delivery.feed_type,
        'delivery_date', delivery.delivery_date,
        'quantity_kg', delivery.bags * delivery.kg_per_bag,
        'cost_per_kg', case when delivery.kg_per_bag > 0
          then round((delivery.price_per_bag / delivery.kg_per_bag)::numeric, 2)
          else 0 end,
        'total_cost_kes', delivery.bags * delivery.price_per_bag,
        'supplier', delivery.supplier
      ) order by delivery.delivery_date desc, delivery.created_at desc)
      from public.feed_deliveries delivery
      where delivery.farm_id = p_farm_id
        and delivery.delivery_date between p_period_start and p_period_end
    ), '[]'::jsonb),
    'daily_records_summary', coalesce((
      select jsonb_agg(jsonb_build_object(
        'record_date', recent.record_date,
        'mortality', recent.dead,
        'culls', recent.culled,
        'feed_given_kg', recent.feed_given_kg
      ) order by recent.record_date desc)
      from (
        select record.record_date, record.dead, record.culled, record.feed_given_kg
        from public.daily_records record
        where record.farm_id = p_farm_id
          and record.record_date between p_period_start and p_period_end
        order by record.record_date desc, record.created_at desc
        limit 30
      ) recent
    ), '[]'::jsonb),
    'inventory_alerts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'alert_id', alert.id,
        'item_id', alert.item_id,
        'alert_type', alert.alert_type,
        'message', alert.message,
        'is_acknowledged', alert.is_acknowledged,
        'created_at', alert.created_at
      ) order by alert.created_at desc)
      from public.inventory_alerts alert
      where alert.farm_id = p_farm_id
        and (alert.created_at at time zone 'Africa/Nairobi')::date between p_period_start and p_period_end
    ), '[]'::jsonb),
    'data_completeness', case when v_feed_delivery_count + v_record_count > 0
      then 'complete' else 'partially_complete' end,
    'generated_at', now()
  );
end;
$$;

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
  v_batch_count integer := 0;
  v_birds_present_estimate numeric := 0;
  v_alive_on_hand numeric := 0;
  v_avg_feed_conversion_ratio numeric := 1.8;
  v_days_to_market_estimate integer := 42;
begin
  if not public.has_farm_permission(p_farm_id, 'dashboard.view') then
    raise exception 'Access denied.' using errcode = '42501';
  end if;

  select count(*)::integer,
         coalesce(sum(batch.chicks_received), 0)
    into v_batch_count, v_birds_present_estimate
  from public.batches batch
  where batch.farm_id = p_farm_id
    and batch.date_placed <= p_period_end
    and (batch.date_sold_out is null or batch.date_sold_out >= p_period_start);

  select coalesce(sum(greatest(
      batch.chicks_received - coalesce(losses.total_losses, 0) - coalesce(sales.total_birds_sold, 0), 0)
    ), 0)
    into v_alive_on_hand
  from public.batches batch
  left join lateral (
    select sum(record.dead + record.culled) as total_losses
    from public.daily_records record
    where record.farm_id = batch.farm_id
      and record.batch_id = batch.id
      and record.record_date <= p_period_end
  ) losses on true
  left join lateral (
    select sum(sale.birds_sold) as total_birds_sold
    from public.sales sale
    where sale.farm_id = batch.farm_id
      and sale.batch_id = batch.id
      and sale.sale_date <= p_period_end
  ) sales on true
  where batch.farm_id = p_farm_id
    and batch.date_placed <= p_period_end
    and (batch.date_sold_out is null or batch.date_sold_out > p_period_end);

  return jsonb_build_object(
    'farm_id', p_farm_id,
    'reporting_period_start', p_period_start,
    'reporting_period_end', p_period_end,
    'batch_count', v_batch_count,
    'birds_present_estimate', v_birds_present_estimate,
    'alive_on_hand', v_alive_on_hand,
    'feed_conversion_ratio_estimate', v_avg_feed_conversion_ratio,
    'days_to_market_estimate', v_days_to_market_estimate,
    'estimate_method', 'Industry reference values; replace with recorded feed and weight history for measured metrics',
    'batches', coalesce((
      select jsonb_agg(jsonb_build_object(
        'batch_id', batch.id,
        'batch_code', batch.batch_code,
        'batch_type', batch.batch_type,
        'breed', batch.strain,
        'chicks_received', batch.chicks_received,
        'date_placed', batch.date_placed,
        'status', batch.status,
        'estimated_end_date', (batch.date_placed + interval '42 days')::date
      ) order by batch.date_placed desc)
      from public.batches batch
      where batch.farm_id = p_farm_id
        and batch.date_placed <= p_period_end
        and (batch.date_sold_out is null or batch.date_sold_out >= p_period_start)
    ), '[]'::jsonb),
    'production_insights', jsonb_build_array(jsonb_build_object(
      'input', 'estimate',
      'metric', 'birds_alive_at_period_end',
      'value', v_alive_on_hand,
      'description', 'Estimated birds remaining after recorded mortality, culls, and sales',
      'source', 'Batch placement counts less recorded daily losses and sales through period end'
    )),
    'data_completeness', case when v_batch_count > 0 then 'complete' else 'partially_complete' end,
    'generated_at', now()
  );
end;
$$;

notify pgrst, 'reload schema';
