alter table public.inventory_items
  add column category text,
  add column sku text,
  add column description text,
  add column minimum_stock_level numeric(12, 3) not null default 0
    check (minimum_stock_level >= 0),
  add column preferred_supplier text,
  add column storage_instructions text,
  add column manufacturer text,
  add column is_active boolean not null default true,
  add constraint inventory_items_category_check check (
    category is null or category in (
      'feed',
      'medicine_vaccine',
      'vitamin_supplement',
      'disinfectant_cleaning',
      'equipment_tools',
      'packaging_miscellaneous'
    )
  );

create unique index inventory_items_farm_sku_unique
  on public.inventory_items (farm_id, lower(sku))
  where sku is not null;

alter table public.stock_movements
  add column movement_type text
    check (movement_type is null or movement_type in (
      'receipt', 'issue', 'return', 'damaged', 'expired', 'adjustment'
    )),
  add column lot_number text,
  add column destination text,
  add column request_key uuid;

alter table public.inventory_adjustment_requests
  add column lot_number text check (lot_number is null or length(lot_number) <= 128),
  add column expiry_date date;

create unique index stock_movements_request_key_unique
  on public.stock_movements (farm_id, created_by, request_key)
  where request_key is not null;
create index stock_movements_farm_item_lot_idx
  on public.stock_movements (farm_id, item_id, lot_number)
  where lot_number is not null;

insert into public.farm_role_permissions (role, permission_key)
values
  ('manager', 'inventory.adjust.request'),
  ('inventory_officer', 'inventory.manage')
on conflict do nothing;

drop policy if exists stock_movements_inventory_insert on public.stock_movements;
create policy stock_movements_inventory_insert on public.stock_movements
for insert to authenticated
with check (public.has_farm_permission(farm_id, 'inventory.manage'));

drop policy if exists stock_movements_permission_update on public.stock_movements;
drop policy if exists stock_movements_manager_update on public.stock_movements;
revoke insert, update, delete on public.stock_movements from authenticated;

create function public.reject_stock_movement_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Stock movements are append-only; record a correction instead.'
    using errcode = '55000';
end;
$$;

create trigger stock_movements_append_only
before update or delete on public.stock_movements
for each row execute function public.reject_stock_movement_mutation();

revoke all on function public.reject_stock_movement_mutation() from public, anon, authenticated;

create function public.validate_inventory_movement_lot()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  item_category text;
  item_type text;
  lot_expiry date;
  lot_expiry_max date;
  lot_balance numeric;
  lot_movement_count bigint;
begin
  select item.category, item.item_type
  into item_category, item_type
  from public.inventory_items item
  where item.farm_id = new.farm_id
    and item.id = new.item_id
  for update;

  if not found then
    raise exception 'Inventory item not found for farm.'
      using errcode = '23503';
  end if;
  item_category := coalesce(
    item_category,
    case
      when pg_catalog.lower(item_type) in (
        'medicine', 'medicines', 'vaccine', 'vaccines', 'medicine_vaccine',
        'medicine/vaccine', 'medicines/vaccines', 'vaccine/medicine'
      ) then 'medicine_vaccine'
      else null
    end
  );

  if new.movement_type in ('receipt', 'return')
    and new.received <= 0 then
    raise exception 'Receipts and returns must increase stock.'
      using errcode = '22023';
  end if;

  if new.movement_type in ('issue', 'damaged', 'expired')
    and new.used <= 0 then
    raise exception 'Issues and disposals must decrease stock.'
      using errcode = '22023';
  end if;

  if new.received > 0 and new.used > 0 then
    raise exception 'A stock movement cannot receive and issue stock at the same time.'
      using errcode = '22023';
  end if;

  if item_category = 'medicine_vaccine' and new.received > 0 then
    if nullif(trim(new.lot_number), '') is null or new.expiry_date is null then
      raise exception 'Medicine and vaccine receipts require a lot number and expiry date.'
        using errcode = '22023';
    end if;
    if new.expiry_date <= new.movement_date then
      raise exception 'Expired medicine and vaccines cannot be received.'
        using errcode = '22023';
    end if;
  end if;

  if new.used > 0 and new.lot_number is not null then
    select min(movement.expiry_date),
           max(movement.expiry_date),
           coalesce(sum(movement.received - movement.used), 0),
           count(*)
    into lot_expiry, lot_expiry_max, lot_balance, lot_movement_count
    from public.stock_movements movement
    where movement.farm_id = new.farm_id
      and movement.item_id = new.item_id
      and movement.lot_number = new.lot_number
      and movement.received > 0;

    if lot_movement_count = 0 or lot_expiry is distinct from lot_expiry_max then
      raise exception 'The selected stock lot is not available or has inconsistent expiry data.'
        using errcode = '22023';
    end if;

    if lot_balance < new.used then
      raise exception 'Issue quantity exceeds the selected lot balance.'
        using errcode = 'P0001';
    end if;

    if item_category = 'medicine_vaccine' then
      if lot_expiry is null then
        raise exception 'Medicine and vaccine stock lots require an expiry date.'
          using errcode = '22023';
      end if;
      if new.movement_type = 'expired' then
        if lot_expiry > new.movement_date then
          raise exception 'Only expired medicine or vaccines can be recorded as expired stock.'
            using errcode = '22023';
        end if;
      elsif new.movement_type <> 'damaged' and lot_expiry <= new.movement_date then
        raise exception 'Expired medicine and vaccines cannot be issued.'
          using errcode = '22023';
      end if;
      new.expiry_date := lot_expiry;
    end if;
  elsif new.used > 0 and item_category = 'medicine_vaccine' then
    raise exception 'Medicine and vaccine issues require a stock lot.'
      using errcode = '22023';
  end if;

  return new;
