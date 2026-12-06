-- Feature 05: True Batch Profitability Analysis

create type public.batch_financial_status as enum (
  'in_progress',
  'awaiting_reconciliation',
  'provisional',
  'finalized',
  'reopened'
);

-- Batch financial summaries & lifecycle state
create table public.batch_financial_summaries (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references public.farms(id) on delete cascade,
  batch_id uuid not null unique references public.batches(id) on delete cascade,
  financial_status public.batch_financial_status not null default 'in_progress',
  total_chick_cost numeric(12, 2) not null default 0 check (total_chick_cost >= 0),
  total_feed_cost numeric(12, 2) not null default 0 check (total_feed_cost >= 0),
  total_health_cost numeric(12, 2) not null default 0 check (total_health_cost >= 0),
  total_labor_cost numeric(12, 2) not null default 0 check (total_labor_cost >= 0),
  total_utility_cost numeric(12, 2) not null default 0 check (total_utility_cost >= 0),
  total_other_cost numeric(12, 2) not null default 0 check (total_other_cost >= 0),
  gross_sales_revenue numeric(12, 2) not null default 0 check (gross_sales_revenue >= 0),
  total_refunds numeric(12, 2) not null default 0 check (total_refunds >= 0),
  net_recognized_revenue numeric(12, 2) not null default 0,
  cash_collected numeric(12, 2) not null default 0 check (cash_collected >= 0),
  outstanding_receivables numeric(12, 2) not null default 0 check (outstanding_receivables >= 0),
  finalized_at timestamptz,
  finalized_by uuid references auth.users(id),
  reopened_at timestamptz,
  reopened_by uuid references auth.users(id),
  reopened_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index batch_financial_summaries_farm_idx on public.batch_financial_summaries(farm_id);
create index batch_financial_summaries_status_idx on public.batch_financial_summaries(farm_id, financial_status);

alter table public.batch_financial_summaries enable row level security;

create policy batch_financial_summaries_select on public.batch_financial_summaries for select to authenticated
  using (public.has_farm_permission(farm_id, 'finance.view'));

create policy batch_financial_summaries_modify on public.batch_financial_summaries for all to authenticated
  using (public.has_farm_permission(farm_id, 'finance.corrections.approve'))
  with check (public.has_farm_permission(farm_id, 'finance.corrections.approve'));


-- Attributable batch expenses
create table public.batch_attributable_expenses (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references public.farms(id) on delete cascade,
  batch_id uuid not null references public.batches(id) on delete cascade,
  expense_category text not null check (expense_category in ('chicks', 'feed', 'health', 'labor', 'utilities', 'other')),
  amount_kes numeric(12, 2) not null check (amount_kes >= 0),
  expense_date date not null default current_date,
  description text not null,
  reference_id uuid,
  recorded_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create index batch_attributable_expenses_farm_idx on public.batch_attributable_expenses(farm_id);
create index batch_attributable_expenses_batch_idx on public.batch_attributable_expenses(batch_id);

alter table public.batch_attributable_expenses enable row level security;

create policy batch_attributable_expenses_select on public.batch_attributable_expenses for select to authenticated
  using (public.has_farm_permission(farm_id, 'finance.view'));

create policy batch_attributable_expenses_insert on public.batch_attributable_expenses for insert to authenticated
  with check (public.has_farm_permission(farm_id, 'finance.cashbook.create') or public.has_farm_permission(farm_id, 'inventory.manage'));


-- RPC function to calculate batch profitability metrics
create or replace function public.get_batch_profitability(p_farm_id uuid, p_batch_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_batch record;
  v_summary record;
  v_sales record;
  v_costs record;
  v_mortality integer;
  v_birds_sold integer;
  v_total_birds_produced integer;
  v_net_revenue numeric;
  v_total_cost numeric;
  v_gross_profit numeric;
  v_net_profit numeric;
  v_cost_per_bird numeric;
  v_profit_per_bird numeric;
  v_profit_margin numeric;
begin
  -- Check permission
  if not public.has_farm_permission(p_farm_id, 'finance.view') then
    raise exception 'Access denied.' using errcode = '42501';
  end if;

  -- Get batch details
  select * into v_batch from public.batches where id = p_batch_id and farm_id = p_farm_id;
  if not found then
    raise exception 'Batch not found.' using errcode = 'P0001';
  end if;

  -- Get summarized attributable expenses
  select
    coalesce(sum(case when expense_category = 'chicks' then amount_kes else 0 end), 0) as chicks,
    coalesce(sum(case when expense_category = 'feed' then amount_kes else 0 end), 0) as feed,
    coalesce(sum(case when expense_category = 'health' then amount_kes else 0 end), 0) as health,
    coalesce(sum(case when expense_category = 'labor' then amount_kes else 0 end), 0) as labor,
    coalesce(sum(case when expense_category = 'utilities' then amount_kes else 0 end), 0) as utilities,
    coalesce(sum(case when expense_category = 'other' then amount_kes else 0 end), 0) as other,
    coalesce(sum(amount_kes), 0) as total
  into v_costs
  from public.batch_attributable_expenses
  where farm_id = p_farm_id and batch_id = p_batch_id;

  -- Get sales revenue and collections
  select
    coalesce(sum(total_amount), 0) as gross_revenue,
    coalesce(sum(paid_amount), 0) as cash_collected,
    coalesce(sum(balance_due), 0) as outstanding,
    coalesce(sum(total_birds), 0) as birds_sold
  into v_sales
  from public.sales
  where farm_id = p_farm_id and batch_id = p_batch_id;

  -- Get mortality
  select coalesce(sum(deaths), 0) into v_mortality
  from public.daily_records
  where farm_id = p_farm_id and batch_id = p_batch_id;

  v_net_revenue := v_sales.gross_revenue;
  v_total_cost := v_costs.total;
  v_gross_profit := v_net_revenue - (v_costs.chicks + v_costs.feed);
  v_net_profit := v_net_revenue - v_total_cost;

  v_cost_per_bird := case when v_batch.initial_birds > 0 then v_total_cost / v_batch.initial_birds else 0 end;
  v_profit_per_bird := case when v_sales.birds_sold > 0 then v_net_profit / v_sales.birds_sold else 0 end;
  v_profit_margin := case when v_net_revenue > 0 then (v_net_profit / v_net_revenue) * 100 else 0 end;

  return jsonb_build_object(
    'batch_id', p_batch_id,
    'batch_name', v_batch.batch_name,
    'initial_birds', v_batch.initial_birds,
    'birds_sold', v_sales.birds_sold,
    'mortality', v_mortality,
    'costs', jsonb_build_object(
      'chicks', v_costs.chicks,
      'feed', v_costs.feed,
      'health', v_costs.health,
      'labor', v_costs.labor,
      'utilities', v_costs.utilities,
      'other', v_costs.other,
      'total', v_total_cost
    ),
    'revenue', jsonb_build_object(
      'gross_revenue', v_sales.gross_revenue,
      'net_recognized_revenue', v_net_revenue,
      'cash_collected', v_sales.cash_collected,
      'outstanding_receivables', v_sales.outstanding
    ),
    'profitability', jsonb_build_object(
      'gross_profit', v_gross_profit,
      'net_profit', v_net_profit,
      'profit_margin_percent', round(v_profit_margin, 2),
      'cost_per_bird', round(v_cost_per_bird, 2),
      'profit_per_bird', round(v_profit_per_bird, 2)
    )
  );
end;
$$;

notify pgrst, 'reload schema';
