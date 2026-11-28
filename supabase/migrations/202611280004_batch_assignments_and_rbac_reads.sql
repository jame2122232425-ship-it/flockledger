create table public.farm_batch_assignments (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references public.farms(id) on delete restrict,
  batch_id uuid not null,
  user_id uuid not null references auth.users(id) on delete restrict,
  assigned_by uuid not null references auth.users(id) on delete restrict,
  assigned_at timestamptz not null default now(),
  revoked_by uuid references auth.users(id) on delete restrict,
  revoked_at timestamptz,
  foreign key (farm_id, batch_id) references public.batches(farm_id, id) on delete restrict,
  check ((revoked_at is null) = (revoked_by is null))
);

create unique index farm_batch_assignments_active_unique
  on public.farm_batch_assignments (farm_id, batch_id, user_id)
  where revoked_at is null;
create index farm_batch_assignments_user_idx
  on public.farm_batch_assignments (farm_id, user_id, batch_id)
  where revoked_at is null;

alter table public.farm_batch_assignments enable row level security;
revoke all on public.farm_batch_assignments from public, anon, authenticated;

create trigger farm_batch_assignments_audit
after insert or update on public.farm_batch_assignments
for each row execute function public.write_audit_event();

create function public.has_farm_batch_access(
  p_farm_id uuid,
  p_batch_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_farm_permission(p_farm_id, 'batches.view')
    or (
      public.has_farm_permission(p_farm_id, 'batches.view.assigned')
      and exists (
        select 1
        from public.farm_batch_assignments assignment
        where assignment.farm_id = p_farm_id
          and assignment.batch_id = p_batch_id
          and assignment.user_id = (select auth.uid())
          and assignment.revoked_at is null
      )
    );
$$;

create function public.get_farm_batch_assignments(p_farm_id uuid)
returns table (
  user_id uuid,
  batch_id uuid,
  assigned_by uuid,
  assigned_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null
    or not public.has_farm_role(p_farm_id, array['owner']::public.farm_role[])
    or not public.has_farm_permission(p_farm_id, 'batches.view') then
    raise exception 'Only active farm owners can manage batch assignments.' using errcode = '42501';
  end if;

  return query
  select assignment.user_id, assignment.batch_id, assignment.assigned_by, assignment.assigned_at
  from public.farm_batch_assignments assignment
  where assignment.farm_id = p_farm_id
    and assignment.revoked_at is null
  order by assignment.user_id, assignment.batch_id;
end;
$$;

create function public.replace_farm_batch_assignments(
  p_farm_id uuid,
  p_user_id uuid,
  p_batch_ids uuid[]
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null
    or not public.has_farm_role(p_farm_id, array['owner']::public.farm_role[])
    or not public.has_farm_permission(p_farm_id, 'batches.view') then
    raise exception 'Only active farm owners can manage batch assignments.' using errcode = '42501';
  end if;
  if p_batch_ids is null
    or cardinality(p_batch_ids) <> cardinality(array(select distinct value from unnest(p_batch_ids) value))
    or not exists (
      select 1 from public.farm_memberships
      where farm_id = p_farm_id and user_id = p_user_id and role = 'attendant'
    )
    or exists (
      select 1
      from unnest(p_batch_ids) requested(batch_id)
      where not exists (
        select 1 from public.batches batch
        where batch.farm_id = p_farm_id
          and batch.id = requested.batch_id
          and batch.status = 'running'
      )
    ) then
    raise exception 'Assignments require an attendant and running batches from this farm.'
      using errcode = '22023';
  end if;

  perform 1 from public.farms where id = p_farm_id for update;
  update public.farm_batch_assignments assignment
  set revoked_by = auth.uid(), revoked_at = statement_timestamp()
  where assignment.farm_id = p_farm_id
    and assignment.user_id = p_user_id
    and assignment.revoked_at is null
    and not (assignment.batch_id = any(p_batch_ids));

  insert into public.farm_batch_assignments (
    farm_id, batch_id, user_id, assigned_by
  )
  select p_farm_id, requested.batch_id, p_user_id, auth.uid()
  from unnest(p_batch_ids) requested(batch_id)
  where not exists (
    select 1 from public.farm_batch_assignments active
    where active.farm_id = p_farm_id
      and active.batch_id = requested.batch_id
      and active.user_id = p_user_id
      and active.revoked_at is null
  );

  return jsonb_build_object('updated', true, 'assigned', cardinality(p_batch_ids));
end;
$$;

create function public.revoke_farm_batch_assignments_on_role_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.role = 'attendant' then
    return new;
  end if;

  update public.farm_batch_assignments
  set revoked_by = coalesce(auth.uid(), old.user_id), revoked_at = statement_timestamp()
  where farm_id = old.farm_id
    and user_id = old.user_id
    and revoked_at is null;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger farm_memberships_revoke_batch_assignments
after update of role or delete on public.farm_memberships
for each row execute function public.revoke_farm_batch_assignments_on_role_change();

revoke all on function public.has_farm_batch_access(uuid, uuid) from public, anon;
revoke all on function public.get_farm_batch_assignments(uuid) from public, anon;
revoke all on function public.replace_farm_batch_assignments(uuid, uuid, uuid[]) from public, anon;
revoke all on function public.revoke_farm_batch_assignments_on_role_change() from public, anon, authenticated;
grant execute on function public.has_farm_batch_access(uuid, uuid) to authenticated;
grant execute on function public.get_farm_batch_assignments(uuid) to authenticated;
grant execute on function public.replace_farm_batch_assignments(uuid, uuid, uuid[]) to authenticated;

drop policy if exists batches_permission_read on public.batches;
create policy batches_assignment_read on public.batches
for select to authenticated
using (public.has_farm_batch_access(farm_id, id));

drop policy if exists memberships_member_read on public.farm_memberships;
create policy memberships_self_or_staff_read on public.farm_memberships
for select to authenticated
using (
  user_id = (select auth.uid())
  or public.has_farm_permission(farm_id, 'staff.view')
);

do $$
declare
  table_name text;
  permission_name text;
begin
  foreach table_name in array array[
    'daily_records', 'weight_records', 'brooding_observations',
    'house_activity_records', 'utility_usage', 'maintenance_records'
  ] loop
    execute format('drop policy if exists %I on public.%I', table_name || '_member_read', table_name);
    execute format('drop policy if exists %I on public.%I', table_name || '_permission_read', table_name);
    execute format(
      'create policy %I on public.%I for select to authenticated using (public.has_farm_permission(farm_id, ''production.view'') and public.has_farm_batch_access(farm_id, batch_id))',
      table_name || '_permission_read', table_name
    );

    execute format('drop policy if exists %I on public.%I', table_name || '_authorized_insert', table_name);
    execute format('drop policy if exists %I on public.%I', table_name || '_permission_update', table_name);
    execute format('drop policy if exists %I on public.%I', table_name || '_manager_update', table_name);
    permission_name := 'production.record';
    execute format(
      'create policy %I on public.%I for insert to authenticated with check (public.has_farm_role(farm_id, array[''owner'']::public.farm_role[]) or (public.has_farm_permission(farm_id, %L) and public.has_farm_batch_access(farm_id, batch_id)))',
      table_name || '_permission_insert', table_name, permission_name
    );
    execute format(
      'create policy %I on public.%I for update to authenticated using (public.has_farm_role(farm_id, array[''owner'']::public.farm_role[]) or (public.has_farm_permission(farm_id, %L) and public.has_farm_batch_access(farm_id, batch_id))) with check (public.has_farm_role(farm_id, array[''owner'']::public.farm_role[]) or (public.has_farm_permission(farm_id, %L) and public.has_farm_batch_access(farm_id, batch_id)))',
      table_name || '_permission_update', table_name, permission_name, permission_name
    );
  end loop;
end;
$$;

drop policy if exists feed_deliveries_member_read on public.feed_deliveries;
create policy feed_deliveries_permission_read on public.feed_deliveries
for select to authenticated
using (
  public.has_farm_permission(farm_id, 'inventory.view')
  or public.has_farm_permission(farm_id, 'finance.view')
);
drop policy if exists feed_deliveries_authorized_insert on public.feed_deliveries;
drop policy if exists feed_deliveries_manager_update on public.feed_deliveries;
create policy feed_deliveries_inventory_insert on public.feed_deliveries
for insert to authenticated
with check (public.has_farm_permission(farm_id, 'inventory.manage'));
create policy feed_deliveries_inventory_update on public.feed_deliveries
for update to authenticated
using (public.has_farm_permission(farm_id, 'inventory.manage'))
with check (public.has_farm_permission(farm_id, 'inventory.manage'));

drop policy if exists health_records_member_read on public.health_records;
create policy health_records_permission_read on public.health_records
for select to authenticated
using (public.has_farm_permission(farm_id, 'health.view'));
drop policy if exists health_records_clinician_insert on public.health_records;
create policy health_records_permission_insert on public.health_records
for insert to authenticated
with check (public.has_farm_permission(farm_id, 'health.record'));
drop policy if exists health_records_clinician_update on public.health_records;
create policy health_records_permission_update on public.health_records
for update to authenticated
using (public.has_farm_permission(farm_id, 'health.manage'))
with check (public.has_farm_permission(farm_id, 'health.manage'));

drop policy if exists inventory_items_member_read on public.inventory_items;
create policy inventory_items_permission_read on public.inventory_items
for select to authenticated
using (public.has_farm_permission(farm_id, 'inventory.view'));
drop policy if exists stock_movements_member_read on public.stock_movements;
create policy stock_movements_permission_read on public.stock_movements
for select to authenticated
using (public.has_farm_permission(farm_id, 'inventory.view'));
drop policy if exists stock_movements_authorized_insert on public.stock_movements;
create policy stock_movements_inventory_insert on public.stock_movements
for insert to authenticated
with check (public.has_farm_permission(farm_id, 'inventory.adjust'));

drop policy if exists biosecurity_visits_member_read on public.biosecurity_visits;
create policy biosecurity_visits_permission_read on public.biosecurity_visits
for select to authenticated
using (public.has_farm_permission(farm_id, 'health.view'));
drop policy if exists biosecurity_visits_authorized_insert on public.biosecurity_visits;
create policy biosecurity_visits_permission_insert on public.biosecurity_visits
for insert to authenticated
with check (
  public.has_farm_role(farm_id, array['owner']::public.farm_role[])
  or public.has_farm_permission(farm_id, 'health.coordinate')
);

drop policy if exists labour_records_member_read on public.labour_records;
create policy labour_records_permission_read on public.labour_records
for select to authenticated
using (public.has_farm_permission(farm_id, 'staff.view'));
drop policy if exists compliance_records_member_read on public.compliance_records;
create policy compliance_records_permission_read on public.compliance_records
for select to authenticated
using (public.has_farm_role(farm_id, array['owner', 'manager']::public.farm_role[]));

drop policy if exists corrections_finance_read on public.corrections;
create policy corrections_permission_read on public.corrections
for select to authenticated
using (
  public.has_farm_permission(farm_id, 'finance.view')
  or (
    public.has_farm_permission(farm_id, 'production.view')
    and public.has_farm_batch_access(farm_id, batch_id)
    and revenue_kes_delta = 0
    and paid_kes_delta = 0
    and money_in_kes_delta = 0
    and money_out_kes_delta = 0
  )
);

drop policy if exists health_incidents_member_read on public.health_incidents;
create policy health_incidents_reporter_or_clinician_read on public.health_incidents
for select to authenticated
using (
  public.has_farm_permission(farm_id, 'health.view')
  or (
    reported_by = (select auth.uid())
    and public.has_farm_permission(farm_id, 'health.coordinate')
  )
);

notify pgrst, 'reload schema';