end;
$$;

create trigger stock_movements_lot_guard
before insert on public.stock_movements
for each row execute function public.validate_inventory_movement_lot();

revoke all on function public.validate_inventory_movement_lot() from public, anon, authenticated;

create function public.record_inventory_movement(
  p_farm_id uuid,
  p_item_id uuid,
  p_batch_id uuid,
  p_movement_type text,
  p_movement_date date,
  p_quantity numeric,
  p_supplier text,
  p_invoice_number text,
  p_lot_number text,
  p_expiry_date date,
  p_destination text,
  p_remarks text,
  p_request_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  existing_movement public.stock_movements%rowtype;
  created_movement public.stock_movements%rowtype;
  received_quantity numeric := 0;
  used_quantity numeric := 0;
  clean_supplier text := nullif(trim(p_supplier), '');
  clean_invoice text := nullif(trim(p_invoice_number), '');
  clean_lot_number text := nullif(trim(p_lot_number), '');
  clean_destination text := nullif(trim(p_destination), '');
  clean_remarks text := nullif(trim(p_remarks), '');
begin
  if auth.uid() is null
    or not public.has_farm_permission(p_farm_id, 'inventory.manage') then
    raise exception 'Inventory management permission required.'
      using errcode = '42501';
  end if;

  if p_movement_type is null
    or p_movement_type not in ('receipt', 'issue', 'return', 'damaged', 'expired')
    or p_movement_date is null
    or p_quantity is null
    or p_quantity <= 0
    or p_quantity <> round(p_quantity, 3)
    or p_request_key is null
    or length(coalesce(p_supplier, '')) > 128
    or length(coalesce(p_invoice_number, '')) > 64
    or length(coalesce(p_lot_number, '')) > 128
    or length(coalesce(p_destination, '')) > 128
    or length(coalesce(p_remarks, '')) > 2000 then
    raise exception 'Invalid inventory movement.'
      using errcode = '22023';
  end if;

  if p_movement_type in ('receipt', 'return') then
    received_quantity := p_quantity;
  else
    used_quantity := p_quantity;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    p_farm_id::text || ':' || auth.uid()::text || ':' || p_request_key::text,
    0
  ));

  select *
  into existing_movement
  from public.stock_movements movement
  where movement.farm_id = p_farm_id
    and movement.created_by = auth.uid()
    and movement.request_key = p_request_key
  for update;

  if found then
    if existing_movement.item_id <> p_item_id
      or existing_movement.batch_id is distinct from p_batch_id
      or existing_movement.movement_type is distinct from p_movement_type
      or existing_movement.movement_date <> p_movement_date
      or existing_movement.received <> received_quantity
      or existing_movement.used <> used_quantity
      or existing_movement.supplier is distinct from clean_supplier
      or existing_movement.invoice_number is distinct from clean_invoice
      or existing_movement.lot_number is distinct from clean_lot_number
      or (
        p_movement_type in ('receipt', 'return')
        and existing_movement.expiry_date is distinct from p_expiry_date
      )
      or existing_movement.destination is distinct from clean_destination
      or existing_movement.remarks is distinct from clean_remarks then
      raise exception 'Request key was already used for a different stock movement.'
        using errcode = '22023';
    end if;
  else
    insert into public.stock_movements (
      farm_id,
      item_id,
      batch_id,
      movement_date,
      received,
      used,
      supplier,
      invoice_number,
      expiry_date,
      remarks,
      created_by,
      movement_type,
      lot_number,
      destination,
      request_key
    ) values (
      p_farm_id,
      p_item_id,
      p_batch_id,
      p_movement_date,
      received_quantity,
      used_quantity,
      clean_supplier,
      clean_invoice,
      p_expiry_date,
      clean_remarks,
      auth.uid(),
      p_movement_type,
      clean_lot_number,
      clean_destination,
      p_request_key
    )
    returning * into created_movement;

    existing_movement := created_movement;
  end if;

  return jsonb_build_object(
    'id', existing_movement.id,
    'farm_id', existing_movement.farm_id,
    'item_id', existing_movement.item_id,
    'batch_id', existing_movement.batch_id,
    'movement_date', existing_movement.movement_date,
    'received', existing_movement.received,
    'used', existing_movement.used,
    'supplier', existing_movement.supplier,
    'invoice_number', existing_movement.invoice_number,
    'expiry_date', existing_movement.expiry_date,
    'remarks', existing_movement.remarks,
    'created_by', existing_movement.created_by,
    'created_at', existing_movement.created_at,
    'movement_type', existing_movement.movement_type,
    'lot_number', existing_movement.lot_number,
    'destination', existing_movement.destination
  );
