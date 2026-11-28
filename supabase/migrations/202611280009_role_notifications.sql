create table public.farm_notifications (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references public.farms(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  event_key text not null,
  notification_type text not null check (notification_type in ('batch', 'daily', 'health', 'finance', 'inventory', 'assignment')),
  title text not null,
  message text not null,
  href text not null default '/app',
  created_at timestamptz not null default now(),
  read_at timestamptz,
  unique (farm_id, recipient_id, event_key),
  check (length(title) between 1 and 120),
  check (length(message) between 1 and 300)
);

create index farm_notifications_recipient_created_idx
  on public.farm_notifications (recipient_id, farm_id, created_at desc);
create index farm_notifications_unread_idx
  on public.farm_notifications (recipient_id, farm_id, created_at desc)
  where read_at is null;

alter table public.farm_notifications enable row level security;
revoke all on public.farm_notifications from public, anon;
grant select on public.farm_notifications to authenticated;
grant update (read_at) on public.farm_notifications to authenticated;

create policy farm_notifications_recipient_read
  on public.farm_notifications for select to authenticated
  using (recipient_id = (select auth.uid()) and public.is_farm_member(farm_id));

create policy farm_notifications_recipient_mark_read
  on public.farm_notifications for update to authenticated
  using (recipient_id = (select auth.uid()) and public.is_farm_member(farm_id))
  with check (recipient_id = (select auth.uid()) and public.is_farm_member(farm_id));

create function public.notify_farm_roles(
  p_farm_id uuid,
  p_roles public.farm_role[],
  p_actor_id uuid,
  p_event_key text,
  p_type text,
  p_title text,
  p_message text,
  p_href text
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.farm_notifications (
    farm_id, recipient_id, actor_id, event_key, notification_type,
    title, message, href
  )
  select p_farm_id, membership.user_id, p_actor_id, p_event_key, p_type,
         p_title, p_message, p_href
  from public.farm_memberships membership
  where membership.farm_id = p_farm_id
    and membership.role = any(p_roles)
    and membership.user_id is distinct from p_actor_id
  on conflict (farm_id, recipient_id, event_key) do nothing;
$$;

revoke all on function public.notify_farm_roles(uuid, public.farm_role[], uuid, text, text, text, text, text) from public, anon, authenticated;

create function public.notify_batch_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.notify_farm_roles(
    new.farm_id, array['owner', 'manager']::public.farm_role[], new.created_by,
    'batch:' || new.id::text, 'batch', 'New batch started',
    'Batch ' || new.batch_code || ' is ready for tracking.', '/app?tab=batches'
  );
  return new;
end;
$$;

create trigger batches_notify_created
after insert on public.batches
for each row execute function public.notify_batch_created();

create function public.notify_batch_closed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status is distinct from new.status and new.status = 'closed' then
    perform public.notify_farm_roles(
      new.farm_id, array['owner', 'manager', 'accountant']::public.farm_role[], auth.uid(),
      'batch-closed:' || new.id::text, 'batch', 'Batch closed',
      'Batch ' || new.batch_code || ' has been closed.', '/app?tab=batches'
    );
  end if;
  return new;
end;
$$;

create trigger batches_notify_closed
after update of status on public.batches
for each row execute function public.notify_batch_closed();

create function public.notify_daily_record_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  batch_code text;
  notification_title text;
  notification_message text;
begin
  select batch.batch_code into batch_code
  from public.batches batch
  where batch.farm_id = new.farm_id and batch.id = new.batch_id;

  notification_title := case when new.dead + new.culled > 0 then 'Daily losses recorded' else 'Daily record added' end;
  notification_message := 'A daily update was recorded for ' || coalesce(batch_code, 'a batch') || '.';

  perform public.notify_farm_roles(
    new.farm_id, array['owner', 'manager']::public.farm_role[], new.created_by,
    'daily:' || new.id::text, 'daily', notification_title, notification_message,
    '/app?tab=daily'
  );
  return new;
end;
$$;

create trigger daily_records_notify_created
after insert on public.daily_records
for each row execute function public.notify_daily_record_created();

create function public.notify_health_record_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  batch_code text;
begin
  select batch.batch_code into batch_code
  from public.batches batch
  where batch.farm_id = new.farm_id and batch.id = new.batch_id;

  perform public.notify_farm_roles(
    new.farm_id,
    array['owner', 'manager', 'veterinarian']::public.farm_role[],
    new.created_by, 'health:' || new.id::text, 'health',
    'Health record added',
    'A ' || lower(new.record_type::text) || ' record was added for ' || coalesce(batch_code, 'a batch') || '.',
    '/app?tab=health'
  );
  return new;
end;
$$;

create trigger health_records_notify_created
after insert on public.health_records
for each row execute function public.notify_health_record_created();

create function public.notify_sale_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.notify_farm_roles(
    new.farm_id, array['owner', 'accountant']::public.farm_role[], new.created_by,
    'sale:' || new.id::text, 'finance', 'Sale recorded',
    'A sale was recorded and is ready for finance review.', '/app?tab=revenue'
  );
  return new;
end;
$$;

create trigger sales_notify_created
after insert on public.sales
for each row execute function public.notify_sale_created();

create function public.notify_sale_payment_updated()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.paid_kes is distinct from old.paid_kes then
    perform public.notify_farm_roles(
      new.farm_id, array['owner', 'accountant']::public.farm_role[], auth.uid(),
      'sale-payment:' || new.id::text || ':' || new.paid_kes::text,
      'finance', 'Sale payment updated',
      'A payment was recorded against a sale.', '/app?tab=revenue'
    );
  end if;
  return new;
end;
$$;

create trigger sales_notify_payment
after update of paid_kes on public.sales
for each row execute function public.notify_sale_payment_updated();

create function public.notify_cash_entry_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.notify_farm_roles(
    new.farm_id, array['owner', 'accountant']::public.farm_role[], new.created_by,
    'cash:' || new.id::text, 'finance', 'Cashbook updated',
    'A cashbook entry was added for the farm.', '/app?tab=revenue'
  );
  return new;
end;
$$;

create trigger cash_entries_notify_created
after insert on public.cash_entries
for each row execute function public.notify_cash_entry_created();

create function public.notify_low_stock_transition()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  item_name text;
  reorder_level numeric;
  new_balance numeric;
  previous_balance numeric;
begin
  select item.name, item.minimum_stock_level into item_name, reorder_level
  from public.inventory_items item
  where item.farm_id = new.farm_id and item.id = new.item_id;

  select coalesce(sum(movement.received - movement.used), 0)
  into new_balance
  from public.stock_movements movement
  where movement.farm_id = new.farm_id and movement.item_id = new.item_id;

  previous_balance := new_balance - new.received + new.used;
  if new_balance <= reorder_level and previous_balance > reorder_level then
    perform public.notify_farm_roles(
      new.farm_id,
      array['owner', 'manager', 'inventory_officer']::public.farm_role[],
      new.created_by, 'low-stock:' || new.id::text, 'inventory', 'Stock reached reorder level',
      coalesce(item_name, 'An inventory item') || ' is at or below its reorder level.',
      '/app?tab=inventory'
    );
  end if;
  return new;
end;
$$;

create trigger stock_movements_notify_low_stock
after insert on public.stock_movements
for each row execute function public.notify_low_stock_transition();

create function public.notify_batch_assignment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  batch_code text;
begin
  select batch.batch_code into batch_code
  from public.batches batch
  where batch.farm_id = new.farm_id and batch.id = new.batch_id;

  insert into public.farm_notifications (
    farm_id, recipient_id, actor_id, event_key, notification_type,
    title, message, href
  )
  select new.farm_id, new.user_id, new.assigned_by,
         'assignment:' || new.id::text, 'assignment', 'Batch assigned to you',
         'You now have access to batch ' || coalesce(batch_code, 'records') || '.',
         '/app?tab=batches'
  where new.revoked_at is null
  on conflict (farm_id, recipient_id, event_key) do nothing;
  return new;
end;
$$;

create trigger farm_batch_assignments_notify
after insert on public.farm_batch_assignments
for each row execute function public.notify_batch_assignment();

create function public.notify_batch_assignment_revoked()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  batch_code text;
begin
  if old.revoked_at is null and new.revoked_at is not null then
    select batch.batch_code into batch_code
    from public.batches batch
    where batch.farm_id = new.farm_id and batch.id = new.batch_id;

    insert into public.farm_notifications (
      farm_id, recipient_id, actor_id, event_key, notification_type,
      title, message, href
    )
    values (
      new.farm_id, new.user_id, new.revoked_by,
      'assignment-revoked:' || new.id::text, 'assignment', 'Batch access changed',
      'Your access to batch ' || coalesce(batch_code, 'records') || ' was removed.',
      '/app?tab=batches'
    )
    on conflict (farm_id, recipient_id, event_key) do nothing;
  end if;
  return new;
end;
$$;

create trigger farm_batch_assignments_notify_revoked
after update of revoked_at on public.farm_batch_assignments
for each row execute function public.notify_batch_assignment_revoked();

revoke all on function public.notify_batch_created() from public, anon, authenticated;
revoke all on function public.notify_batch_closed() from public, anon, authenticated;
revoke all on function public.notify_daily_record_created() from public, anon, authenticated;
revoke all on function public.notify_health_record_created() from public, anon, authenticated;
revoke all on function public.notify_sale_created() from public, anon, authenticated;
revoke all on function public.notify_sale_payment_updated() from public, anon, authenticated;
revoke all on function public.notify_cash_entry_created() from public, anon, authenticated;
revoke all on function public.notify_low_stock_transition() from public, anon, authenticated;
revoke all on function public.notify_batch_assignment() from public, anon, authenticated;
revoke all on function public.notify_batch_assignment_revoked() from public, anon, authenticated;

notify pgrst, 'reload schema';
