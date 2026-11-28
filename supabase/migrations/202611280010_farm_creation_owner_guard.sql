create or replace function public.start_farm_application(
  p_farm_name text,
  p_opening_cash_balance_kes numeric,
  p_idempotency_key text,
  p_invitation_id uuid default null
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
  new_farm_id uuid;
  new_application public.farm_onboarding_applications%rowtype;
begin
  perform public.require_verified_onboarding_identity();
  if p_farm_name is null
    or length(farm_label) not between 1 and 128
    or p_opening_cash_balance_kes is null
    or p_opening_cash_balance_kes < 0
    or p_idempotency_key is null
    or length(trim(p_idempotency_key)) not between 1 and 128 then
    raise exception 'Invalid farm application.' using errcode = '22023';
  end if;

  if p_invitation_id is not null and not exists (
    select 1
    from public.platform_owner_invitations invitation
    where invitation.id = p_invitation_id
      and invitation.accepted_by = (select auth.uid())
      and invitation.accepted_at is not null
      and invitation.expires_at > now()
      and invitation.cancelled_at is null
  ) then
    raise exception 'A valid owner invitation is required.' using errcode = '42501';
  end if;

  if p_invitation_id is null
    and exists (
      select 1 from public.farm_memberships membership
      where membership.user_id = (select auth.uid())
    )
    and not exists (
      select 1 from public.farm_memberships membership
      where membership.user_id = (select auth.uid())
        and membership.role = 'owner'
    ) then
    raise exception 'Only a farm owner can create or add another farm.' using errcode = '42501';
  end if;

  request_hash := encode(extensions.digest(
    jsonb_build_object(
      'farmName', farm_label,
      'openingCashBalanceKes', p_opening_cash_balance_kes,
      'invitationId', p_invitation_id
    )::text,
    'sha256'
  ), 'hex');

  perform pg_advisory_xact_lock(hashtext(auth.uid()::text || ':' || p_idempotency_key));
  select * into existing
  from public.farm_onboarding_applications
  where owner_user_id = (select auth.uid())
    and idempotency_key = p_idempotency_key
  for update;
  if found then
    if existing.payload_hash <> request_hash then
      raise exception 'Idempotency key was already used with different application data.'
        using errcode = 'P0001';
    end if;
    return jsonb_build_object(
      'applicationId', existing.id,
      'farmId', existing.farm_id,
      'status', existing.status
    );
  end if;

  insert into public.farms (name, created_by, lifecycle_status)
  values (farm_label, (select auth.uid()), 'pending_setup')
  returning id into new_farm_id;

  insert into public.farm_onboarding_applications (
    farm_id, owner_user_id, status, farm_name, opening_cash_balance_kes,
    idempotency_key, payload_hash, source_invitation_id
  ) values (
    new_farm_id, (select auth.uid()), 'pending_setup', farm_label,
    p_opening_cash_balance_kes, p_idempotency_key, request_hash, p_invitation_id
  )
  returning * into new_application;

  insert into public.farm_opening_cash_records (
    farm_id, application_id, amount_kes, provenance, created_by
  ) values (
    new_farm_id, new_application.id, p_opening_cash_balance_kes, 'new_onboarding',
    (select auth.uid())
  );

  insert into public.farm_lifecycle_events (
    farm_id, application_id, actor_user_id, to_status, reason
  ) values (
    new_farm_id, new_application.id, (select auth.uid()), 'pending_setup',
    'Farm onboarding started.'
  );
  insert into public.platform_audit_events (
    actor_user_id, event_type, application_id, farm_id
  ) values (
    (select auth.uid()), 'farm_application_started', new_application.id, new_farm_id
  );

  return jsonb_build_object(
    'applicationId', new_application.id,
    'farmId', new_farm_id,
    'status', new_application.status
  );
end;
$$;