end;
$$;

revoke all on function public.record_inventory_movement(
  uuid, uuid, uuid, text, date, numeric, text, text, text, date, text, text, uuid
) from public, anon;
grant execute on function public.record_inventory_movement(
  uuid, uuid, uuid, text, date, numeric, text, text, text, date, text, text, uuid
) to authenticated;

create function public.create_inventory_adjustment_request_with_lot(
  p_farm_id uuid,
  p_item_id uuid,
  p_batch_id uuid,
  p_request_type text,
  p_request_date date,
  p_quantity numeric,
  p_reason text,
  p_request_key uuid,
  p_lot_number text,
  p_expiry_date date
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  existing_request public.inventory_adjustment_requests%rowtype;
  item_category text;
  item_type text;
  clean_lot_number text := nullif(trim(p_lot_number), '');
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
    or p_request_key is null
    or length(coalesce(p_lot_number, '')) > 128 then
    raise exception 'Invalid inventory adjustment request.' using errcode = '22023';
  end if;

  select item.category, item.item_type
  into item_category, item_type
  from public.inventory_items item
  where item.farm_id = p_farm_id
    and item.id = p_item_id;
  if not found then
    raise exception 'Inventory item not found for farm.' using errcode = '23503';
  end if;
  item_category := coalesce(
    item_category,
    case
      when pg_catalog.lower(item_type) in (
        'medicine', 'medicines', 'vaccine', 'vaccines', 'medicine_vaccine',
        'medicine/vaccine', 'medicines/vaccines', 'vaccine/medicine'
      ) then 'medicine_vaccine'
      else null
    end
  );
  if item_category = 'medicine_vaccine' and (
    clean_lot_number is null
    or (p_request_type = 'receipt' and (
      p_expiry_date is null or p_expiry_date <= p_request_date
    ))
  ) then
    raise exception 'Medicine and vaccine adjustments require a lot number and receipts require a future expiry date.'
      using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    p_farm_id::text || ':' || auth.uid()::text || ':' || p_request_key::text,
    0
  ));
  select *
  into existing_request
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
      or existing_request.reason <> trim(p_reason)
      or existing_request.lot_number is distinct from clean_lot_number
      or existing_request.expiry_date is distinct from p_expiry_date then
      raise exception 'Request key was already used for a different adjustment.'
        using errcode = '22023';
    end if;
    return to_jsonb(existing_request);
  end if;

  insert into public.inventory_adjustment_requests (
    farm_id, item_id, batch_id, request_type, request_date,
    quantity, reason, request_key, requested_by, lot_number, expiry_date
  ) values (
    p_farm_id, p_item_id, p_batch_id, p_request_type, p_request_date,
    p_quantity, trim(p_reason), p_request_key, auth.uid(),
    clean_lot_number, p_expiry_date
  )
  returning * into existing_request;

  return to_jsonb(existing_request);
end;
$$;

revoke all on function public.create_inventory_adjustment_request_with_lot(
  uuid, uuid, uuid, text, date, numeric, text, uuid, text, date
) from public, anon;
grant execute on function public.create_inventory_adjustment_request_with_lot(
  uuid, uuid, uuid, text, date, numeric, text, uuid, text, date
) to authenticated;

