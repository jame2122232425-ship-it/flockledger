-- Keep financial performance reports aligned with the append-only payment,
-- refund, and correction ledger. sales.status does not exist, and legacy
-- sales.paid_kes is intentionally zero after payments were normalized.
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
  v_total_revenue numeric := 0;
  v_total_cash_collected numeric := 0;
  v_total_outstanding numeric := 0;
  v_sales_count integer := 0;
  v_total_birds_sold numeric := 0;
  v_avg_sale_price numeric := 0;
  v_sales jsonb := '[]'::jsonb;
begin
  if not public.has_farm_permission(p_farm_id, 'dashboard.view') then
    raise exception 'Access denied.' using errcode = '42501';
  end if;

  with refund_totals as (
    select refund.farm_id, refund.payment_id, sum(refund.amount_kes) as refunded_kes
    from public.sale_refunds refund
    where refund.farm_id = p_farm_id
    group by refund.farm_id, refund.payment_id
  ),
  payment_totals as (
    select payment.sale_id,
           sum(payment.amount_kes - coalesce(refund.refunded_kes, 0)) as paid_kes
    from public.sale_payments payment
    left join refund_totals refund
      on refund.farm_id = payment.farm_id and refund.payment_id = payment.id
    where payment.farm_id = p_farm_id
    group by payment.sale_id
  ),
  correction_totals as (
    select correction.source_record_id as sale_id,
           sum(correction.birds_sold_delta)::numeric as birds_sold_delta
    from public.corrections correction
    where correction.farm_id = p_farm_id
      and correction.source_table = 'sales'
      and correction.source_record_id is not null
    group by correction.source_record_id
  ),
  sale_adjustment_totals as (
    select adjustment.sale_id,
           sum(adjustment.birds_sold_delta)::numeric as birds_sold_delta,
           sum(adjustment.revenue_kes_delta) as revenue_kes_delta
    from public.sale_adjustments adjustment
    where adjustment.farm_id = p_farm_id
    group by adjustment.sale_id
  ),
  legacy_revenue_totals as (
    select legacy.source_record_id as sale_id,
           sum(legacy.revenue_kes_delta) as revenue_kes_delta
    from public.legacy_financial_reconciliation legacy
    where legacy.farm_id = p_farm_id
      and legacy.source_table = 'sales'
      and legacy.source_record_id is not null
    group by legacy.source_record_id
  ),
  sale_metrics as (
    select sale.id,
           sale.sale_date,
           sale.batch_id,
           sale.birds_sold::numeric
             + coalesce(correction.birds_sold_delta, 0)
             + coalesce(adjustment.birds_sold_delta, 0) as birds_sold,
           sale.amount_kes
             + coalesce(adjustment.revenue_kes_delta, 0)
             + coalesce(legacy.revenue_kes_delta, 0) as revenue_kes,
           coalesce(payment.paid_kes, 0) as paid_kes
    from public.sales sale
    left join correction_totals correction on correction.sale_id = sale.id
    left join sale_adjustment_totals adjustment on adjustment.sale_id = sale.id
    left join legacy_revenue_totals legacy on legacy.sale_id = sale.id
    left join payment_totals payment on payment.sale_id = sale.id
    where sale.farm_id = p_farm_id
      and sale.sale_date between p_period_start and p_period_end
  )
  select coalesce(sum(metric.revenue_kes), 0),
         coalesce(sum(metric.paid_kes), 0),
         coalesce(sum(greatest(metric.revenue_kes - metric.paid_kes, 0)), 0),
         count(*)::integer,
         coalesce(sum(metric.birds_sold), 0),
         coalesce(jsonb_agg(jsonb_build_object(
           'sale_id', metric.id,
           'batch_id', metric.batch_id,
           'sale_date', metric.sale_date,
           'birds_sold', metric.birds_sold,
           'amount_kes', metric.revenue_kes,
           'paid_kes', metric.paid_kes,
           'outstanding_kes', greatest(metric.revenue_kes - metric.paid_kes, 0),
           'unit_price_kes', round((metric.revenue_kes / nullif(metric.birds_sold, 0))::numeric, 2),
           'payment_status', case
             when metric.paid_kes >= metric.revenue_kes then 'paid'
             when metric.paid_kes > 0 then 'partial'
             else 'unpaid'
           end
         ) order by metric.sale_date desc, metric.id), '[]'::jsonb)
  into v_total_revenue, v_total_cash_collected, v_total_outstanding,
       v_sales_count, v_total_birds_sold, v_sales
  from sale_metrics metric;

  v_avg_sale_price := case when v_total_birds_sold > 0
    then round(v_total_revenue / v_total_birds_sold, 2)
    else 0 end;

  return jsonb_build_object(
    'farm_id', p_farm_id,
    'reporting_period_start', p_period_start,
    'reporting_period_end', p_period_end,
    'total_revenue_kes', v_total_revenue,
    'total_cash_collected_kes', v_total_cash_collected,
    'total_outstanding_kes', v_total_outstanding,
    'sales_count', v_sales_count,
    'total_birds_sold', v_total_birds_sold,
    'average_sale_price_kes_per_bird', v_avg_sale_price,
    'collection_rate_percent', case when v_total_revenue > 0
      then round((v_total_cash_collected / v_total_revenue) * 100, 2)
      else 0 end,
    'outstanding_rate_percent', case when v_total_revenue > 0
      then round((v_total_outstanding / v_total_revenue) * 100, 2)
      else 0 end,
    'sales', v_sales,
    'data_completeness', case when v_sales_count > 0 then 'complete' else 'partially_complete' end,
    'generated_at', now()
  );
end;
$$;

notify pgrst, 'reload schema';
