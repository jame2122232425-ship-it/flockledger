-- Smart daily-record monitoring V1. All times are interpreted in each farm's
-- configured IANA timezone. Browser roles cannot write monitoring state.

create table public.farm_daily_monitoring_settings (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references public.farms(id) on delete cascade,
  effective_from date not null,
  deadline_local time not null default time '18:00',
  grace_period_minutes integer not null default 60
    check (grace_period_minutes between 0 and 720),
  escalation_local time not null default time '09:00',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (farm_id, effective_from)
);

create index farm_daily_monitoring_settings_current_idx
  on public.farm_daily_monitoring_settings (farm_id, effective_from desc);

-- The monitoring resolution FK needs a composite target to enforce that a
-- linked daily record belongs to the same farm and batch.
alter table public.daily_records
  add constraint daily_records_farm_batch_record_unique
  unique (farm_id, batch_id, id);

alter table public.farm_daily_monitoring_settings enable row level security;
revoke all on public.farm_daily_monitoring_settings from public, anon, authenticated;
grant select on public.farm_daily_monitoring_settings to authenticated;

create policy farm_daily_monitoring_settings_member_read
  on public.farm_daily_monitoring_settings for select to authenticated
  using (public.is_farm_member(farm_id));

create table public.daily_record_monitoring_expectations (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references public.farms(id) on delete cascade,
  batch_id uuid not null,
  record_date date not null,
  due_at timestamptz not null,
  first_reminder_at timestamptz not null,
  escalation_at timestamptz not null,
  status text not null check (status in ('due', 'overdue', 'submitted', 'not_applicable')),
  overdue_at timestamptz,
  resolved_at timestamptz,
  resolved_record_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (farm_id, batch_id) references public.batches(farm_id, id) on delete cascade,
  unique (farm_id, batch_id, record_date),
  unique (farm_id, id),
  foreign key (farm_id, batch_id, resolved_record_id)
    references public.daily_records(farm_id, batch_id, id)
    on delete set null (resolved_record_id),
  check ((status = 'submitted') = (resolved_at is not null)),
  check (status <> 'overdue' or overdue_at is not null)
);

create index daily_record_monitoring_work_idx
  on public.daily_record_monitoring_expectations (status, due_at, farm_id, batch_id);
create index daily_record_monitoring_history_idx
  on public.daily_record_monitoring_expectations (farm_id, record_date desc, status);

alter table public.daily_record_monitoring_expectations enable row level security;
revoke all on public.daily_record_monitoring_expectations from public, anon, authenticated;
grant select on public.daily_record_monitoring_expectations to authenticated;

create policy daily_record_monitoring_expectations_read
  on public.daily_record_monitoring_expectations for select to authenticated
  using (
    public.has_farm_permission(farm_id, 'production.view')
    and public.has_farm_batch_access(farm_id, batch_id)
  );

create table public.daily_record_monitoring_cursors (
  farm_id uuid not null,
  batch_id uuid not null,
  next_expected_date date not null,
  finished boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (farm_id, batch_id),
  foreign key (farm_id, batch_id) references public.batches(farm_id, id) on delete cascade
);

create index daily_record_monitoring_cursors_work_idx
  on public.daily_record_monitoring_cursors (next_expected_date, farm_id, batch_id)
  where not finished;
alter table public.daily_record_monitoring_cursors enable row level security;
revoke all on public.daily_record_monitoring_cursors from public, anon, authenticated;

create table public.daily_record_monitoring_reminders (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null,
  expectation_id uuid not null,
  recipient_id uuid not null references auth.users(id) on delete restrict,
  reminder_stage text not null check (reminder_stage in ('first_reminder', 'manager_escalation')),
  notification_id uuid references public.farm_notifications(id) on delete set null,
  sent_at timestamptz not null default now(),
  foreign key (farm_id, expectation_id)
    references public.daily_record_monitoring_expectations(farm_id, id) on delete cascade,
  unique (expectation_id, recipient_id, reminder_stage),
  unique (farm_id, id)
);

create index daily_record_monitoring_reminders_recipient_idx
  on public.daily_record_monitoring_reminders (farm_id, recipient_id, sent_at desc);
create index daily_record_monitoring_reminders_expectation_idx
  on public.daily_record_monitoring_reminders (farm_id, expectation_id, reminder_stage);