create or replace function public.create_inventory_adjustment_request(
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
  item_category text;
  item_type text;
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

  select item.category, item.item_type
  into item_category, item_type
  from public.inventory_items item
  where item.farm_id = p_farm_id
    and item.id = p_item_id;
  if not found then
    raise exception 'Inventory item not found for farm.' using errcode = '23503';
  end if;
  item_category := coalesce(
    item_category,
    case
      when pg_catalog.lower(item_type) in (
        'medicine', 'medicines', 'vaccine', 'vaccines', 'medicine_vaccine',
        'medicine/vaccine', 'medicines/vaccines', 'vaccine/medicine'
      ) then 'medicine_vaccine'
      else null
    end
  );
  if item_category = 'medicine_vaccine' then
    raise exception 'Medicine and vaccine adjustments must include lot and expiry details.'
      using errcode = '22023';
  end if;

  return public.create_inventory_adjustment_request_with_lot(
    p_farm_id, p_item_id, p_batch_id, p_request_type, p_request_date,
    p_quantity, p_reason, p_request_key, null, null
  );
end;
$$;

create or replace view public.inventory_lot_balances
with (security_invoker = true)
as
select movement.farm_id,
       movement.item_id,
       movement.lot_number,
       min(movement.expiry_date) as expiry_date,
       sum(movement.received) as total_received,
       sum(movement.used) as total_used,
       sum(movement.received - movement.used) as balance
from public.stock_movements movement
where movement.lot_number is not null
group by movement.farm_id, movement.item_id, movement.lot_number
having sum(movement.received - movement.used) > 0;

grant select on public.inventory_lot_balances to authenticated;
revoke all on public.inventory_lot_balances from anon;

create or replace view public.inventory_balances
with (security_invoker = true)
as
select item.farm_id,
       item.id as item_id,
       item.name,
       item.item_type,
       item.unit,
       item.reorder_level,
       item.expiry_date,
       coalesce(balance.total_received, 0) as total_received,
       coalesce(balance.total_used, 0) as total_used,
       coalesce(balance.quantity_on_hand, 0) as balance,
       item.category,
       item.sku,
       item.description,
       item.minimum_stock_level,
       item.preferred_supplier,
       item.storage_instructions,
       item.manufacturer,
       item.is_active
from public.inventory_items item
left join (
  select movement.farm_id,
         movement.item_id,
         sum(movement.received) as total_received,
         sum(movement.used) as total_used,
         sum(movement.received - movement.used) as quantity_on_hand
  from public.stock_movements movement
  group by movement.farm_id, movement.item_id
) balance on balance.farm_id = item.farm_id and balance.item_id = item.id;

grant select on public.inventory_balances to authenticated;
revoke all on public.inventory_balances from anon;

create or replace function public.decide_inventory_adjustment_request(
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
      farm_id, item_id, batch_id, movement_date, received, used,
      remarks, created_by, movement_type, lot_number, expiry_date
    ) values (
      target_request.farm_id,
      target_request.item_id,
      target_request.batch_id,
      target_request.request_date,
      case when target_request.request_type = 'receipt' then target_request.quantity else 0 end,
      case when target_request.request_type = 'usage' then target_request.quantity else 0 end,
      format('Approved adjustment request %s: %s', target_request.id, target_request.reason),
      auth.uid(),
      'adjustment',
      target_request.lot_number,
      target_request.expiry_date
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

revoke all on function public.decide_inventory_adjustment_request(uuid, text, text)
  from public, anon;
grant execute on function public.decide_inventory_adjustment_request(uuid, text, text)
  to authenticated;

do $$
declare
  function_definition text;
  old_table_list constant text := '''inventory_items'', ''stock_movements''';
  new_table_list constant text := '''inventory_items'', ''stock_movements'', ''inventory_adjustment_requests''';
  occurrence_count integer;
begin
  function_definition := pg_catalog.pg_get_functiondef(
    'public.get_farm_audit_page(uuid,text,timestamptz,timestamptz,integer,integer,boolean,text)'::regprocedure
  );
  occurrence_count := (
    length(function_definition) - length(replace(function_definition, old_table_list, ''))
  ) / length(old_table_list);
  if occurrence_count <> 6 then
    raise exception 'Expected six inventory table filters in get_farm_audit_page; found %.',
      occurrence_count;
  end if;

  execute replace(function_definition, old_table_list, new_table_list);
end;
$$;

notify pgrst, 'reload schema';
