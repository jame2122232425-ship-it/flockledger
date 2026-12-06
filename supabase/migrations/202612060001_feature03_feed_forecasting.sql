-- Feature 03: Smart Feed and Inventory Forecasting Schema Extensions
-- 1. Feed Phases
create table public.feed_phases (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references public.farms(id) on delete cascade,
  phase_name text not null check (length(trim(phase_name)) between 1 and 64),
  start_day integer not null check (start_day >= 0),
  end_day integer not null check (end_day >= start_day),
  notes text,
  created_at timestamptz not null default now()
);

-- Index for phase lookups
create index feed_phases_farm_idx on public.feed_phases(farm_id);

-- 2. Feed Consumption Logs (linking consumption to batches)
create table public.feed_consumption_logs (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references public.farms(id) on delete cascade,
  batch_id uuid not null references public.batches(id) on delete cascade,
  item_id uuid not null references public.inventory_items(id) on delete cascade,
  consumption_date date not null,
  quantity_kg numeric(12, 3) not null check (quantity_kg > 0),
  recorded_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);

-- Index for performance analysis
create index feed_consumption_batch_item_idx on public.feed_consumption_logs(batch_id, item_id, consumption_date);

-- Enable RLS and simple management policies
alter table public.feed_phases enable row level security;
alter table public.feed_consumption_logs enable row level security;

create policy feed_phases_select on public.feed_phases for select to authenticated
  using (public.has_farm_permission(farm_id, 'inventory.view'));
create policy feed_phases_manage on public.feed_phases for all to authenticated
  using (public.has_farm_permission(farm_id, 'inventory.manage'));

create policy feed_logs_select on public.feed_consumption_logs for select to authenticated
  using (public.has_farm_permission(farm_id, 'inventory.view'));
create policy feed_logs_manage on public.feed_consumption_logs for all to authenticated
  using (public.has_farm_permission(farm_id, 'inventory.manage'));

-- Forecasting RPC
create or replace function public.get_feed_forecast(p_farm_id uuid, p_batch_id uuid)
returns table(
  item_id uuid,
  item_name text,
  avg_daily_consumption numeric,
  projected_days_remaining numeric
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  with daily_usage as (
    select
      l.item_id,
      avg(l.quantity_kg) as adr
    from public.feed_consumption_logs l
    where l.farm_id = p_farm_id
      and l.batch_id = p_batch_id
      and l.consumption_date >= current_date - interval '14 days'
    group by l.item_id
  )
  select
    du.item_id,
    i.name as item_name,
    du.adr,
    case when du.adr > 0 then (b.balance / du.adr) else null end as projected_days_remaining
  from daily_usage du
  join public.inventory_balances b on b.farm_id = p_farm_id and b.item_id = du.item_id
  join public.inventory_items i on i.id = du.item_id;
end;
$$;

grant execute on function public.get_feed_forecast(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