alter table public.daily_record_monitoring_reminders enable row level security;
revoke all on public.daily_record_monitoring_reminders from public, anon, authenticated;
grant select on public.daily_record_monitoring_reminders to authenticated;

create policy daily_record_monitoring_reminders_read
  on public.daily_record_monitoring_reminders for select to authenticated
  using (
    public.is_farm_member(farm_id)
    and (
      recipient_id = (select auth.uid())
      or (
        public.has_farm_permission(farm_id, 'production.view')
        and exists (
          select 1
          from public.daily_record_monitoring_expectations expectation
          where expectation.farm_id = daily_record_monitoring_reminders.farm_id
            and expectation.id = daily_record_monitoring_reminders.expectation_id
            and public.has_farm_batch_access(expectation.farm_id, expectation.batch_id)
        )
      )
    )
  );

create trigger farm_daily_monitoring_settings_audit
after insert or update or delete on public.farm_daily_monitoring_settings
for each row execute function public.write_audit_event();
create trigger daily_record_monitoring_expectations_updated_at
before update on public.daily_record_monitoring_expectations
for each row execute function public.set_updated_at();
create trigger daily_record_monitoring_expectations_audit
after insert or update or delete on public.daily_record_monitoring_expectations
for each row execute function public.write_audit_event();
create trigger daily_record_monitoring_reminders_audit
after insert or update or delete on public.daily_record_monitoring_reminders
for each row execute function public.write_audit_event();

create function public.seed_farm_daily_monitoring_settings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.farm_daily_monitoring_settings (farm_id, effective_from)
  values (new.id, (timezone(new.timezone, now()))::date)
  on conflict (farm_id, effective_from) do nothing;
  return new;
end;
$$;

revoke all on function public.seed_farm_daily_monitoring_settings() from public, anon, authenticated;
create trigger farms_seed_daily_monitoring_settings
after insert on public.farms
for each row execute function public.seed_farm_daily_monitoring_settings();

insert into public.farm_daily_monitoring_settings (farm_id, effective_from)
select farm.id, (timezone(farm.timezone, now()))::date
from public.farms farm
on conflict (farm_id, effective_from) do nothing;

insert into public.daily_record_monitoring_cursors (
  farm_id, batch_id, next_expected_date
)
select batch.farm_id, batch.id, batch.date_placed
from public.batches batch
on conflict (farm_id, batch_id) do nothing;

create function public.seed_batch_daily_monitoring_cursor()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.daily_record_monitoring_cursors (
    farm_id, batch_id, next_expected_date
  ) values (new.farm_id, new.id, new.date_placed)
  on conflict (farm_id, batch_id) do nothing;
  return new;
end;
$$;

revoke all on function public.seed_batch_daily_monitoring_cursor() from public, anon, authenticated;
create trigger batches_seed_daily_monitoring_cursor
after insert on public.batches
for each row execute function public.seed_batch_daily_monitoring_cursor();

