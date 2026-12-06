-- Feature 06: Automated Farm Performance Reports

create type public.farm_report_category as enum (
  'executive',
  'batch_performance',
  'daily_operations',
  'growth_flock_performance',
  'feed_inventory',
  'poultry_health',
  'financial_performance',
  'employee_activity'
);

create type public.farm_report_frequency as enum (
  'daily',
  'weekly',
  'monthly',
  'quarterly',
  'yearly'
);

-- Generated farm reports (snapshots)
create table public.farm_reports (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references public.farms(id) on delete cascade,
  category public.farm_report_category not null,
  reporting_period_start date not null,
  reporting_period_end date not null,
  title text not null,
  summary text,
  data jsonb not null default '{}'::jsonb,
  data_completeness text check (data_completeness in ('complete', 'partially_complete', 'provisional', 'unavailable', 'reconciliation_required')),
  generated_at timestamptz not null default now(),
  generated_by uuid references auth.users(id),
  generation_method text check (generation_method in ('manual', 'scheduled')),
  file_url text,
  report_version integer not null default 1,
  created_at timestamptz not null default now()
);

create index farm_reports_farm_category_idx on public.farm_reports(farm_id, category);
create index farm_reports_period_idx on public.farm_reports(farm_id, reporting_period_start, reporting_period_end);
create index farm_reports_generated_at_idx on public.farm_reports(generated_at desc);

alter table public.farm_reports enable row level security;

create policy farm_reports_select on public.farm_reports for select to authenticated
  using (public.has_farm_permission(farm_id, 'dashboard.view'));

create policy farm_reports_insert on public.farm_reports for insert to authenticated
  with check (public.has_farm_permission(farm_id, 'dashboard.view'));

-- Automated report schedules
create table public.farm_report_schedules (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references public.farms(id) on delete cascade,
  schedule_name text not null,
  category public.farm_report_category not null,
  frequency public.farm_report_frequency not null,
  recipients text[] not null default '{}',
  reporting_period_offset integer not null default 1,
  active boolean not null default true,
  last_run_at timestamptz,
  last_run_status text check (last_run_status in ('success', 'failed', 'pending')),
  last_run_error text,
  next_run_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index farm_report_schedules_farm_idx on public.farm_report_schedules(farm_id);
create index farm_report_schedules_active_idx on public.farm_report_schedules(farm_id) where active;
create index farm_report_schedules_next_run_idx on public.farm_report_schedules(next_run_at) where active;

alter table public.farm_report_schedules enable row level security;

create policy farm_report_schedules_select on public.farm_report_schedules for select to authenticated
  using (public.has_farm_permission(farm_id, 'dashboard.view'));

create policy farm_report_schedules_modify on public.farm_report_schedules for all to authenticated
  using (public.has_farm_permission(farm_id, 'staff.manage') or public.has_farm_permission(farm_id, 'finance.corrections.approve'))
  with check (public.has_farm_permission(farm_id, 'staff.manage') or public.has_farm_permission(farm_id, 'finance.corrections.approve'));


-- RPC function to generate executive report summary
create or replace function public.get_farm_executive_report(p_farm_id uuid, p_period_start date, p_period_end date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_active_batches integer;
  v_new_batches integer;
  v_closed_batches integer;
  v_birds_placed integer;
  v_live_population integer;
  v_birds_sold integer;
  v_mortality integer;
  v_culls integer;
  v_total_revenue numeric;
  v_cash_collected numeric;
  v_outstanding_receivables numeric;
  v_total_costs numeric;
  v_net_profit numeric;
  v_data_completeness text;
begin
  if not public.has_farm_permission(p_farm_id, 'dashboard.view') then
    raise exception 'Access denied.' using errcode = '42501';
  end if;

  -- Count batches in period
  select count(*)
  into v_active_batches
  from public.batches
  where farm_id = p_farm_id
    and (closure_date is null or closure_date >= p_period_start);

  select count(*)
  into v_new_batches
  from public.batches
  where farm_id = p_farm_id
    and placement_date between p_period_start and p_period_end;

  select count(*)
  into v_closed_batches
  from public.batches
  where farm_id = p_farm_id
    and closure_date between p_period_start and p_period_end;

  -- Bird population metrics
  select coalesce(sum(initial_birds), 0)
  into v_birds_placed
  from public.batches
  where farm_id = p_farm_id
    and placement_date between p_period_start and p_period_end;

  select coalesce(sum(coalesce(current_live_birds, initial_birds - coalesce(cumulative_deaths, 0) - coalesce(cumulative_culls, 0))), 0)
  into v_live_population
  from public.batches
  where farm_id = p_farm_id
    and (closure_date is null or closure_date >= p_period_start);

  select coalesce(sum(total_birds), 0)
  into v_birds_sold
  from public.sales
  where farm_id = p_farm_id
    and sale_date between p_period_start and p_period_end;

  select coalesce(sum(deaths), 0)
  into v_mortality
  from public.daily_records
  where farm_id = p_farm_id
    and record_date between p_period_start and p_period_end;

  select coalesce(sum(culls), 0)
  into v_culls
  from public.daily_records
  where farm_id = p_farm_id
    and record_date between p_period_start and p_period_end;

  -- Financial metrics
  select coalesce(sum(total_amount), 0),
         coalesce(sum(paid_amount), 0),
         coalesce(sum(balance_due), 0)
  into v_total_revenue, v_cash_collected, v_outstanding_receivables
  from public.sales
  where farm_id = p_farm_id
    and sale_date between p_period_start and p_period_end;

  -- Costs from batch financial summaries
  select coalesce(sum(total_feed_cost + total_chick_cost + total_health_cost + total_labor_cost + total_utility_cost + total_other_cost), 0)
  into v_total_costs
  from public.batch_financial_summaries
  where farm_id = p_farm_id
    and updated_at::date between p_period_start and p_period_end;

  select coalesce(sum(net_recognized_revenue - total_feed_cost - total_chick_cost - total_health_cost - total_labor_cost - total_utility_cost - total_other_cost), 0)
  into v_net_profit
  from public.batch_financial_summaries
  where farm_id = p_farm_id
    and updated_at::date between p_period_start and p_period_end;

  -- Determine data completeness based on availability
  v_data_completeness := case
    when v_active_batches is null then 'unavailable'
    when v_birds_placed > 0 then 'complete'
    else 'partially_complete'
  end;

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
      'survival_rate_percent', case when v_birds_placed > 0 then round(((v_birds_placed - v_mortality - v_culls)::numeric / v_birds_placed) * 100, 2) else 0 end
    ),
    'financials', jsonb_build_object(
      'recognized_revenue', v_total_revenue,
      'cash_collected', v_cash_collected,
      'outstanding_receivables', v_outstanding_receivables,
      'total_costs', v_total_costs,
      'net_profit', v_net_profit
    ),
    'data_completeness', v_data_completeness,
    'generated_at', now()
  );
end;
$$;

notify pgrst, 'reload schema';
