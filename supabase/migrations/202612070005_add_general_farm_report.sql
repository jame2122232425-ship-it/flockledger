-- Add a comprehensive farm-wide report composed from all existing report RPCs.
alter type public.farm_report_category add value if not exists 'general';

create or replace function public.generate_scheduled_farm_report(
  p_farm_id uuid,
  p_category public.farm_report_category,
  p_period_start date,
  p_period_end date
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_report jsonb;
  v_executive jsonb;
  v_batches jsonb;
  v_daily jsonb;
  v_growth jsonb;
  v_feed jsonb;
  v_health jsonb;
  v_financial jsonb;
  v_employee jsonb;
  v_sections jsonb;
  v_completeness text;
begin
  if coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' then
    raise exception 'Service role required.' using errcode = '42501';
  end if;

  select membership.user_id
    into v_user_id
  from public.farm_memberships membership
  join public.farms farm on farm.id = membership.farm_id
  where membership.farm_id = p_farm_id
    and farm.lifecycle_status = 'active'
    and (
      exists (
        select 1 from public.farm_role_permissions permission
        where permission.role = membership.role
          and permission.permission_key = 'dashboard.view'
      )
      or exists (
        select 1 from public.farm_permission_delegations delegation
        where delegation.farm_id = membership.farm_id
          and delegation.grantee_user_id = membership.user_id
          and delegation.permission_key = 'dashboard.view'
          and delegation.revoked_at is null
      )
    )
  order by case membership.role when 'owner' then 0 when 'manager' then 1 else 2 end
  limit 1;

  if v_user_id is null then
    raise exception 'No authorized active farm member found.' using errcode = '42501';
  end if;

  perform set_config('request.jwt.claim.sub', v_user_id::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_id, 'role', 'authenticated')::text, true);

  if p_category::text = 'general' then
    v_executive := public.get_farm_executive_report(p_farm_id, p_period_start, p_period_end);
    v_batches := public.get_batch_performance_report(p_farm_id, p_period_start, p_period_end);
    v_daily := public.get_daily_operations_report(p_farm_id, p_period_start, p_period_end);
    v_growth := public.get_growth_flock_performance_report(p_farm_id, p_period_start, p_period_end);
    v_feed := public.get_feed_inventory_report(p_farm_id, p_period_start, p_period_end);
    v_health := public.get_poultry_health_report(p_farm_id, p_period_start, p_period_end);
    v_financial := public.get_financial_performance_report(p_farm_id, p_period_start, p_period_end);
    v_employee := public.get_employee_activity_report(p_farm_id, p_period_start, p_period_end);
    v_sections := jsonb_build_object(
      'executive', v_executive,
      'batch_performance', v_batches,
      'daily_operations', v_daily,
      'growth_flock_performance', v_growth,
      'feed_inventory', v_feed,
      'poultry_health', v_health,
      'financial_performance', v_financial,
      'employee_activity', v_employee
    );
    select case
      when exists (select 1 from jsonb_array_elements(jsonb_build_array(v_executive, v_batches, v_daily, v_growth, v_feed, v_health, v_financial, v_employee)) source where source->>'data_completeness' = 'reconciliation_required') then 'reconciliation_required'
      when exists (select 1 from jsonb_array_elements(jsonb_build_array(v_executive, v_batches, v_daily, v_growth, v_feed, v_health, v_financial, v_employee)) source where source->>'data_completeness' = 'unavailable') then 'unavailable'
      when exists (select 1 from jsonb_array_elements(jsonb_build_array(v_executive, v_batches, v_daily, v_growth, v_feed, v_health, v_financial, v_employee)) source where source->>'data_completeness' <> 'complete') then 'partially_complete'
      else 'complete'
    end into v_completeness;

    v_report := jsonb_build_object(
      'farm_id', p_farm_id,
      'reporting_period_start', p_period_start,
      'reporting_period_end', p_period_end,
      'title', 'General Farm Report',
      'category', 'general',
      'overview', v_executive->'overview',
      'financials', jsonb_build_object(
        'recognized_revenue', coalesce(v_financial->'total_revenue_kes', v_executive->'financials'->'recognized_revenue'),
        'cash_collected', coalesce(v_financial->'total_cash_collected_kes', v_executive->'financials'->'cash_collected'),
        'outstanding_receivables', coalesce(v_financial->'total_outstanding_kes', v_executive->'financials'->'outstanding_receivables'),
        'total_costs', v_executive->'financials'->'total_costs',
        'net_profit', v_executive->'financials'->'net_profit'
      ),
      'batches', jsonb_build_object(
        'batch_count', v_batches->'batch_count',
        'birds_present_estimate', v_growth->'birds_present_estimate',
        'alive_on_hand', v_growth->'alive_on_hand',
        'feed_conversion_ratio_estimate', v_growth->'feed_conversion_ratio_estimate',
        'days_to_market_estimate', v_growth->'days_to_market_estimate'
      ),
      'health', v_health - array['farm_id', 'reporting_period_start', 'reporting_period_end', 'generated_at', 'data_completeness', 'incidents'],
      'inventory', jsonb_build_object(
        'total_feed_kg', v_feed->'total_feed_kg',
        'total_feed_cost_kes', v_feed->'total_feed_cost_kes',
        'feed_types_delivered', v_feed->'feed_types_delivered',
        'birds_present', v_feed->'birds_present',
        'deliveries', v_feed->'feed_deliveries'
      ),
      'employees', v_employee->'workers',
      'growth', jsonb_build_object(
        'birds_present_estimate', v_growth->'birds_present_estimate',
        'alive_on_hand', v_growth->'alive_on_hand',
        'feed_conversion_ratio_estimate', v_growth->'feed_conversion_ratio_estimate',
        'days_to_market_estimate', v_growth->'days_to_market_estimate'
      ),
      'sections', v_sections,
      'data_completeness', v_completeness,
      'generated_at', now()
    );
  else
    case p_category::text
      when 'executive' then v_report := public.get_farm_executive_report(p_farm_id, p_period_start, p_period_end);
      when 'batch_performance' then v_report := public.get_batch_performance_report(p_farm_id, p_period_start, p_period_end);
      when 'daily_operations' then v_report := public.get_daily_operations_report(p_farm_id, p_period_start, p_period_end);
      when 'growth_flock_performance' then v_report := public.get_growth_flock_performance_report(p_farm_id, p_period_start, p_period_end);
      when 'feed_inventory' then v_report := public.get_feed_inventory_report(p_farm_id, p_period_start, p_period_end);
      when 'poultry_health' then v_report := public.get_poultry_health_report(p_farm_id, p_period_start, p_period_end);
      when 'financial_performance' then v_report := public.get_financial_performance_report(p_farm_id, p_period_start, p_period_end);
      when 'employee_activity' then v_report := public.get_employee_activity_report(p_farm_id, p_period_start, p_period_end);
    end case;
  end if;

  return v_report;
end;
$$;

revoke all on function public.generate_scheduled_farm_report(uuid, public.farm_report_category, date, date) from public, anon, authenticated;
grant execute on function public.generate_scheduled_farm_report(uuid, public.farm_report_category, date, date) to service_role;

notify pgrst, 'reload schema';
