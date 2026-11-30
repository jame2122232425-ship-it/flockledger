alter table public.farm_onboarding_applications
  drop constraint farm_onboarding_applications_status_check,
  add constraint farm_onboarding_applications_status_check
    check (status in ('pending_setup', 'pending_approval', 'approved', 'rejected', 'self_registered'));

create function public.register_farm_as_owner(
  p_farm_name text,
  p_opening_cash_balance_kes numeric,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  farm_label text := trim(p_farm_name);
  request_hash text;
  existing public.farm_onboarding_applications%rowtype;
  farm_state public.farm_lifecycle_status;
  current_role public.farm_role;
  new_farm_id uuid;
  new_application_id uuid;
begin
  perform public.require_verified_onboarding_identity();

  if p_farm_name is null
    or length(farm_label) not between 1 and 128
    or p_opening_cash_balance_kes is null
    or p_opening_cash_balance_kes < 0
    or p_idempotency_key is null
    or length(trim(p_idempotency_key)) not between 1 and 128 then
    raise exception 'Provide a valid farm name, opening balance, and request key.' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.farm_memberships membership
    where membership.user_id = (select auth.uid())
  ) and not exists (
    select 1 from public.farm_memberships membership
    where membership.user_id = (select auth.uid()) and membership.role = 'owner'
  ) then
    raise exception 'Only a farm owner can add another farm.' using errcode = '42501';
  end if;

  request_hash := encode(extensions.digest(
    jsonb_build_object(
      'farmName', farm_label,
      'openingCashBalanceKes', p_opening_cash_balance_kes
    )::text,
    'sha256'
  ), 'hex');

  perform pg_advisory_xact_lock(hashtext((select auth.uid())::text || ':' || p_idempotency_key));
  select * into existing
  from public.farm_onboarding_applications
  where owner_user_id = (select auth.uid())
    and idempotency_key = p_idempotency_key
  for update;

  if found then
    if existing.payload_hash <> request_hash then
      raise exception 'Request key was already used with different farm details.' using errcode = 'P0001';
    end if;

    select lifecycle_status into farm_state
    from public.farms where id = existing.farm_id for update;
    select role into current_role
    from public.farm_memberships
    where farm_id = existing.farm_id and user_id = (select auth.uid());

    if existing.status in ('self_registered', 'approved') and farm_state = 'active' and current_role = 'owner' then
      return jsonb_build_object('id', existing.farm_id, 'farmId', existing.farm_id, 'status', 'active', 'role', 'owner');
    end if;

    if existing.status not in ('pending_setup', 'pending_approval') then
      raise exception 'This request key cannot be reused. Start a new farm registration.' using errcode = 'P0001';
    end if;
    if current_role is not null and current_role <> 'owner' then
      raise exception 'Farm membership does not match the applicant.' using errcode = '42501';
    end if;

    update public.farms
    set name = farm_label,
        opening_cash_balance_kes = p_opening_cash_balance_kes,
        lifecycle_status = 'active'
    where id = existing.farm_id;

    insert into public.farm_memberships (farm_id, user_id, role)
    values (existing.farm_id, (select auth.uid()), 'owner')
    on conflict (farm_id, user_id) do nothing;

    update public.farm_onboarding_applications
    set status = 'self_registered',
        submitted_at = coalesce(submitted_at, now()),
        decided_at = now(),
        decision_reason = 'Activated through self-service owner registration.'
    where id = existing.id;

    insert into public.farm_opening_cash_records (
      farm_id, application_id, amount_kes, provenance, created_by
    ) values (
      existing.farm_id, existing.id, p_opening_cash_balance_kes, 'new_onboarding', (select auth.uid())
    ) on conflict (farm_id) do nothing;

    if farm_state is distinct from 'active' then
      insert into public.farm_lifecycle_events (
        farm_id, application_id, actor_user_id, from_status, to_status, reason
      ) values (
        existing.farm_id, existing.id, (select auth.uid()), farm_state, 'active',
        'Farm activated through self-service owner registration.'
      );
    end if;

    insert into public.platform_audit_events (
      actor_user_id, event_type, application_id, farm_id, details
    ) values (
      (select auth.uid()), 'farm_self_registered', existing.id, existing.farm_id,
      jsonb_build_object('status', 'active', 'role', 'owner')
    );

    return jsonb_build_object('id', existing.farm_id, 'farmId', existing.farm_id, 'status', 'active', 'role', 'owner');
  end if;

  insert into public.farms (name, opening_cash_balance_kes, created_by, lifecycle_status)
  values (farm_label, p_opening_cash_balance_kes, (select auth.uid()), 'active')
  returning id into new_farm_id;

  insert into public.farm_memberships (farm_id, user_id, role)
  values (new_farm_id, (select auth.uid()), 'owner');

  insert into public.farm_onboarding_applications (
    farm_id, owner_user_id, status, farm_name, opening_cash_balance_kes,
    idempotency_key, payload_hash, submitted_at, decided_at, decision_reason
  ) values (
    new_farm_id, (select auth.uid()), 'self_registered', farm_label,
    p_opening_cash_balance_kes, p_idempotency_key, request_hash, now(), now(),
    'Registered directly by the verified farm owner.'
  ) returning id into new_application_id;

  insert into public.farm_opening_cash_records (
    farm_id, application_id, amount_kes, provenance, created_by
  ) values (
    new_farm_id, new_application_id, p_opening_cash_balance_kes, 'new_onboarding', (select auth.uid())
  );

  insert into public.farm_lifecycle_events (
    farm_id, application_id, actor_user_id, to_status, reason
  ) values (
    new_farm_id, new_application_id, (select auth.uid()), 'active',
    'Farm registered directly by its verified owner.'
  );

  insert into public.platform_audit_events (
    actor_user_id, event_type, application_id, farm_id, details
  ) values (
    (select auth.uid()), 'farm_self_registered', new_application_id, new_farm_id,
    jsonb_build_object('status', 'active', 'role', 'owner')
  );

  return jsonb_build_object('id', new_farm_id, 'farmId', new_farm_id, 'status', 'active', 'role', 'owner');
