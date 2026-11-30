alter table public.batches
  add column house_identifier text,
  add constraint batches_house_identifier_format
    check (house_identifier is null or house_identifier ~ '^[A-Z0-9]{1,8}$');

create table public.farm_batch_id_settings (
  farm_id uuid primary key references public.farms(id) on delete cascade,
  prefix text not null check (prefix ~ '^[A-Z]{2,8}$'),
  include_house_identifier boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.farm_batch_id_counters (
  farm_id uuid not null references public.farms(id) on delete cascade,
  batch_type public.batch_type not null,
  placement_month char(4) not null check (placement_month ~ '^[0-9]{4}$'),
  house_identifier_key text not null default ''
    check (house_identifier_key = '' or house_identifier_key ~ '^[A-Z0-9]{1,8}$'),
  last_sequence bigint not null check (last_sequence > 0),
  primary key (farm_id, batch_type, placement_month, house_identifier_key)
);

alter table public.farm_batch_id_settings enable row level security;
alter table public.farm_batch_id_counters enable row level security;
revoke all on public.farm_batch_id_settings, public.farm_batch_id_counters from public, anon, authenticated;

create function public.configure_rosy_batch_ids_for_farm()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if lower(trim(new.name)) = 'rosy poultry farm' then
    insert into public.farm_batch_id_settings (farm_id, prefix, include_house_identifier)
    values (new.id, 'RPF', false)
    on conflict (farm_id) do nothing;
  end if;
  return new;
end;
$$;

create trigger farms_rosy_batch_id_defaults
after insert or update on public.farms
for each row execute function public.configure_rosy_batch_ids_for_farm();

insert into public.farm_batch_id_settings (farm_id, prefix, include_house_identifier)
select id, 'RPF', false
from public.farms
where lower(trim(name)) = 'rosy poultry farm'
on conflict (farm_id) do nothing;

create function public.set_farm_batch_id_settings_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger farm_batch_id_settings_updated_at
before update on public.farm_batch_id_settings
for each row execute function public.set_farm_batch_id_settings_updated_at();

create function public.get_farm_batch_id_settings(p_farm_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  setting public.farm_batch_id_settings%rowtype;
begin
  if auth.uid() is null or not public.is_farm_member(p_farm_id) then
    raise exception 'Farm membership required.' using errcode = '42501';
  end if;

  select * into setting
  from public.farm_batch_id_settings
  where farm_id = p_farm_id;

  if not found then
    return jsonb_build_object(
      'configured', false,
      'prefix', null,
      'includeHouseIdentifier', false
    );
  end if;

  return jsonb_build_object(
    'configured', true,
    'prefix', setting.prefix,
    'includeHouseIdentifier', setting.include_house_identifier
  );
end;
$$;

create function public.update_farm_batch_id_settings(
  p_farm_id uuid,
  p_prefix text,
  p_include_house_identifier boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  setting public.farm_batch_id_settings%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.farm_memberships
    where farm_id = p_farm_id and user_id = auth.uid() and role = 'owner'
  ) then
    raise exception 'Only a farm owner can update batch ID settings.' using errcode = '42501';
  end if;
  if p_prefix is null or p_prefix !~ '^[A-Z]{2,8}$' then
    raise exception 'Batch ID prefix must contain 2 to 8 capital letters.' using errcode = '22023';
  end if;

  insert into public.farm_batch_id_settings (farm_id, prefix, include_house_identifier)
  values (p_farm_id, p_prefix, p_include_house_identifier)
  on conflict (farm_id) do update
    set prefix = excluded.prefix,
        include_house_identifier = excluded.include_house_identifier
  returning * into setting;

  return jsonb_build_object(
    'configured', true,
    'prefix', setting.prefix,
    'includeHouseIdentifier', setting.include_house_identifier
  );
end;
$$;

create function public.farm_batch_id_code(
  p_farm_id uuid,
  p_batch_type public.batch_type,
  p_date_placed date,
  p_house_identifier text,
  p_allocate boolean
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  setting public.farm_batch_id_settings%rowtype;
  type_code text;
  v_placement_month text;
  house_key text;
  base_code text;
  existing_max bigint;
  sequence_number bigint;
begin
  select * into setting
  from public.farm_batch_id_settings
  where farm_id = p_farm_id;
  if not found then
    return null;
  end if;

  if p_date_placed is null then
    raise exception 'A valid placement date is required.' using errcode = '22023';
  end if;
  if setting.include_house_identifier then
    if p_house_identifier is null or p_house_identifier !~ '^[A-Z0-9]{1,8}$' then
      raise exception 'A house identifier of 1 to 8 capital letters or numbers is required.' using errcode = '22023';
    end if;
    house_key := p_house_identifier;
  else
    if p_house_identifier is not null then
      raise exception 'This farm does not include house identifiers in batch IDs.' using errcode = '22023';
    end if;
    house_key := '';
  end if;

  type_code := case p_batch_type
    when 'Broiler' then 'BR'
    when 'Kienyeji' then 'KJ'
  end;
  v_placement_month := to_char(p_date_placed, 'YYMM');
  base_code := setting.prefix || '-' || type_code || '-'
    || case when setting.include_house_identifier then house_key || '-' else '' end
    || v_placement_month || '-';

  select coalesce(max(substr(batch_code, char_length(base_code) + 1)::bigint), 0)
  into existing_max
  from public.batches
  where farm_id = p_farm_id
    and left(batch_code, char_length(base_code)) = base_code
    and substr(batch_code, char_length(base_code) + 1) ~ '^[0-9]{1,18}$';

  if p_allocate then
    insert into public.farm_batch_id_counters as counter (
      farm_id, batch_type, placement_month, house_identifier_key, last_sequence
    ) values (
      p_farm_id, p_batch_type, v_placement_month, house_key, existing_max + 1
    )
    on conflict (farm_id, batch_type, placement_month, house_identifier_key)
    do update set last_sequence = greatest(counter.last_sequence, excluded.last_sequence - 1) + 1
    returning last_sequence into sequence_number;
  else
    select counters.last_sequence into sequence_number
    from public.farm_batch_id_counters as counters
    where counters.farm_id = p_farm_id
      and counters.batch_type = p_batch_type
      and counters.placement_month = v_placement_month
      and counters.house_identifier_key = house_key;
    sequence_number := greatest(coalesce(sequence_number, 0), existing_max) + 1;
  end if;

  return base_code || lpad(
    sequence_number::text,
    greatest(2, char_length(sequence_number::text)),
    '0'
  );
end;
$$;

create function public.preview_farm_batch_id(
  p_farm_id uuid,
  p_batch_type public.batch_type,
  p_date_placed date,
  p_house_identifier text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  code text;
  setting public.farm_batch_id_settings%rowtype;
begin
  if auth.uid() is null or not public.is_farm_member(p_farm_id)
    or not public.has_farm_permission(p_farm_id, 'batches.create') then
    raise exception 'Batch creation permission required.' using errcode = '42501';
  end if;

  select * into setting
  from public.farm_batch_id_settings
  where farm_id = p_farm_id;
  if not found then
    return jsonb_build_object(
      'configured', false,
      'prefix', null,
      'includeHouseIdentifier', false,
      'batchCode', null
    );
  end if;

  code := public.farm_batch_id_code(
    p_farm_id, p_batch_type, p_date_placed, p_house_identifier, false
  );
  return jsonb_build_object(
    'configured', true,
    'prefix', setting.prefix,
    'includeHouseIdentifier', setting.include_house_identifier,
    'batchCode', code
  );
end;
$$;

create or replace function public.create_batch_with_quota(
  p_farm_id uuid,
  p_batch_code text,
  p_batch_type public.batch_type,
  p_rearing_system text,
  p_house text,
  p_date_placed date,
  p_source text,
  p_strain text,
  p_chicks_ordered integer,
  p_chicks_received integer,
  p_remarks text,
  p_house_identifier text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  quota_feature jsonb;
  active_batch_count bigint;
  batch_row public.batches%rowtype;
  generated_batch_code text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  perform 1 from public.farms where id = p_farm_id for update;
  if not found then
    raise exception 'Farm not found.' using errcode = 'P0002';
  end if;
  if not public.has_farm_permission(p_farm_id, 'batches.create') then
    raise exception 'You cannot create batches for this farm.' using errcode = '42501';
  end if;

  quota_feature := public.get_farm_quota_feature(p_farm_id, 'max_active_batches');
  if quota_feature ->> 'configured' <> 'true' or quota_feature ->> 'enabled' <> 'true' then
    raise exception 'Batch creation is unavailable under the current farm settings.' using errcode = '55000';
  end if;
  select count(*) into active_batch_count
  from public.batches
  where farm_id = p_farm_id and status = 'running';
  if quota_feature -> 'limit' <> 'null'::jsonb
    and active_batch_count >= (quota_feature ->> 'limit')::bigint then
    raise exception 'ACTIVE_BATCH_QUOTA_EXCEEDED'
      using errcode = 'P0001',
            detail = jsonb_build_object(
              'usage', active_batch_count,
              'limit', (quota_feature ->> 'limit')::bigint
            )::text;
  end if;

  generated_batch_code := public.farm_batch_id_code(
    p_farm_id, p_batch_type, p_date_placed, p_house_identifier, true
  );
  if generated_batch_code is null then
    if p_house_identifier is not null then
      raise exception 'House identifiers require a configured batch ID convention.' using errcode = '22023';
    end if;
    if p_batch_code is null or p_batch_code !~ '^BAT-[A-Z0-9]{8}$' then
      raise exception 'A valid legacy batch ID is required for this farm.' using errcode = '22023';
    end if;
    generated_batch_code := p_batch_code;
  end if;

  insert into public.batches (
    farm_id, batch_code, batch_type, rearing_system, house, house_identifier,
    date_placed, source, strain, chicks_ordered, chicks_received, remarks, created_by
  ) values (
    p_farm_id, generated_batch_code, p_batch_type, p_rearing_system, p_house,
    p_house_identifier, p_date_placed, p_source, p_strain, p_chicks_ordered,
    p_chicks_received, p_remarks, auth.uid()
  )
  returning * into batch_row;

  return to_jsonb(batch_row) - 'created_by' - 'updated_at';
end;
$$;

create or replace function public.create_batch_with_quota(
  p_farm_id uuid,
  p_batch_code text,
  p_batch_type public.batch_type,
  p_rearing_system text,
  p_house text,
  p_date_placed date,
  p_source text,
  p_strain text,
  p_chicks_ordered integer,
  p_chicks_received integer,
  p_remarks text
)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select public.create_batch_with_quota(
    p_farm_id, p_batch_code, p_batch_type, p_rearing_system, p_house,
    p_date_placed, p_source, p_strain, p_chicks_ordered,
    p_chicks_received, p_remarks, null::text
  );
$$;

create or replace function public.prevent_batch_identity_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.batch_code is distinct from old.batch_code
    or new.house_identifier is distinct from old.house_identifier then
    raise exception 'Batch IDs and house identifiers cannot be changed after registration.';
  end if;
  return new;
end;
$$;

create trigger batches_identity_immutable
before update on public.batches
for each row execute function public.prevent_batch_identity_mutation();

revoke all on function public.get_farm_batch_id_settings(uuid) from public, anon;
revoke all on function public.update_farm_batch_id_settings(uuid, text, boolean) from public, anon;
revoke all on function public.farm_batch_id_code(uuid, public.batch_type, date, text, boolean) from public, anon, authenticated;
revoke all on function public.preview_farm_batch_id(uuid, public.batch_type, date, text) from public, anon;
revoke all on function public.create_batch_with_quota(uuid, text, public.batch_type, text, text, date, text, text, integer, integer, text, text) from public, anon;
revoke all on function public.create_batch_with_quota(uuid, text, public.batch_type, text, text, date, text, text, integer, integer, text) from public, anon;

grant execute on function public.get_farm_batch_id_settings(uuid) to authenticated;
grant execute on function public.update_farm_batch_id_settings(uuid, text, boolean) to authenticated;
grant execute on function public.preview_farm_batch_id(uuid, public.batch_type, date, text) to authenticated;
grant execute on function public.create_batch_with_quota(uuid, text, public.batch_type, text, text, date, text, text, integer, integer, text, text) to authenticated;
grant execute on function public.create_batch_with_quota(uuid, text, public.batch_type, text, text, date, text, text, integer, integer, text) to authenticated;
