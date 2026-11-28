create table public.inventory_adjustment_requests (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references public.farms(id) on delete restrict,
  item_id uuid not null,
  batch_id uuid,
  request_type text not null check (request_type in ('receipt', 'usage')),
  request_date date not null,
  quantity numeric(12, 3) not null check (quantity > 0),
  reason text not null check (length(trim(reason)) between 1 and 2000),
  request_key uuid not null,
  requested_by uuid not null references auth.users(id) on delete restrict,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  decided_by uuid references auth.users(id) on delete restrict,
  decided_at timestamptz,
  decision_note text check (decision_note is null or length(decision_note) <= 2000),
  stock_movement_id uuid references public.stock_movements(id) on delete restrict,
  created_at timestamptz not null default now(),
  foreign key (farm_id, item_id) references public.inventory_items(farm_id, id) on delete restrict,
  foreign key (farm_id, batch_id) references public.batches(farm_id, id) on delete restrict,
  unique (farm_id, requested_by, request_key),
  check (
    (status = 'pending' and decided_by is null and decided_at is null and stock_movement_id is null)
    or (status = 'approved' and decided_by is not null and decided_at is not null and stock_movement_id is not null)
    or (status = 'rejected' and decided_by is not null and decided_at is not null and stock_movement_id is null)
  )
);

create index inventory_adjustment_requests_farm_status_idx
  on public.inventory_adjustment_requests (farm_id, status, created_at desc);
create index inventory_adjustment_requests_requester_idx
  on public.inventory_adjustment_requests (farm_id, requested_by, created_at desc);

alter table public.inventory_adjustment_requests enable row level security;
revoke all on public.inventory_adjustment_requests from public, anon, authenticated;
grant select on public.inventory_adjustment_requests to authenticated;

create policy inventory_adjustment_requests_visible on public.inventory_adjustment_requests
for select to authenticated
using (
  requested_by = (select auth.uid())
  or public.has_farm_permission(farm_id, 'inventory.adjust')
);

create trigger inventory_adjustment_requests_audit
after insert or update on public.inventory_adjustment_requests
for each row execute function public.write_audit_event();

create function public.create_inventory_adjustment_request(
  p_farm_id uuid,
  p_item_id uuid,
  p_batch_id uuid,
  p_request_type text,
  p_request_date date,
  p_quantity numeric,
  p_reason text,
  p_request_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  existing_request public.inventory_adjustment_requests%rowtype;
begin
  if auth.uid() is null
    or not public.has_farm_permission(p_farm_id, 'inventory.adjust.request') then
    raise exception 'Inventory adjustment request permission required.' using errcode = '42501';
  end if;
  if p_request_type is null
    or p_request_type not in ('receipt', 'usage')
    or p_request_date is null
    or p_quantity is null
    or p_quantity <= 0
    or p_quantity <> round(p_quantity, 3)
    or p_reason is null
    or length(trim(p_reason)) not between 1 and 2000
    or p_request_key is null then
    raise exception 'Invalid inventory adjustment request.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(
    p_farm_id::text || ':' || auth.uid()::text || ':' || p_request_key::text,
    0
  ));
  select * into existing_request
  from public.inventory_adjustment_requests request
  where request.farm_id = p_farm_id
    and request.requested_by = auth.uid()
    and request.request_key = p_request_key
  for update;
  if found then
    if existing_request.item_id <> p_item_id
      or existing_request.batch_id is distinct from p_batch_id
      or existing_request.request_type <> p_request_type
      or existing_request.request_date <> p_request_date
      or existing_request.quantity <> p_quantity
      or existing_request.reason <> trim(p_reason) then
      raise exception 'Request key was already used for a different adjustment.'
        using errcode = '22023';
    end if;
    return to_jsonb(existing_request);
  end if;

  insert into public.inventory_adjustment_requests (
    farm_id, item_id, batch_id, request_type, request_date,
    quantity, reason, request_key, requested_by
  ) values (
    p_farm_id, p_item_id, p_batch_id, p_request_type, p_request_date,
    p_quantity, trim(p_reason), p_request_key, auth.uid()
  )
  returning * into existing_request;

  return to_jsonb(existing_request);
end;
$$;

create function public.decide_inventory_adjustment_request(
  p_request_id uuid,
  p_decision text,
  p_decision_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_request public.inventory_adjustment_requests%rowtype;
  movement_id uuid;
begin
  select * into target_request
  from public.inventory_adjustment_requests request
  where request.id = p_request_id
  for update;
  if not found then
    raise exception 'Inventory adjustment request not found.' using errcode = 'P0002';
  end if;
  if auth.uid() is null
    or not public.has_farm_permission(target_request.farm_id, 'inventory.adjust') then
    raise exception 'Inventory adjustment approval permission required.' using errcode = '42501';
  end if;
  if target_request.requested_by = auth.uid() then
    raise exception 'Requesters cannot decide their own adjustment requests.' using errcode = '42501';
  end if;
  if p_decision is null
    or p_decision not in ('approved', 'rejected')
    or (p_decision_note is not null and length(p_decision_note) > 2000) then
    raise exception 'Invalid inventory adjustment decision.' using errcode = '22023';
  end if;
  if target_request.status <> 'pending' then
    raise exception 'Inventory adjustment request has already been decided.' using errcode = '55000';
  end if;

  if p_decision = 'approved' then
    insert into public.stock_movements (
      farm_id, item_id, batch_id, movement_date, received, used, remarks, created_by
    ) values (
      target_request.farm_id,
      target_request.item_id,
      target_request.batch_id,
      target_request.request_date,
      case when target_request.request_type = 'receipt' then target_request.quantity else 0 end,
      case when target_request.request_type = 'usage' then target_request.quantity else 0 end,
      format('Approved adjustment request %s: %s', target_request.id, target_request.reason),
      auth.uid()
    )
    returning id into movement_id;
  end if;

  update public.inventory_adjustment_requests
  set status = p_decision,
      decided_by = auth.uid(),
      decided_at = statement_timestamp(),
      decision_note = nullif(trim(p_decision_note), ''),
      stock_movement_id = movement_id
  where id = target_request.id
  returning * into target_request;

  return to_jsonb(target_request);
end;
$$;

revoke all on function public.create_inventory_adjustment_request(
  uuid, uuid, uuid, text, date, numeric, text, uuid
) from public, anon;
revoke all on function public.decide_inventory_adjustment_request(uuid, text, text)
  from public, anon;
grant execute on function public.create_inventory_adjustment_request(
  uuid, uuid, uuid, text, date, numeric, text, uuid
) to authenticated;
grant execute on function public.decide_inventory_adjustment_request(uuid, text, text)
  to authenticated;

notify pgrst, 'reload schema';
