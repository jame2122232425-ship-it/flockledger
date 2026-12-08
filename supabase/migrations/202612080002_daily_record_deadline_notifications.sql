alter table public.farm_notifications
  add column if not exists details jsonb not null default '{}'::jsonb;

alter table public.daily_record_monitoring_reminders
  drop constraint if exists daily_record_monitoring_reminders_reminder_stage_check;
alter table public.daily_record_monitoring_reminders
  add constraint daily_record_monitoring_reminders_reminder_stage_check
  check (reminder_stage in (
    'first_reminder', 'manager_escalation', 'deadline_notice', 'grace_warning'
  ));

create or replace function public.notify_daily_record_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  batch_row record;
  config record;
  due_at timestamptz;
  grace_ends_at timestamptz;
  recorded_by text;
  notification_message text;
begin
  select batch.batch_code, batch.batch_type, batch.house, farm.timezone
  into batch_row
  from public.batches batch
  join public.farms farm on farm.id = batch.farm_id
  where batch.farm_id = new.farm_id and batch.id = new.batch_id;

  select setting.deadline_local, setting.grace_period_minutes
  into config
  from public.farm_daily_monitoring_settings setting
  where setting.farm_id = new.farm_id
    and setting.effective_from <= new.record_date
  order by setting.effective_from desc
  limit 1;

  if not found then
    perform public.notify_farm_roles(
      new.farm_id, array['owner', 'manager']::public.farm_role[], new.created_by,
      'daily:' || new.id::text, 'daily',
      case when new.dead + new.culled > 0 then 'Daily losses recorded' else 'Daily record added' end,
      'A daily update was recorded for ' || coalesce(batch_row.batch_code, 'a batch') || '.',
      '/app?tab=daily'
    );
    return new;
  end if;

  due_at := (new.record_date + config.deadline_local) at time zone batch_row.timezone;
  grace_ends_at := (
    new.record_date + config.deadline_local
    + make_interval(mins => config.grace_period_minutes)
  ) at time zone batch_row.timezone;

  if new.created_at <= due_at then
    perform public.notify_farm_roles(
      new.farm_id, array['owner', 'manager']::public.farm_role[], new.created_by,
      'daily:' || new.id::text, 'daily',
      case when new.dead + new.culled > 0 then 'Daily losses recorded' else 'Daily record added' end,
      'A daily update was recorded for ' || coalesce(batch_row.batch_code, 'a batch') || '.',
      '/app?tab=daily'
    );
    return new;
  end if;

  select coalesce(profile.full_name, new.created_by::text)
  into recorded_by
  from public.profiles profile
  where profile.id = new.created_by;
  recorded_by := coalesce(recorded_by, new.created_by::text);
  notification_message := format(
    '%s submitted a late daily record for batch %s on %s.',
    recorded_by, batch_row.batch_code, new.record_date
  );

  insert into public.farm_notifications (
    farm_id, recipient_id, actor_id, event_key, notification_type,
    title, message, href, details
  )
  select
    new.farm_id,
    member.user_id,
    new.created_by,
    'daily-late:' || new.id::text,
    'daily',
    'Late daily record submitted',
    notification_message,
    '/app?tab=notifications',
    jsonb_build_object(
      'kind', 'late_daily_record',
      'batchId', new.batch_id,
      'batchCode', batch_row.batch_code,
      'batchType', batch_row.batch_type,
      'house', batch_row.house,
      'recordDate', new.record_date,
      'recordedBy', recorded_by,
      'recordedByUserId', new.created_by,
      'submittedAt', new.created_at,
      'dueAt', due_at,
      'graceEndsAt', grace_ends_at,
      'timezone', batch_row.timezone
    )
  from public.farm_memberships member
  where member.farm_id = new.farm_id
    and member.role in ('owner', 'manager')
  on conflict (farm_id, recipient_id, event_key) do nothing;

  return new;
end;
$$;

create or replace function public.resolve_daily_record_monitoring_expectation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  farm_timezone text;
  config record;
  submission_time timestamptz;
  due_at timestamptz;
begin
  submission_time := new.created_at;
  if tg_op = 'UPDATE'
    and (old.farm_id, old.batch_id, old.record_date)
      is distinct from (new.farm_id, new.batch_id, new.record_date) then
    submission_time := statement_timestamp();
  end if;

  select farm.timezone into farm_timezone
  from public.farms farm
  where farm.id = new.farm_id;

  select setting.deadline_local, setting.grace_period_minutes, setting.escalation_local
  into config
  from public.farm_daily_monitoring_settings setting
  where setting.farm_id = new.farm_id
    and setting.effective_from <= new.record_date
  order by setting.effective_from desc
  limit 1;

  if farm_timezone is null or not found then
    return new;
  end if;

  due_at := (new.record_date + config.deadline_local) at time zone farm_timezone;
  insert into public.daily_record_monitoring_expectations (
    farm_id, batch_id, record_date, due_at, first_reminder_at,
    escalation_at, status, overdue_at, resolved_at, resolved_record_id
  ) values (
    new.farm_id,
    new.batch_id,
    new.record_date,
    due_at,
    due_at + make_interval(mins => config.grace_period_minutes),
    (new.record_date + 1 + config.escalation_local) at time zone farm_timezone,
    'submitted',
    case when submission_time > due_at then due_at else null end,
    submission_time,
    new.id
  )
  on conflict (farm_id, batch_id, record_date) do update set
    status = 'submitted',
    overdue_at = coalesce(
      daily_record_monitoring_expectations.overdue_at,
      case when submission_time > daily_record_monitoring_expectations.due_at
        then daily_record_monitoring_expectations.due_at else null end
    ),
    resolved_at = coalesce(daily_record_monitoring_expectations.resolved_at, submission_time),
    resolved_record_id = new.id;

  return new;