create function public.update_daily_monitoring_settings(
  p_farm_id uuid,
  p_deadline_local time,
  p_grace_period_minutes integer,
  p_escalation_local time
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  farm_timezone text;
  effective_date date;
  result jsonb;
begin
  if auth.uid() is null
    or not public.has_farm_role(p_farm_id, array['owner', 'manager']::public.farm_role[])
    or p_deadline_local is null
    or p_escalation_local is null
    or p_grace_period_minutes is null
    or p_grace_period_minutes not between 0 and 720 then
    raise exception 'Daily monitoring settings permission or value is invalid.' using errcode = '42501';
  end if;

  select farm.timezone into farm_timezone
  from public.farms farm
  where farm.id = p_farm_id and farm.lifecycle_status = 'active'
  for update;
  if farm_timezone is null then
    raise exception 'Active farm not found.' using errcode = 'P0002';
  end if;

  -- Settings changes take effect on the next farm-local day. Existing due_at
  -- values remain immutable snapshots for history and reliable reminders.
  effective_date := (timezone(farm_timezone, now()))::date + 1;
  insert into public.farm_daily_monitoring_settings (
    farm_id, effective_from, deadline_local, grace_period_minutes,
    escalation_local, created_by
  ) values (
    p_farm_id, effective_date, p_deadline_local, p_grace_period_minutes,
    p_escalation_local, auth.uid()
  )
  on conflict (farm_id, effective_from) do update set
    deadline_local = excluded.deadline_local,
    grace_period_minutes = excluded.grace_period_minutes,
    escalation_local = excluded.escalation_local,
    created_by = excluded.created_by;

  select jsonb_build_object(
    'effectiveFrom', setting.effective_from,
    'deadlineLocal', to_char(setting.deadline_local, 'HH24:MI'),
    'gracePeriodMinutes', setting.grace_period_minutes,
    'escalationLocal', to_char(setting.escalation_local, 'HH24:MI'),
    'timezone', farm_timezone
  ) into result
  from public.farm_daily_monitoring_settings setting
  where setting.farm_id = p_farm_id and setting.effective_from = effective_date;
  return result;
end;
$$;

revoke all on function public.update_daily_monitoring_settings(uuid, time, integer, time) from public, anon;
grant execute on function public.update_daily_monitoring_settings(uuid, time, integer, time) to authenticated;

create function public.get_daily_record_monitoring(
  p_farm_id uuid,
  p_days integer default 7
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  farm_timezone text;
  today_local date;
  result jsonb;
begin
  if auth.uid() is null or p_days is null or p_days not between 1 and 31
    or not public.has_farm_permission(p_farm_id, 'production.view') then
    raise exception 'Farm monitoring access denied.' using errcode = '42501';
  end if;

  select farm.timezone into farm_timezone
  from public.farms farm
  where farm.id = p_farm_id and farm.lifecycle_status = 'active';
  if farm_timezone is null then
    raise exception 'Active farm not found.' using errcode = 'P0002';
  end if;
  today_local := (timezone(farm_timezone, now()))::date;

  select jsonb_build_object(
    'timezone', farm_timezone,
    'today', today_local,
    'settings', (
      select jsonb_build_object(
        'effectiveFrom', setting.effective_from,
        'deadlineLocal', to_char(setting.deadline_local, 'HH24:MI'),
        'gracePeriodMinutes', setting.grace_period_minutes,
        'escalationLocal', to_char(setting.escalation_local, 'HH24:MI')
      )
      from public.farm_daily_monitoring_settings setting
      where setting.farm_id = p_farm_id
        and setting.effective_from <= today_local
      order by setting.effective_from desc limit 1
    ),
    'pendingSettings', (
      select jsonb_build_object(
        'effectiveFrom', setting.effective_from,
        'deadlineLocal', to_char(setting.deadline_local, 'HH24:MI'),
        'gracePeriodMinutes', setting.grace_period_minutes,
        'escalationLocal', to_char(setting.escalation_local, 'HH24:MI')
      )
      from public.farm_daily_monitoring_settings setting
      where setting.farm_id = p_farm_id and setting.effective_from > today_local
      order by setting.effective_from limit 1
    ),
    'items', coalesce((
      select jsonb_agg(item.row_data order by item.record_date desc, item.batch_code)
      from (
        select
          calendar.record_date,
          batch.batch_code,
          jsonb_build_object(
            'batchId', batch.id,
            'batchCode', batch.batch_code,
            'batchType', batch.batch_type,
            'house', batch.house,
            'recordDate', calendar.record_date,
            'status', case
              when record.id is not null then 'submitted'
              when expectation.status = 'overdue' then 'overdue'
              when expectation.status = 'not_applicable' then 'not_applicable'
              when batch.status = 'closed' and batch.updated_at >=
                ((calendar.record_date + setting.deadline_local
                  + make_interval(mins => setting.grace_period_minutes)) at time zone farm_timezone)
                then 'overdue'
              when batch.status = 'closed' then 'not_applicable'
              when now() >= ((calendar.record_date + setting.deadline_local
                + make_interval(mins => setting.grace_period_minutes)) at time zone farm_timezone)
                then 'overdue'
              else 'due'
            end,
            'dueAt', coalesce(expectation.due_at,
              (calendar.record_date + setting.deadline_local) at time zone farm_timezone),
            'overdueAt', coalesce(expectation.overdue_at,
              case when now() >= coalesce(expectation.first_reminder_at,
                ((calendar.record_date + setting.deadline_local
                  + make_interval(mins => setting.grace_period_minutes)) at time zone farm_timezone))
                then coalesce(expectation.first_reminder_at,
                  ((calendar.record_date + setting.deadline_local
                    + make_interval(mins => setting.grace_period_minutes)) at time zone farm_timezone))
                else null end),
            'firstReminderSent', exists (
              select 1 from public.daily_record_monitoring_reminders reminder
              where reminder.expectation_id = expectation.id
                and reminder.reminder_stage = 'first_reminder'
            ),
            'managerEscalationSent', exists (
              select 1 from public.daily_record_monitoring_reminders reminder
              where reminder.expectation_id = expectation.id
                and reminder.reminder_stage = 'manager_escalation'
            ),
            'assignedAttendants', coalesce((
              select jsonb_agg(jsonb_build_object(
                'userId', member.user_id,
                'name', coalesce(profile.full_name, 'Attendant')
              ) order by profile.full_name nulls last)
              from public.farm_batch_assignments assignment
              join public.farm_memberships member
                on member.farm_id = assignment.farm_id
               and member.user_id = assignment.user_id
               and member.role = 'attendant'
              left join public.profiles profile on profile.id = member.user_id
              where assignment.farm_id = batch.farm_id
                and assignment.batch_id = batch.id
                and assignment.revoked_at is null
                and (
                  member.user_id = auth.uid()
                  or public.has_farm_role(p_farm_id, array['owner', 'manager']::public.farm_role[])
                )
            ), '[]'::jsonb)
          ) as row_data
        from public.batches batch
        cross join lateral generate_series(
          greatest(today_local - (p_days - 1), batch.date_placed),
          least(today_local, case when batch.status = 'closed'
            then coalesce(batch.date_sold_out, batch.date_placed) else today_local end),
          interval '1 day'
        ) day_value
        cross join lateral (select day_value::date as record_date) calendar
        join public.farm_daily_monitoring_settings setting
          on setting.farm_id = batch.farm_id
         and setting.effective_from = (
           select max(effective.effective_from)
           from public.farm_daily_monitoring_settings effective
           where effective.farm_id = batch.farm_id
             and effective.effective_from <= calendar.record_date
         )
        left join public.daily_record_monitoring_expectations expectation
          on expectation.farm_id = batch.farm_id
         and expectation.batch_id = batch.id
         and expectation.record_date = calendar.record_date
        left join public.daily_records record
          on record.farm_id = batch.farm_id
         and record.batch_id = batch.id
         and record.record_date = calendar.record_date
        where batch.farm_id = p_farm_id
          and public.has_farm_batch_access(batch.farm_id, batch.id)
          and (batch.status = 'running' or calendar.record_date <= batch.date_sold_out)
      ) item
    ), '[]'::jsonb)
  ) into result;

  return result;
end;
$$;

revoke all on function public.get_daily_record_monitoring(uuid, integer) from public, anon;
grant execute on function public.get_daily_record_monitoring(uuid, integer) to authenticated;

create function public.resolve_daily_record_monitoring_expectation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  submission_time timestamptz;
begin
  submission_time := new.created_at;
  if tg_op = 'UPDATE'
    and (old.farm_id, old.batch_id, old.record_date)
      is distinct from (new.farm_id, new.batch_id, new.record_date) then
    submission_time := statement_timestamp();
  end if;

  update public.daily_record_monitoring_expectations expectation
  set status = 'submitted',
      resolved_at = coalesce(expectation.resolved_at, submission_time),
      resolved_record_id = new.id,
      overdue_at = coalesce(expectation.overdue_at,
        case when expectation.first_reminder_at <= submission_time
          then expectation.first_reminder_at else null end)
  where expectation.farm_id = new.farm_id
    and expectation.batch_id = new.batch_id
    and expectation.record_date = new.record_date
    and expectation.status <> 'not_applicable';
  return new;
end;
$$;

revoke all on function public.resolve_daily_record_monitoring_expectation() from public, anon, authenticated;
create trigger daily_records_resolve_monitoring_expectation
after insert or update on public.daily_records
for each row execute function public.resolve_daily_record_monitoring_expectation();

create function public.run_daily_record_monitoring(p_batch_limit integer default 200)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  batch_cursor record;
  overdue_row record;
  recipient record;
  farm_timezone text;
  local_today date;
  end_date date;
  config record;
  reminder_due timestamptz;
  escalation_due timestamptz;
  notif_id uuid;
  reminder_count integer := 0;
  generated_count integer := 0;
  cursor_date date;
  chunk_count integer;
  processed_count integer := 0;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Service role required.' using errcode = '42501';
  end if;
  if p_batch_limit is null or p_batch_limit not between 1 and 500 then
    raise exception 'Batch limit must be between 1 and 500.' using errcode = '22023';
  end if;

  insert into public.farm_daily_monitoring_settings (farm_id, effective_from)
  select farm.id, (timezone(farm.timezone, now()))::date
  from public.farms farm
  on conflict (farm_id, effective_from) do nothing;

  insert into public.daily_record_monitoring_cursors (farm_id, batch_id, next_expected_date)
  select batch.farm_id, batch.id, batch.date_placed
  from public.batches batch
  on conflict (farm_id, batch_id) do nothing;

  -- Catch up historical expected dates incrementally. No historical catch-up
  -- notifications are sent; only today and yesterday can generate reminders.
  for batch_cursor in
    select cursor_row.farm_id, cursor_row.batch_id, cursor_row.next_expected_date,
           batch.status, batch.date_sold_out, batch.updated_at,
           farm.lifecycle_status, farm.timezone
    from public.daily_record_monitoring_cursors cursor_row
    join public.batches batch
      on batch.farm_id = cursor_row.farm_id and batch.id = cursor_row.batch_id
    join public.farms farm on farm.id = batch.farm_id
    where not cursor_row.finished
    order by cursor_row.next_expected_date, cursor_row.farm_id, cursor_row.batch_id
    limit p_batch_limit
    for update of cursor_row skip locked
  loop
    farm_timezone := batch_cursor.timezone;
    local_today := (timezone(farm_timezone, now()))::date;
    if batch_cursor.lifecycle_status <> 'active' then
      update public.daily_record_monitoring_cursors
      set next_expected_date = local_today + 1, updated_at = now()
      where farm_id = batch_cursor.farm_id and batch_id = batch_cursor.batch_id;
      continue;
    end if;

    end_date := case when batch_cursor.status = 'closed'
      then batch_cursor.date_sold_out else local_today end;
    cursor_date := batch_cursor.next_expected_date;
    chunk_count := 0;
    while cursor_date <= end_date
      and processed_count < p_batch_limit
      and chunk_count < 14 loop
      select setting.deadline_local, setting.grace_period_minutes,
             setting.escalation_local
      into config
      from public.farm_daily_monitoring_settings setting
      where setting.farm_id = batch_cursor.farm_id
        and setting.effective_from <= cursor_date
      order by setting.effective_from desc limit 1;

      if not found then
        cursor_date := cursor_date + 1;
        chunk_count := chunk_count + 1;
        processed_count := processed_count + 1;
        continue;
      end if;

      reminder_due := (cursor_date + config.deadline_local
        + make_interval(mins => config.grace_period_minutes)) at time zone farm_timezone;

      insert into public.daily_record_monitoring_expectations (
        farm_id, batch_id, record_date, due_at, first_reminder_at,
        escalation_at, status, overdue_at,
        resolved_at, resolved_record_id
      )
      select batch_cursor.farm_id, batch_cursor.batch_id, cursor_date,
        (cursor_date + config.deadline_local) at time zone farm_timezone,
        reminder_due,
        (cursor_date + 1 + config.escalation_local) at time zone farm_timezone,
        case
          when daily.id is not null then 'submitted'
          when batch_cursor.status = 'closed' and batch_cursor.updated_at >= reminder_due then 'overdue'
          when batch_cursor.status = 'closed' then 'not_applicable'
          when now() >= reminder_due then 'overdue'
          else 'due'
        end,
        case
          when daily.id is not null and daily.created_at >= reminder_due then reminder_due
          when batch_cursor.status = 'closed' and batch_cursor.updated_at >= reminder_due then reminder_due
          when batch_cursor.status = 'running' and now() >= reminder_due then reminder_due
          else null
        end,
        daily.created_at,
        daily.id
      from public.batches batch
      left join public.daily_records daily
        on daily.farm_id = batch.farm_id
       and daily.batch_id = batch.id
       and daily.record_date = cursor_date
      where batch.farm_id = batch_cursor.farm_id
        and batch.id = batch_cursor.batch_id
      on conflict (farm_id, batch_id, record_date) do nothing;

      cursor_date := cursor_date + 1;
      generated_count := generated_count + 1;
      processed_count := processed_count + 1;
      chunk_count := chunk_count + 1;
    end loop;

    update public.daily_record_monitoring_cursors
    set next_expected_date = cursor_date,
        finished = batch_cursor.status = 'closed' and cursor_date > end_date,
        updated_at = now()
    where farm_id = batch_cursor.farm_id and batch_id = batch_cursor.batch_id;

    exit when processed_count >= p_batch_limit;
  end loop;

  -- Resolve rows that may have been imported/backfilled or inserted before a
  -- monitoring cursor reached their date. Preserve the first overdue instant.
  update public.daily_record_monitoring_expectations expectation
  set status = 'submitted',
      resolved_at = daily.created_at,
      resolved_record_id = daily.id,
      overdue_at = coalesce(expectation.overdue_at,
        case when daily.created_at >= expectation.first_reminder_at
          then expectation.first_reminder_at else null end)
  from public.daily_records daily
  where expectation.farm_id = daily.farm_id
    and expectation.batch_id = daily.batch_id
    and expectation.record_date = daily.record_date
    and expectation.status <> 'not_applicable'
    and expectation.status <> 'submitted';

  update public.daily_record_monitoring_expectations expectation
  set status = 'not_applicable'
  from public.batches batch, public.farms farm
  where batch.farm_id = expectation.farm_id and batch.id = expectation.batch_id
    and farm.id = batch.farm_id
    and batch.status = 'closed'
    and farm.lifecycle_status = 'active'
    and expectation.status = 'due'
    and batch.updated_at < expectation.first_reminder_at;

  update public.daily_record_monitoring_expectations expectation
  set status = 'overdue',
      overdue_at = expectation.first_reminder_at
  from public.batches batch, public.farms farm
  where batch.farm_id = expectation.farm_id and batch.id = expectation.batch_id
    and farm.id = batch.farm_id
    and batch.status = 'running' and farm.lifecycle_status = 'active'
    and expectation.status = 'due'
    and now() >= expectation.first_reminder_at;

  update public.daily_record_monitoring_expectations expectation
  set status = 'overdue',
      overdue_at = coalesce(expectation.overdue_at, expectation.first_reminder_at)
  from public.batches batch, public.farms farm
  where batch.farm_id = expectation.farm_id and batch.id = expectation.batch_id
    and farm.id = batch.farm_id
    and batch.status = 'closed' and farm.lifecycle_status = 'active'
    and expectation.status = 'due'
    and batch.updated_at >= expectation.first_reminder_at;

  -- Lock a bounded set of active, overdue expectations. Recheck the record,
  -- farm, batch, and recipient authorization before each notification insert.
  for overdue_row in
    select expected.id, expected.farm_id, expected.batch_id,
           expected.record_date, expected.first_reminder_at,
           expected.escalation_at, batch.batch_code, farm.timezone
    from public.daily_record_monitoring_expectations expected
    join public.batches batch on batch.farm_id = expected.farm_id and batch.id = expected.batch_id
    join public.farms farm on farm.id = expected.farm_id
    where expected.status = 'overdue'
      and expected.record_date >= (timezone(farm.timezone, now()))::date - 1
      and batch.status = 'running'
      and farm.lifecycle_status = 'active'
      and not exists (
        select 1 from public.daily_records daily
        where daily.farm_id = expected.farm_id
          and daily.batch_id = expected.batch_id
          and daily.record_date = expected.record_date
      )
    order by expected.record_date, expected.due_at, expected.id
    limit p_batch_limit
    for update of expected skip locked
  loop
    select setting.deadline_local, setting.grace_period_minutes, setting.escalation_local
    into config
    from public.farm_daily_monitoring_settings setting
    where setting.farm_id = overdue_row.farm_id
      and setting.effective_from <= overdue_row.record_date
    order by setting.effective_from desc limit 1;
    reminder_due := overdue_row.first_reminder_at;
    escalation_due := overdue_row.escalation_at;

    if now() >= reminder_due and not exists (
      select 1 from public.daily_record_monitoring_reminders reminder
      where reminder.expectation_id = overdue_row.id
        and reminder.reminder_stage = 'first_reminder'
    ) and not exists (
      select 1 from public.daily_records daily
      where daily.farm_id = overdue_row.farm_id
        and daily.batch_id = overdue_row.batch_id
        and daily.record_date = overdue_row.record_date
    ) then
      if exists (
        select 1
        from public.farm_batch_assignments assignment
        join public.farm_memberships member
          on member.farm_id = assignment.farm_id
         and member.user_id = assignment.user_id
         and member.role = 'attendant'
        where assignment.farm_id = overdue_row.farm_id
          and assignment.batch_id = overdue_row.batch_id
          and assignment.revoked_at is null
      ) then
        for recipient in
          select distinct member.user_id
          from public.farm_batch_assignments assignment
          join public.farm_memberships member
            on member.farm_id = assignment.farm_id
           and member.user_id = assignment.user_id
           and member.role = 'attendant'
          where assignment.farm_id = overdue_row.farm_id
            and assignment.batch_id = overdue_row.batch_id
            and assignment.revoked_at is null
        loop
          if exists (
            select 1 from public.farms farm
            join public.batches batch on batch.farm_id = farm.id
            where farm.id = overdue_row.farm_id and farm.lifecycle_status = 'active'
              and batch.id = overdue_row.batch_id and batch.status = 'running'
          ) and not exists (
            select 1 from public.daily_records daily
            where daily.farm_id = overdue_row.farm_id
              and daily.batch_id = overdue_row.batch_id
              and daily.record_date = overdue_row.record_date
          ) and exists (
            select 1 from public.farm_batch_assignments assignment
            join public.farm_memberships member
              on member.farm_id = assignment.farm_id
             and member.user_id = assignment.user_id and member.role = 'attendant'
            where assignment.farm_id = overdue_row.farm_id
              and assignment.batch_id = overdue_row.batch_id
              and assignment.user_id = recipient.user_id
              and assignment.revoked_at is null
          ) then
            insert into public.farm_notifications (
              farm_id, recipient_id, actor_id, event_key, notification_type,
              title, message, href
            ) values (
              overdue_row.farm_id, recipient.user_id, null,
              'daily-monitor:' || overdue_row.id::text || ':first', 'daily',
              'Daily record overdue',
              'Batch ' || overdue_row.batch_code || ' is missing its daily record for ' || overdue_row.record_date::text || '.',
              '/app?tab=daily'
            ) on conflict (farm_id, recipient_id, event_key) do nothing;
            select notification.id into notif_id from public.farm_notifications notification
            where notification.farm_id = overdue_row.farm_id
              and notification.recipient_id = recipient.user_id
              and notification.event_key = 'daily-monitor:' || overdue_row.id::text || ':first';
            insert into public.daily_record_monitoring_reminders (
              farm_id, expectation_id, recipient_id, reminder_stage, notification_id
            ) values (
              overdue_row.farm_id, overdue_row.id, recipient.user_id, 'first_reminder', notif_id
            ) on conflict (expectation_id, recipient_id, reminder_stage) do nothing;
            reminder_count := reminder_count + 1;
          end if;
        end loop;
      else
        for recipient in
          select distinct member.user_id
          from public.farm_memberships member
          join public.farm_role_permissions permission
            on permission.role = member.role
           and permission.permission_key = 'production.view'
          where member.farm_id = overdue_row.farm_id and member.role = 'manager'
        loop
          if exists (
            select 1 from public.farms farm
            join public.batches batch on batch.farm_id = farm.id
            where farm.id = overdue_row.farm_id and farm.lifecycle_status = 'active'
              and batch.id = overdue_row.batch_id and batch.status = 'running'
          ) and not exists (
            select 1 from public.daily_records daily
            where daily.farm_id = overdue_row.farm_id
              and daily.batch_id = overdue_row.batch_id
              and daily.record_date = overdue_row.record_date
          ) and exists (
            select 1 from public.farm_memberships member
            join public.farm_role_permissions permission
              on permission.role = member.role
             and permission.permission_key = 'production.view'
            where member.farm_id = overdue_row.farm_id
              and member.user_id = recipient.user_id and member.role = 'manager'
          ) then
            insert into public.farm_notifications (
              farm_id, recipient_id, actor_id, event_key, notification_type,
              title, message, href
            ) values (
              overdue_row.farm_id, recipient.user_id, null,
              'daily-monitor:' || overdue_row.id::text || ':first', 'daily',
              'Unassigned daily record overdue',
              'No attendant is assigned to batch ' || overdue_row.batch_code || ', and its daily record for ' || overdue_row.record_date::text || ' is overdue.',
              '/app?tab=daily'
            ) on conflict (farm_id, recipient_id, event_key) do nothing;
            select notification.id into notif_id from public.farm_notifications notification
            where notification.farm_id = overdue_row.farm_id
              and notification.recipient_id = recipient.user_id
              and notification.event_key = 'daily-monitor:' || overdue_row.id::text || ':first';
            insert into public.daily_record_monitoring_reminders (
              farm_id, expectation_id, recipient_id, reminder_stage, notification_id
            ) values (
              overdue_row.farm_id, overdue_row.id, recipient.user_id, 'first_reminder', notif_id
            ) on conflict (expectation_id, recipient_id, reminder_stage) do nothing;
            reminder_count := reminder_count + 1;
          end if;
        end loop;
      end if;
    end if;

    if overdue_row.record_date < (timezone(overdue_row.timezone, now()))::date
      and now() >= escalation_due
      and not exists (
        select 1 from public.daily_record_monitoring_reminders reminder
        where reminder.expectation_id = overdue_row.id
          and reminder.reminder_stage = 'manager_escalation'
      ) and not exists (
        select 1 from public.daily_records daily
        where daily.farm_id = overdue_row.farm_id
          and daily.batch_id = overdue_row.batch_id
          and daily.record_date = overdue_row.record_date
      ) then
      for recipient in
        select distinct member.user_id
        from public.farm_memberships member
        join public.farm_role_permissions permission
          on permission.role = member.role
         and permission.permission_key = 'production.view'
        where member.farm_id = overdue_row.farm_id and member.role = 'manager'
      loop
        if exists (
          select 1 from public.farms farm
          join public.batches batch on batch.farm_id = farm.id
          where farm.id = overdue_row.farm_id and farm.lifecycle_status = 'active'
            and batch.id = overdue_row.batch_id and batch.status = 'running'
        ) and not exists (
          select 1 from public.daily_records daily
          where daily.farm_id = overdue_row.farm_id
            and daily.batch_id = overdue_row.batch_id
            and daily.record_date = overdue_row.record_date
        ) and exists (
          select 1 from public.farm_memberships member
          join public.farm_role_permissions permission
            on permission.role = member.role
           and permission.permission_key = 'production.view'
          where member.farm_id = overdue_row.farm_id
            and member.user_id = recipient.user_id and member.role = 'manager'
        ) then
          insert into public.farm_notifications (
            farm_id, recipient_id, actor_id, event_key, notification_type,
            title, message, href
          ) values (
            overdue_row.farm_id, recipient.user_id, null,
            'daily-monitor:' || overdue_row.id::text || ':manager', 'daily',
            'Daily record needs attention',
            'Batch ' || overdue_row.batch_code || ' still has no daily record for ' || overdue_row.record_date::text || '.',
            '/app?tab=daily'
          ) on conflict (farm_id, recipient_id, event_key) do nothing;
          select notification.id into notif_id from public.farm_notifications notification
          where notification.farm_id = overdue_row.farm_id
            and notification.recipient_id = recipient.user_id
            and notification.event_key = 'daily-monitor:' || overdue_row.id::text || ':manager';
          insert into public.daily_record_monitoring_reminders (
            farm_id, expectation_id, recipient_id, reminder_stage, notification_id
          ) values (
            overdue_row.farm_id, overdue_row.id, recipient.user_id, 'manager_escalation', notif_id
          ) on conflict (expectation_id, recipient_id, reminder_stage) do nothing;
          reminder_count := reminder_count + 1;
        end if;
      end loop;
    end if;
  end loop;

  return jsonb_build_object(
    'generatedExpectations', generated_count,
    'remindersCreated', reminder_count
  );
end;
$$;

revoke all on function public.run_daily_record_monitoring(integer) from public, anon, authenticated;
grant execute on function public.run_daily_record_monitoring(integer) to service_role;

notify pgrst, 'reload schema';
