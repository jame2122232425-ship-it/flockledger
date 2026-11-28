insert into public.permission_catalog (permission_key, category, description) values
  ('batches.view.assigned', 'production', 'View only batches explicitly assigned to the member.'),
  ('health.record', 'health', 'Create clinical health records.'),
  ('health.manage', 'health', 'Update clinical health records.'),
  ('inventory.adjust.request', 'inventory', 'Submit stock adjustment requests.')
on conflict (permission_key) do nothing;

insert into public.farm_role_permissions (role, permission_key)
select 'owner'::public.farm_role, permission_key
from public.permission_catalog
where permission_key in (
  'batches.view.assigned',
  'health.record',
  'health.manage',
  'inventory.adjust.request'
)
on conflict do nothing;

insert into public.farm_role_permissions (role, permission_key)
values
  ('accountant', 'dashboard.view'),
  ('accountant', 'batches.view'),
  ('accountant', 'sales.view'),
  ('accountant', 'reports.view'),
  ('accountant', 'reports.export'),
  ('attendant', 'dashboard.view'),
  ('attendant', 'batches.view.assigned'),
  ('attendant', 'production.view'),
  ('attendant', 'production.record'),
  ('attendant', 'health.coordinate'),
  ('veterinarian', 'dashboard.view'),
  ('veterinarian', 'batches.view'),
  ('veterinarian', 'health.view'),
  ('veterinarian', 'health.record'),
  ('veterinarian', 'health.manage'),
  ('veterinarian', 'reports.view'),
  ('veterinarian', 'reports.export'),
  ('inventory_officer', 'dashboard.view'),
  ('inventory_officer', 'inventory.view'),
  ('inventory_officer', 'inventory.adjust.request'),
  ('inventory_officer', 'reports.view'),
  ('inventory_officer', 'reports.export')
on conflict do nothing;

delete from public.farm_role_permissions
where role = 'inventory_officer'
  and permission_key = 'audit.view.inventory';

create or replace function public.has_farm_permission(
  target_farm_id uuid,
  required_permission text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.farm_memberships membership
    join public.farms farm on farm.id = membership.farm_id
    where membership.farm_id = target_farm_id
      and membership.user_id = (select auth.uid())
      and (
        exists (
          select 1
          from public.farm_role_permissions permission
          where permission.role = membership.role
            and permission.permission_key = required_permission
        )
        or exists (
          select 1
          from public.farm_permission_delegations delegation
          where delegation.farm_id = membership.farm_id
            and delegation.grantee_user_id = membership.user_id
            and delegation.permission_key = required_permission
            and delegation.revoked_at is null
        )
      )
      and (
        required_permission not like 'audit.view.%'
        or membership.role = 'owner'
        or (
          membership.role = 'accountant'
          and required_permission = 'audit.view.financial'
        )
      )
      and (
        farm.lifecycle_status = 'active'
        or (
          farm.lifecycle_status = 'suspended'
          and required_permission in (
            'finance.view',
            'audit.view.full',
            'audit.view.operational',
            'audit.view.financial',
            'audit.view.inventory'
          )
        )
      )
  );
$$;

create or replace function public.get_my_farm_permissions(p_farm_id uuid)
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  effective_permissions text[];
begin
  if auth.uid() is null or not public.is_farm_member(p_farm_id) then
    raise exception 'Farm membership required.' using errcode = '42501';
  end if;

  select coalesce(array_agg(permission_key order by permission_key), array[]::text[])
  into effective_permissions
  from (
    select permission.permission_key
    from public.farm_memberships membership
    join public.farms farm on farm.id = membership.farm_id
    join public.farm_role_permissions permission on permission.role = membership.role
    where membership.farm_id = p_farm_id
      and membership.user_id = auth.uid()
      and (
        farm.lifecycle_status = 'active'
        or (
          farm.lifecycle_status = 'suspended'
          and permission.permission_key in (
            'finance.view',
            'audit.view.full',
            'audit.view.operational',
            'audit.view.financial',
            'audit.view.inventory'
          )
        )
      )
    union
    select delegation.permission_key
    from public.farm_permission_delegations delegation
    join public.farms farm on farm.id = delegation.farm_id
    where delegation.farm_id = p_farm_id
      and delegation.grantee_user_id = auth.uid()
      and delegation.revoked_at is null
      and farm.lifecycle_status = 'active'
  ) effective
  where permission_key not like 'audit.view.%'
     or exists (
       select 1
       from public.farm_memberships membership
       where membership.farm_id = p_farm_id
         and membership.user_id = auth.uid()
         and (
           membership.role = 'owner'
           or (
             membership.role = 'accountant'
             and permission_key = 'audit.view.financial'
           )
         )
     );

  return effective_permissions;
end;
$$;
