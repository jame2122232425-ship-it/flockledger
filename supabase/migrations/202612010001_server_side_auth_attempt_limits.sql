create index if not exists auth_attempt_limits_window_started_idx
  on public.auth_attempt_limits(window_started);

create or replace function public.consume_auth_attempt_server(
  p_scope text,
  p_key_hash text,
  p_limit integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  attempt_count_value integer;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Service role required.' using errcode = '42501';
  end if;

  if p_scope is null or p_scope not in (
    'sign-in', 'sign-in-ip',
    'sign-up', 'sign-up-ip',
    'password-reset', 'password-reset-ip',
    'staff-setup', 'staff-setup-ip',
    'staff-password', 'staff-password-ip',
    'invitation-accept', 'invitation-accept-ip',
    'staff-invite', 'staff-invite-ip'
  ) then
    raise exception 'Unsupported auth-attempt scope.' using errcode = '22023';
  end if;

  if p_key_hash is null or p_key_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid auth-attempt key.' using errcode = '22023';
  end if;
  if p_limit is null or p_window_seconds is null
    or p_limit < 1 or p_limit > 1000
    or p_window_seconds < 1 or p_window_seconds > 86400 then
    raise exception 'Invalid auth-attempt limit.' using errcode = '22023';
  end if;

  insert into public.auth_attempt_limits (scope, key_hash, window_started, attempt_count)
  values (p_scope, p_key_hash, now(), 1)
  on conflict (scope, key_hash) do update
    set attempt_count = case
      when public.auth_attempt_limits.window_started < now() - make_interval(secs => p_window_seconds)
        then 1
      else public.auth_attempt_limits.attempt_count + 1
    end,
    window_started = case
      when public.auth_attempt_limits.window_started < now() - make_interval(secs => p_window_seconds)
        then now()
      else public.auth_attempt_limits.window_started
    end
  returning attempt_count into attempt_count_value;

  -- Incremental cleanup keeps retention bounded without requiring pg_cron.
  delete from public.auth_attempt_limits as expired
  where expired.ctid in (
    select stale.ctid
    from public.auth_attempt_limits as stale
    where stale.window_started < now() - interval '48 hours'
    order by stale.window_started
    limit 100
  );

  return attempt_count_value <= p_limit;
end;
$$;

revoke all on function public.consume_auth_attempt_server(text, text, integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.consume_auth_attempt_server(text, text, integer, integer)
  to service_role;
