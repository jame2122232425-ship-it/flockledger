-- Feature 03: Add automated reorder alerts table
create table public.inventory_alerts (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references public.farms(id) on delete cascade,
  item_id uuid not null references public.inventory_items(id) on delete cascade,
  alert_type text not null check (alert_type in ('low_stock', 'expiring', 'forecast_shortage')),
  message text not null,
  is_acknowledged boolean not null default false,
  created_at timestamptz not null default now()
);

create index inventory_alerts_farm_idx on public.inventory_alerts(farm_id);
create index inventory_alerts_unacknowledged_idx on public.inventory_alerts(farm_id) where not is_acknowledged;

alter table public.inventory_alerts enable row level security;

create policy inventory_alerts_select on public.inventory_alerts for select to authenticated
  using (public.has_farm_permission(farm_id, 'inventory.view'));

create policy inventory_alerts_update on public.inventory_alerts for update to authenticated
  using (public.has_farm_permission(farm_id, 'inventory.manage'))
  with check (public.has_farm_permission(farm_id, 'inventory.manage'));

-- Function to check and generate forecast alerts
create or replace function public.check_feed_forecast_alerts(p_farm_id uuid, p_batch_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  for r in
    select * from public.get_feed_forecast(p_farm_id, p_batch_id)
    where projected_days_remaining is not null and projected_days_remaining < 3
  loop
    if not exists (
      select 1 from public.inventory_alerts
      where farm_id = p_farm_id and item_id = r.item_id
      and alert_type = 'forecast_shortage'
      and not is_acknowledged
      and created_at > now() - interval '24 hours'
    ) then
      insert into public.inventory_alerts(farm_id, item_id, alert_type, message)
      values (
        p_farm_id,
        r.item_id,
        'forecast_shortage',
        format('Critical shortage alert: %s is projected to run out in %s days.', r.item_name, floor(r.projected_days_remaining))
      );
    end if;
  end loop;
end;
$$;

notify pgrst, 'reload schema';
