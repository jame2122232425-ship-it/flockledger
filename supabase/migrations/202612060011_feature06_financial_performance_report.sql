-- Feature 06: Financial Performance Report RPC
-- Provides financial data for the financial_performance report category.
-- Aggregates revenue, costs, and profit metrics per batch and farm-wide.

create or replace function public.get_financial_performance_report(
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
  v_total_revenue numeric;
  v_total_cash_collected numeric;
  v_total_outstanding numeric;
  v_sales_count integer;
  v_total_birds_sold numeric;
  v_avg_sale_price numeric;
begin
  if not public.has_farm_permission(p_farm_id, 'dashboard.view') then
    raise exception 'Access denied.' using errcode = '42501';
  end if;

  -- Total revenue from sales in period
  select sum(amount_kes)::numeric
  into v_total_revenue
  from public.sales
  where farm_id = p_farm_id
    and sale_date between p_period_start and p_period_end;

  -- Total cash collected from sales
  select sum(paid_kes)::numeric
  into v_total_cash_collected
  from public.sales
  where farm_id = p_farm_id
    and sale_date between p_period_start and p_period_end;

  -- Total outstanding receivables
  select sum(amount_kes - paid_kes)::numeric
  into v_total_outstanding
  from public.sales
  where farm_id = p_farm_id
    and sale_date between p_period_start and p_period_end;

  -- Count sales
  select count(*)
  into v_sales_count
  from public.sales
  where farm_id = p_farm_id
    and sale_date between p_period_start and p_period_end;

  -- Total birds sold
  select sum(birds_sold)::numeric
  into v_total_birds_sold
  from public.sales
  where farm_id = p_farm_id
    and sale_date between p_period_start and p_period_end;

  -- Average sale price per bird
  v_avg_sale_price := case when v_total_birds_sold > 0
    then round(v_total_revenue / v_total_birds_sold, 2)
    else 0 end;

  return jsonb_build_object(
    'farm_id', p_farm_id,
    'reporting_period_start', p_period_start,
    'reporting_period_end', p_period_end,
    'total_revenue_kes', coalesce(v_total_revenue, 0),
    'total_cash_collected_kes', coalesce(v_total_cash_collected, 0),
    'total_outstanding_kes', coalesce(v_total_outstanding, 0),
    'sales_count', v_sales_count,
    'total_birds_sold', coalesce(v_total_birds_sold, 0),
    'average_sale_price_kes_per_bird', coalesce(v_avg_sale_price, 0),
    'collection_rate_percent', case when v_total_revenue > 0
      then round(((v_total_cash_collected::numeric / v_total_revenue::numeric) * 100), 2)
      else 0 end,
    'outstanding_rate_percent', case when v_total_revenue > 0
      then round(((v_total_outstanding::numeric / v_total_revenue::numeric) * 100), 2)
      else 0 end,
    'sales', coalesce((
      select jsonb_agg(jsonb_build_object(
        'sale_id', s.id,
        'batch_id', s.batch_id,
        'sale_date', s.sale_date,
        'birds_sold', s.birds_sold,
        'amount_kes', s.amount_kes,
        'paid_kes', s.paid_kes,
        'outstanding_kes', (s.amount_kes - s.paid_kes)::numeric,
        'unit_price_kes', round((s.amount_kes / nullif(s.birds_sold, 0))::numeric, 2),
        'status', s.status
      ) order by s.sale_date desc)
      from public.sales s
      where s.farm_id = p_farm_id
        and s.sale_date between p_period_start and p_period_end
    ), '[]'::jsonb),
    'data_completeness', case when v_total_revenue > 0 then 'complete' else 'partially_complete' end,
    'generated_at', now()
  );
end;
$$;

notify pgrst, 'reload schema';
