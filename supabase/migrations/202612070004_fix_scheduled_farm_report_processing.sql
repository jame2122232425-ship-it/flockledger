-- Make scheduled report generation callable by the cron service while retaining
-- the existing farm permission checks inside the report RPCs.
alter table public.farm_reports
  add column source_schedule_id uuid references public.farm_report_schedules(id) on delete set null;

create unique index farm_reports_schedule_period_uidx
  on public.farm_reports(source_schedule_id, reporting_period_start, reporting_period_end)
  where source_schedule_id is not null;

create or replace function public.generate_scheduled_farm_report(
  p_farm_id uuid,
  p_category public.farm_report_category,
  p_period_start date,
  p_period_end date
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_report jsonb;
begin
  if coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' then
    raise exception 'Service role required.' using errcode = '42501';
  end if;

  select membership.user_id
    into v_user_id
  from public.farm_memberships membership
  join public.farms farm on farm.id = membership.farm_id
  where membership.farm_id = p_farm_id
    and farm.lifecycle_status = 'active'
    and (
      exists (
        select 1 from public.farm_role_permissions permission
        where permission.role = membership.role
          and permission.permission_key = 'dashboard.view'
      )
      or exists (
        select 1 from public.farm_permission_delegations delegation
        where delegation.farm_id = membership.farm_id
          and delegation.grantee_user_id = membership.user_id
          and delegation.permission_key = 'dashboard.view'
          and delegation.revoked_at is null
      )
    )
  order by case membership.role when 'owner' then 0 when 'manager' then 1 else 2 end
  limit 1;

  if v_user_id is null then
    raise exception 'No authorized active farm member found.' using errcode = '42501';
  end if;

  -- Report RPCs use auth.uid() through has_farm_permission. Set transaction-local
  -- claims to a current authorized member after proving the caller is service_role.
  perform set_config('request.jwt.claim.sub', v_user_id::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claims', jsonb_build_object(
    'sub', v_user_id,
    'role', 'authenticated'
  )::text, true);

  case p_category
    when 'executive' then
      v_report := public.get_farm_executive_report(p_farm_id, p_period_start, p_period_end);
    when 'batch_performance' then
      v_report := public.get_batch_performance_report(p_farm_id, p_period_start, p_period_end);
    when 'daily_operations' then
      v_report := public.get_daily_operations_report(p_farm_id, p_period_start, p_period_end);
    when 'growth_flock_performance' then
      v_report := public.get_growth_flock_performance_report(p_farm_id, p_period_start, p_period_end);
    when 'feed_inventory' then
      v_report := public.get_feed_inventory_report(p_farm_id, p_period_start, p_period_end);
    when 'poultry_health' then
      v_report := public.get_poultry_health_report(p_farm_id, p_period_start, p_period_end);
    when 'financial_performance' then
      v_report := public.get_financial_performance_report(p_farm_id, p_period_start, p_period_end);
    when 'employee_activity' then
      v_report := public.get_employee_activity_report(p_farm_id, p_period_start, p_period_end);
  end case;

  return v_report;
end;
$$;

revoke all on function public.generate_scheduled_farm_report(uuid, public.farm_report_category, date, date) from public, anon, authenticated;
grant execute on function public.generate_scheduled_farm_report(uuid, public.farm_report_category, date, date) to service_role;

-- Claim rows atomically so concurrent cron invocations cannot process the same
-- due schedule. next_run_at acts as a 15-minute lease until completion/retry.
create or replace function public.claim_due_farm_report_schedules(
  p_now timestamptz,
  p_limit integer default 50
)
returns setof public.farm_report_schedules
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' then
    raise exception 'Service role required.' using errcode = '42501';
  end if;
  if p_limit < 1 or p_limit > 100 then
    raise exception 'Limit must be between 1 and 100.' using errcode = '22023';
  end if;

  return query
  with due as (
    select schedule.id
    from public.farm_report_schedules schedule
    where schedule.active
      and schedule.next_run_at <= p_now
    order by schedule.next_run_at, schedule.created_at
    for update skip locked
    limit p_limit
  )
  update public.farm_report_schedules schedule
  set last_run_at = p_now,
      last_run_status = 'pending',
      last_run_error = null,
      next_run_at = p_now + interval '15 minutes',
      updated_at = p_now
  from due
  where schedule.id = due.id
  returning schedule.*;
end;
$$;

revoke all on function public.claim_due_farm_report_schedules(timestamptz, integer) from public, anon, authenticated;
grant execute on function public.claim_due_farm_report_schedules(timestamptz, integer) to service_role;

notify pgrst, 'reload schema';