end;
$$;

update public.daily_record_monitoring_expectations expectation
set overdue_at = expectation.due_at
where expectation.status = 'submitted'
  and expectation.resolved_at > expectation.due_at
  and expectation.overdue_at is null;

create function public.send_daily_record_monitoring_notification(
  p_farm_id uuid,
  p_expectation_id uuid,
  p_batch_id uuid,
  p_recipient_id uuid,
  p_reminder_stage text,
  p_title text,
  p_message text,
  p_details jsonb
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  notification_id uuid;
  notification_created boolean := false;
  event_key text;
begin
  if p_reminder_stage not in ('deadline_notice', 'grace_warning') then
    raise exception 'Unsupported daily reminder stage.' using errcode = '22023';
  end if;

  event_key := 'daily-monitor:' || p_expectation_id::text || ':' || p_reminder_stage;

  insert into public.farm_notifications (
    farm_id, recipient_id, actor_id, event_key, notification_type,
    title, message, href, details
  ) values (
    p_farm_id, p_recipient_id, null,
    event_key,
    'daily', p_title, p_message, '/app?tab=notifications', p_details
  )
  on conflict (farm_id, recipient_id, event_key) do nothing
  returning id into notification_id;

  notification_created := notification_id is not null;
  if notification_id is null then
    select notification.id into notification_id
    from public.farm_notifications notification
    where notification.farm_id = p_farm_id
      and notification.recipient_id = p_recipient_id
      and notification.event_key = event_key;
  end if;

  if notification_id is not null then
    insert into public.daily_record_monitoring_reminders (
      farm_id, expectation_id, recipient_id, reminder_stage, notification_id
    ) values (
      p_farm_id, p_expectation_id, p_recipient_id, p_reminder_stage, notification_id
    )
    on conflict (expectation_id, recipient_id, reminder_stage) do nothing;
  end if;

  return notification_created;
end;
$$;

revoke all on function public.send_daily_record_monitoring_notification(
  uuid, uuid, uuid, uuid, text, text, text, jsonb
) from public, anon, authenticated;
grant execute on function public.send_daily_record_monitoring_notification(
  uuid, uuid, uuid, uuid, text, text, text, jsonb
) to service_role;

create function public.run_daily_record_deadline_notifications(p_batch_limit integer default 200)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  expected_row record;
  reminder record;
  recipient record;
  reminder_count integer := 0;
  notification_created boolean;
  grace_minutes integer;
  notification_title text;
  notification_message text;
  notification_details jsonb;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Service role required.' using errcode = '42501';
  end if;
  if p_batch_limit is null or p_batch_limit not between 1 and 500 then
    raise exception 'Batch limit must be between 1 and 500.' using errcode = '22023';
  end if;

  for expected_row in
    select expectation.id, expectation.farm_id, expectation.batch_id,
           expectation.record_date, expectation.due_at,
           expectation.first_reminder_at, batch.batch_code,
           batch.batch_type, batch.house, farm.timezone,
           config.grace_period_minutes
    from public.daily_record_monitoring_expectations expectation
    join public.batches batch
      on batch.farm_id = expectation.farm_id and batch.id = expectation.batch_id
    join public.farms farm on farm.id = expectation.farm_id
    join lateral (
      select setting.grace_period_minutes
      from public.farm_daily_monitoring_settings setting
      where setting.farm_id = expectation.farm_id
        and setting.effective_from <= expectation.record_date
      order by setting.effective_from desc
      limit 1
    ) config on true
    where expectation.status in ('due', 'overdue')
      and expectation.record_date >= (timezone(farm.timezone, now()))::date - 1
      and batch.status = 'running'
      and farm.lifecycle_status = 'active'
      and not exists (
        select 1 from public.daily_records daily
        where daily.farm_id = expectation.farm_id
          and daily.batch_id = expectation.batch_id
          and daily.record_date = expectation.record_date
      )
    order by expectation.due_at, expectation.id
    limit p_batch_limit
    for update of expectation skip locked
  loop
    grace_minutes := expected_row.grace_period_minutes;

    for reminder in
      select 'deadline_notice'::text as reminder_stage
      where now() >= expected_row.due_at
        and not exists (
          select 1 from public.daily_record_monitoring_reminders sent
          where sent.expectation_id = expected_row.id
            and sent.reminder_stage = 'deadline_notice'
        )
      union all
      select 'grace_warning'::text as reminder_stage
      where grace_minutes >= 5
        and now() >= greatest(
          expected_row.due_at,
          expected_row.first_reminder_at - interval '5 minutes'
        )
        and now() < expected_row.first_reminder_at
        and not exists (
          select 1 from public.daily_record_monitoring_reminders sent
          where sent.expectation_id = expected_row.id
            and sent.reminder_stage = 'grace_warning'
        )
    loop
      if reminder.reminder_stage = 'deadline_notice' then
        notification_title := 'Daily record due';
        notification_message := format(
          'The daily record for batch %s on %s is due. The grace period ends at %s.',
          expected_row.batch_code,
          expected_row.record_date,
          to_char(expected_row.first_reminder_at at time zone expected_row.timezone, 'YYYY-MM-DD HH24:MI')
        );
      else
        notification_title := 'Grace period ends in 5 minutes';
        notification_message := format(
          '5 minutes remain to submit the daily record for batch %s on %s.',
          expected_row.batch_code,
          expected_row.record_date
        );
      end if;

      notification_details := jsonb_build_object(
        'kind', 'daily_record_reminder',
        'stage', reminder.reminder_stage,
        'batchId', expected_row.batch_id,
        'batchCode', expected_row.batch_code,
        'batchType', expected_row.batch_type,
        'house', expected_row.house,
        'recordDate', expected_row.record_date,
        'dueAt', expected_row.due_at,
        'graceEndsAt', expected_row.first_reminder_at,
        'gracePeriodMinutes', grace_minutes,
        'timezone', expected_row.timezone
      );

      for recipient in
        select recipients.user_id
        from (
          select member.user_id
          from public.farm_batch_assignments assignment
          join public.farm_memberships member
            on member.farm_id = assignment.farm_id
           and member.user_id = assignment.user_id
           and member.role = 'attendant'
          where assignment.farm_id = expected_row.farm_id
            and assignment.batch_id = expected_row.batch_id
            and assignment.revoked_at is null
          union
          select member.user_id
          from public.farm_memberships member
          join public.farm_role_permissions permission
            on permission.role = member.role
           and permission.permission_key = 'production.view'
          where member.farm_id = expected_row.farm_id
            and member.role = 'manager'
            and not exists (
              select 1
              from public.farm_batch_assignments assignment
              join public.farm_memberships attendant
                on attendant.farm_id = assignment.farm_id
               and attendant.user_id = assignment.user_id
               and attendant.role = 'attendant'
              where assignment.farm_id = expected_row.farm_id
                and assignment.batch_id = expected_row.batch_id
                and assignment.revoked_at is null
            )
        ) recipients
      loop
        if exists (
          select 1 from public.farms farm
          join public.batches batch on batch.farm_id = farm.id
          where farm.id = expected_row.farm_id
            and farm.lifecycle_status = 'active'
            and batch.id = expected_row.batch_id
            and batch.status = 'running'
        ) and not exists (
          select 1 from public.daily_records daily
          where daily.farm_id = expected_row.farm_id
            and daily.batch_id = expected_row.batch_id
            and daily.record_date = expected_row.record_date
        ) and (
          exists (
            select 1
            from public.farm_batch_assignments assignment
            join public.farm_memberships member
              on member.farm_id = assignment.farm_id
             and member.user_id = assignment.user_id
             and member.role = 'attendant'
            where assignment.farm_id = expected_row.farm_id
              and assignment.batch_id = expected_row.batch_id
              and assignment.user_id = recipient.user_id
              and assignment.revoked_at is null
          )
          or (
            not exists (
              select 1
              from public.farm_batch_assignments assignment
              join public.farm_memberships attendant
                on attendant.farm_id = assignment.farm_id
               and attendant.user_id = assignment.user_id
               and attendant.role = 'attendant'
              where assignment.farm_id = expected_row.farm_id
                and assignment.batch_id = expected_row.batch_id
                and assignment.revoked_at is null
            )
            and exists (
              select 1
              from public.farm_memberships member
              join public.farm_role_permissions permission
                on permission.role = member.role
               and permission.permission_key = 'production.view'
              where member.farm_id = expected_row.farm_id
                and member.user_id = recipient.user_id
                and member.role = 'manager'
            )
          )
        ) then
          notification_created := public.send_daily_record_monitoring_notification(
            expected_row.farm_id,
            expected_row.id,
            expected_row.batch_id,
            recipient.user_id,
            reminder.reminder_stage,
            notification_title,
            notification_message,
            notification_details
          );
          if notification_created then
            reminder_count := reminder_count + 1;
          end if;
        end if;
      end loop;
    end loop;
  end loop;

  return jsonb_build_object('deadlineNotificationsCreated', reminder_count);
end;
$$;

revoke all on function public.run_daily_record_deadline_notifications(integer) from public, anon, authenticated;
grant execute on function public.run_daily_record_deadline_notifications(integer) to service_role;

notify pgrst, 'reload schema';