end;
$$;

revoke all on function public.register_farm_as_owner(text, numeric, text) from public, anon;
grant execute on function public.register_farm_as_owner(text, numeric, text) to authenticated;

revoke all on function public.start_farm_application(text, numeric, text, uuid) from authenticated;
revoke all on function public.submit_farm_application(uuid) from authenticated;

do $$
declare
  application record;
begin
  for application in
    select onboarding.id, onboarding.farm_id, onboarding.owner_user_id,
           onboarding.opening_cash_balance_kes, farm.lifecycle_status
    from public.farm_onboarding_applications onboarding
    join public.farms farm on farm.id = onboarding.farm_id
    where onboarding.status in ('pending_setup', 'pending_approval')
    order by onboarding.created_at
    for update of onboarding, farm
  loop
    update public.farms
    set lifecycle_status = 'active',
        opening_cash_balance_kes = application.opening_cash_balance_kes
    where id = application.farm_id;

    insert into public.farm_memberships (farm_id, user_id, role)
    values (application.farm_id, application.owner_user_id, 'owner')
    on conflict (farm_id, user_id) do update set role = 'owner';

    update public.farm_onboarding_applications
    set status = 'self_registered',
        submitted_at = coalesce(submitted_at, created_at),
        decided_at = now(),
        decision_reason = 'Activated as an owner when platform approval was postponed.'
    where id = application.id;

    insert into public.farm_opening_cash_records (
      farm_id, application_id, amount_kes, provenance, created_by
    ) values (
      application.farm_id, application.id, application.opening_cash_balance_kes,
      'new_onboarding', application.owner_user_id
    ) on conflict (farm_id) do nothing;

    if application.lifecycle_status is distinct from 'active' then
      insert into public.farm_lifecycle_events (
        farm_id, application_id, actor_user_id, from_status, to_status, reason
      ) values (
        application.farm_id, application.id, null, application.lifecycle_status, 'active',
        'Farm activated as an owner when platform approval was postponed.'
      );
    end if;

    insert into public.platform_audit_events (
      actor_user_id, event_type, application_id, farm_id, details
    ) values (
      null, 'farm_self_service_activation', application.id, application.farm_id,
      jsonb_build_object('status', 'active', 'role', 'owner')
    );
  end loop;
end;
$$;
