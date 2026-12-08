\set ON_ERROR_STOP on

begin;

create temp table daily_monitoring_assertions (name text primary key) on commit drop;
grant all on daily_monitoring_assertions to authenticated;

create function pg_temp.assert_true(p_ok boolean, p_name text)
returns void
language plpgsql
as $$
begin
  if p_ok is distinct from true then
    raise exception 'ASSERTION FAILED: %', p_name;
  end if;
  insert into daily_monitoring_assertions(name) values (p_name);
end;
$$;

insert into auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data
) values
  ('30000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'monitor-owner-a@example.invalid', 'test-only', now(), '{}'::jsonb, '{"full_name":"Owner A"}'::jsonb),
  ('30000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'monitor-manager-a@example.invalid', 'test-only', now(), '{}'::jsonb, '{"full_name":"Manager A"}'::jsonb),
  ('30000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'monitor-attendant-a@example.invalid', 'test-only', now(), '{}'::jsonb, '{"full_name":"Attendant A"}'::jsonb),
  ('30000000-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'monitor-attendant-b@example.invalid', 'test-only', now(), '{}'::jsonb, '{"full_name":"Attendant B"}'::jsonb),
  ('30000000-0000-4000-8000-000000000005', 'authenticated', 'authenticated', 'monitor-owner-b@example.invalid', 'test-only', now(), '{}'::jsonb, '{"full_name":"Owner B"}'::jsonb),
  ('30000000-0000-4000-8000-000000000006', 'authenticated', 'authenticated', 'monitor-attendant-c@example.invalid', 'test-only', now(), '{}'::jsonb, '{"full_name":"Attendant C"}'::jsonb),
  ('30000000-0000-4000-8000-000000000007', 'authenticated', 'authenticated', 'monitor-attendant-unassigned@example.invalid', 'test-only', now(), '{}'::jsonb, '{"full_name":"Unassigned Attendant"}'::jsonb);

insert into public.farms (id, name, timezone, created_by)
values
  ('31000000-0000-4000-8000-000000000001', 'Monitoring Farm A', 'America/Los_Angeles', '30000000-0000-4000-8000-000000000001'),
  ('31000000-0000-4000-8000-000000000002', 'Monitoring Farm B', 'Pacific/Kiritimati', '30000000-0000-4000-8000-000000000005');

insert into public.farm_memberships (farm_id, user_id, role) values
  ('31000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001', 'owner'),
  ('31000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000002', 'manager'),
  ('31000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000003', 'attendant'),
  ('31000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000004', 'attendant'),
  ('31000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000006', 'attendant'),
  ('31000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000007', 'attendant'),
  ('31000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000005', 'owner');

insert into public.batches (
  id, farm_id, batch_code, batch_type, date_placed, chicks_received, created_by
) values
  ('32000000-0000-4000-8000-000000000001', '31000000-0000-4000-8000-000000000001', 'MON-A-ASSIGNED', 'Broiler', timezone('America/Los_Angeles', now())::date - 1, 100, '30000000-0000-4000-8000-000000000001'),
  ('32000000-0000-4000-8000-000000000002', '31000000-0000-4000-8000-000000000001', 'MON-A-UNASSIGNED', 'Kienyeji', timezone('America/Los_Angeles', now())::date, 80, '30000000-0000-4000-8000-000000000001'),
  ('32000000-0000-4000-8000-000000000003', '31000000-0000-4000-8000-000000000001', 'MON-A-SUBMITTED', 'Broiler', timezone('America/Los_Angeles', now())::date, 90, '30000000-0000-4000-8000-000000000001'),
  ('32000000-0000-4000-8000-000000000004', '31000000-0000-4000-8000-000000000001', 'MON-A-CLOSED', 'Broiler', timezone('America/Los_Angeles', now())::date, 70, '30000000-0000-4000-8000-000000000001'),
  ('32000000-0000-4000-8000-000000000005', '31000000-0000-4000-8000-000000000002', 'MON-B-ISOLATED', 'Broiler', timezone('Pacific/Kiritimati', now())::date, 50, '30000000-0000-4000-8000-000000000005'),
  ('32000000-0000-4000-8000-000000000006', '31000000-0000-4000-8000-000000000001', 'MON-A-REASSIGNED', 'Broiler', timezone('America/Los_Angeles', now())::date, 60, '30000000-0000-4000-8000-000000000001');

insert into public.farm_batch_assignments (farm_id, batch_id, user_id, assigned_by) values
  ('31000000-0000-4000-8000-000000000001', '32000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000001'),
  ('31000000-0000-4000-8000-000000000001', '32000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000004', '30000000-0000-4000-8000-000000000001'),
  ('31000000-0000-4000-8000-000000000001', '32000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000001'),
  ('31000000-0000-4000-8000-000000000001', '32000000-0000-4000-8000-000000000006', '30000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000001');

update public.farm_batch_assignments
set revoked_by = '30000000-0000-4000-8000-000000000001', revoked_at = now()
where farm_id = '31000000-0000-4000-8000-000000000001'
  and batch_id = '32000000-0000-4000-8000-000000000006'
  and user_id = '30000000-0000-4000-8000-000000000003'
  and revoked_at is null;
insert into public.farm_batch_assignments (farm_id, batch_id, user_id, assigned_by)
values ('31000000-0000-4000-8000-000000000001', '32000000-0000-4000-8000-000000000006',
        '30000000-0000-4000-8000-000000000006', '30000000-0000-4000-8000-000000000001');

select pg_temp.assert_true(
  (select deadline_local = time '18:00' and grace_period_minutes = 60
          and escalation_local = time '09:00'
   from public.farm_daily_monitoring_settings
   where farm_id = '31000000-0000-4000-8000-000000000001'
     and effective_from = timezone('America/Los_Angeles', now())::date),
  'new farms receive documented default monitoring settings'
);
select pg_temp.assert_true(
  (timestamp '2026-03-08 18:00:00' at time zone 'America/Los_Angeles')
      = timestamptz '2026-03-09 01:00:00+00'
  and (timestamp '2026-11-01 18:00:00' at time zone 'America/Los_Angeles')
      = timestamptz '2026-11-02 02:00:00+00',
  'farm-local deadline conversion respects spring and fall DST offsets'
);
select pg_temp.assert_true(
  ((date '2026-04-20' + time '18:00') at time zone 'America/Los_Angeles') + interval '60 minutes'
    = ((date '2026-04-20' + time '19:00') at time zone 'America/Los_Angeles'),
  '18:00 deadline plus 60-minute grace produces a 19:00 first reminder'
);

insert into public.farm_daily_monitoring_settings (farm_id, effective_from)
values (
  '31000000-0000-4000-8000-000000000001',
  timezone('America/Los_Angeles', now())::date - 1
);

update public.farm_daily_monitoring_settings
set deadline_local = greatest(
      time '00:00', timezone('America/Los_Angeles', now())::time - interval '1 hour'
    ), grace_period_minutes = 0, escalation_local = time '00:00'
where farm_id = '31000000-0000-4000-8000-000000000001'
  and effective_from = timezone('America/Los_Angeles', now())::date;
update public.farm_daily_monitoring_settings
set deadline_local = greatest(
      time '00:00', timezone('Pacific/Kiritimati', now())::time - interval '1 hour'
    ), grace_period_minutes = 0, escalation_local = time '00:00'
where farm_id = '31000000-0000-4000-8000-000000000002'
  and effective_from = timezone('Pacific/Kiritimati', now())::date;

insert into public.daily_records (farm_id, batch_id, record_date, created_by)
values (
  '31000000-0000-4000-8000-000000000001',
  '32000000-0000-4000-8000-000000000003',
  timezone('America/Los_Angeles', now())::date,
  '30000000-0000-4000-8000-000000000003'
);

insert into public.daily_record_monitoring_expectations (
  farm_id, batch_id, record_date, due_at, first_reminder_at, escalation_at,
  status, overdue_at
) values (
  '31000000-0000-4000-8000-000000000001',
  '32000000-0000-4000-8000-000000000001',
  timezone('America/Los_Angeles', now())::date - 1,
  now() - interval '2 days', now() - interval '1 day', now() - interval '1 day',
  'overdue', now() - interval '1 day'
), (
  '31000000-0000-4000-8000-000000000001',
  '32000000-0000-4000-8000-000000000004',
  timezone('America/Los_Angeles', now())::date,
  now() + interval '2 hours', now() + interval '3 hours', now() + interval '1 day',
  'due', null
);

update public.batches
set status = 'closed', date_sold_out = timezone('America/Los_Angeles', now())::date
where id = '32000000-0000-4000-8000-000000000004';

select pg_temp.assert_true(
  not has_function_privilege('anon', 'public.run_daily_record_monitoring(integer)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.run_daily_record_monitoring(integer)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.run_daily_record_monitoring(integer)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.run_daily_record_deadline_notifications(integer)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.run_daily_record_deadline_notifications(integer)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.run_daily_record_deadline_notifications(integer)', 'EXECUTE'),
  'scheduled runner execution is service-role only'
);
select pg_temp.assert_true(
  not has_function_privilege('authenticated', 'private.run_daily_record_notification_jobs()', 'EXECUTE')
  and (select count(*) = 1 from cron.job
       where jobname = 'daily-record-notification-monitoring'
         and schedule = '* * * * *' and active),
  'private database cron job is active with a one-minute schedule'
);

set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', '30000000-0000-4000-8000-000000000003', true);
do $$
declare
  result jsonb;
  rejected boolean := false;
begin
  result := public.get_daily_record_monitoring('31000000-0000-4000-8000-000000000001', 7);
  perform pg_temp.assert_true(
    (select count(*) = 2 from jsonb_array_elements(result->'items') item
      where item->>'batchId' = '32000000-0000-4000-8000-000000000001'),
    'assigned attendant sees only their assigned batch dates'
  );
  begin
    perform public.update_daily_monitoring_settings(
      '31000000-0000-4000-8000-000000000001', time '17:00', 30, time '08:00'
    );
  exception when insufficient_privilege then
    rejected := true;
  end;
  perform pg_temp.assert_true(rejected, 'attendant cannot change farm monitoring settings');
end;
$$;

select set_config('request.jwt.claim.sub', '30000000-0000-4000-8000-000000000002', true);
do $$
declare
  result jsonb;
  current_deadline time;
begin
  select deadline_local into current_deadline
  from public.farm_daily_monitoring_settings
  where farm_id = '31000000-0000-4000-8000-000000000001'
    and effective_from = timezone('America/Los_Angeles', now())::date;
  result := public.update_daily_monitoring_settings(
    '31000000-0000-4000-8000-000000000001', time '17:30', 30, time '08:30'
  );
  perform pg_temp.assert_true(
    result->>'effectiveFrom' = (timezone('America/Los_Angeles', now())::date + 1)::text
      and (select deadline_local = current_deadline
           from public.farm_daily_monitoring_settings
           where farm_id = '31000000-0000-4000-8000-000000000001'
             and effective_from = timezone('America/Los_Angeles', now())::date)
      and (select deadline_local = time '17:30' and grace_period_minutes = 30
                    and escalation_local = time '08:30'
           from public.farm_daily_monitoring_settings
           where farm_id = '31000000-0000-4000-8000-000000000001'
             and effective_from = timezone('America/Los_Angeles', now())::date + 1),
    'manager schedule changes apply next farm-local day and preserve today settings'
  );
end;
$$;

select set_config('request.jwt.claim.sub', '30000000-0000-4000-8000-000000000007', true);
do $$
declare
  result jsonb;
begin
  result := public.get_daily_record_monitoring('31000000-0000-4000-8000-000000000001', 7);
  perform pg_temp.assert_true(jsonb_array_length(result->'items') = 0,
    'unassigned attendant sees no batch monitoring rows');
end;
$$;

select set_config('request.jwt.claim.sub', '30000000-0000-4000-8000-000000000005', true);
do $$
declare
  rejected boolean := false;
begin
  begin
    perform public.get_daily_record_monitoring('31000000-0000-4000-8000-000000000001', 7);
  exception when insufficient_privilege then
    rejected := true;
  end;
  perform pg_temp.assert_true(rejected, 'unrelated farm owner cannot read another farm monitoring data');
end;
$$;
reset role;

update public.farms
set lifecycle_status = 'suspended'
where id = '31000000-0000-4000-8000-000000000002';

select set_config('request.jwt.claim.role', 'service_role', true);
set local role service_role;
select public.run_daily_record_monitoring(200);
select public.run_daily_record_deadline_notifications(200);
select public.run_daily_record_monitoring(200);
select public.run_daily_record_deadline_notifications(200);
reset role;

select pg_temp.assert_true(
  not exists (
    select 1 from public.daily_record_monitoring_expectations
    where farm_id = '31000000-0000-4000-8000-000000000002'
  ) and not exists (
    select 1 from public.daily_record_monitoring_reminders
    where farm_id = '31000000-0000-4000-8000-000000000002'
  ),
  'suspended farms generate no expectations or reminders'
);

select pg_temp.assert_true(
  (select count(*) = 2 from public.daily_record_monitoring_reminders
   where expectation_id = (select id from public.daily_record_monitoring_expectations
     where farm_id = '31000000-0000-4000-8000-000000000001'
       and batch_id = '32000000-0000-4000-8000-000000000001'
       and record_date = timezone('America/Los_Angeles', now())::date)
     and reminder_stage = 'first_reminder'),
  'all assigned attendants receive one first reminder'
);
select pg_temp.assert_true(
  (select count(*) = 1 from public.daily_record_monitoring_reminders
   where expectation_id = (select id from public.daily_record_monitoring_expectations
     where farm_id = '31000000-0000-4000-8000-000000000001'
       and batch_id = '32000000-0000-4000-8000-000000000002'
       and record_date = timezone('America/Los_Angeles', now())::date)
     and reminder_stage = 'first_reminder'
     and recipient_id = '30000000-0000-4000-8000-000000000002'),
  'unassigned batch first reminder falls back to authorized manager'
);
select pg_temp.assert_true(
  (select count(*) = 1 from public.daily_record_monitoring_reminders
   where expectation_id = (select id from public.daily_record_monitoring_expectations
     where farm_id = '31000000-0000-4000-8000-000000000001'
       and batch_id = '32000000-0000-4000-8000-000000000006'
       and record_date = timezone('America/Los_Angeles', now())::date)
     and reminder_stage = 'first_reminder'
     and recipient_id = '30000000-0000-4000-8000-000000000006')
   and not exists (
     select 1 from public.daily_record_monitoring_reminders reminder
     join public.daily_record_monitoring_expectations expectation on expectation.id = reminder.expectation_id
     where expectation.farm_id = '31000000-0000-4000-8000-000000000001'
       and expectation.batch_id = '32000000-0000-4000-8000-000000000006'
       and expectation.record_date = timezone('America/Los_Angeles', now())::date
       and reminder.reminder_stage = 'first_reminder'
       and reminder.recipient_id = '30000000-0000-4000-8000-000000000003'
   ),
  'only the currently assigned attendant receives a reminder after reassignment'
);
select pg_temp.assert_true(
  (select count(*) = 2 from public.daily_record_monitoring_reminders
   where expectation_id = (select id from public.daily_record_monitoring_expectations
     where farm_id = '31000000-0000-4000-8000-000000000001'
       and batch_id = '32000000-0000-4000-8000-000000000001'
       and record_date = timezone('America/Los_Angeles', now())::date)
     and reminder_stage = 'deadline_notice'),
  'deadline notice is sent to every currently assigned attendant'
);
select pg_temp.assert_true(
  (select count(*) = 1 from public.daily_record_monitoring_reminders
   where expectation_id = (select id from public.daily_record_monitoring_expectations
     where farm_id = '31000000-0000-4000-8000-000000000001'
       and batch_id = '32000000-0000-4000-8000-000000000002'
       and record_date = timezone('America/Los_Angeles', now())::date)
     and reminder_stage = 'deadline_notice'
     and recipient_id = '30000000-0000-4000-8000-000000000002'),
  'unassigned batch deadline notice falls back to its manager'
);

update public.farm_daily_monitoring_settings
set grace_period_minutes = 30
where farm_id = '31000000-0000-4000-8000-000000000001'
  and effective_from = timezone('America/Los_Angeles', now())::date;
update public.daily_record_monitoring_expectations
set due_at = now() - interval '27 minutes',
    first_reminder_at = now() + interval '3 minutes'
where farm_id = '31000000-0000-4000-8000-000000000001'
  and batch_id = '32000000-0000-4000-8000-000000000006'
  and record_date = timezone('America/Los_Angeles', now())::date;
select set_config('request.jwt.claim.role', 'service_role', true);
set local role service_role;
select public.run_daily_record_deadline_notifications(200);
reset role;
select pg_temp.assert_true(
  (select count(*) = 1 from public.daily_record_monitoring_reminders
   where expectation_id = (select id from public.daily_record_monitoring_expectations
     where farm_id = '31000000-0000-4000-8000-000000000001'
       and batch_id = '32000000-0000-4000-8000-000000000006'
       and record_date = timezone('America/Los_Angeles', now())::date)
     and reminder_stage = 'grace_warning'
     and recipient_id = '30000000-0000-4000-8000-000000000006'),
  'five-minute grace warning reaches the currently assigned attendant'
);

do $$
declare
  rejected boolean := false;
begin
  begin
    insert into public.daily_record_monitoring_expectations (
      farm_id, batch_id, record_date, due_at, first_reminder_at, escalation_at, status
    ) values (
      '31000000-0000-4000-8000-000000000001',
      '32000000-0000-4000-8000-000000000001',
      timezone('America/Los_Angeles', now())::date,
      now(), now() + interval '1 hour', now() + interval '1 day', 'due'
    );
  exception when unique_violation then
    rejected := true;
  end;
  perform pg_temp.assert_true(rejected, 'one expectation per farm, batch, and date is enforced');
end;
$$;

set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', '30000000-0000-4000-8000-000000000003', true);
do $$
begin
  update public.farm_notifications
  set read_at = now()
  where farm_id = '31000000-0000-4000-8000-000000000001'
    and recipient_id = '30000000-0000-4000-8000-000000000003'
    and event_key like 'daily-monitor:%';
  perform pg_temp.assert_true(
    (select status = 'overdue'
     from public.daily_record_monitoring_expectations
     where farm_id = '31000000-0000-4000-8000-000000000001'
       and batch_id = '32000000-0000-4000-8000-000000000001'
       and record_date = timezone('America/Los_Angeles', now())::date),
    'reading or dismissing a reminder does not resolve its expectation'
  );
end;
$$;
reset role;

select pg_temp.assert_true(
  (select count(*) = 1 from public.daily_record_monitoring_reminders
   where expectation_id = (select id from public.daily_record_monitoring_expectations
     where farm_id = '31000000-0000-4000-8000-000000000001'
       and batch_id = '32000000-0000-4000-8000-000000000001'
       and record_date = timezone('America/Los_Angeles', now())::date - 1)
     and reminder_stage = 'manager_escalation'),
  'next-day escalation is delivered to the authorized manager'
);
select pg_temp.assert_true(
  (select status = 'submitted' and resolved_record_id is not null
   from public.daily_record_monitoring_expectations
   where farm_id = '31000000-0000-4000-8000-000000000001'
     and batch_id = '32000000-0000-4000-8000-000000000003'
     and record_date = timezone('America/Los_Angeles', now())::date),
  'zero-value persisted daily record counts as submitted'
);
select pg_temp.assert_true(
  (select status = 'not_applicable' and not exists (
    select 1 from public.daily_record_monitoring_reminders reminder
    where reminder.expectation_id = expectation.id
  ) from public.daily_record_monitoring_expectations expectation
   where farm_id = '31000000-0000-4000-8000-000000000001'
     and batch_id = '32000000-0000-4000-8000-000000000004'
     and record_date = timezone('America/Los_Angeles', now())::date),
  'batch closed before deadline is not reminded'
);

update public.batches
set status = 'closed', date_sold_out = timezone('America/Los_Angeles', now())::date
where id = '32000000-0000-4000-8000-000000000002';
select set_config('request.jwt.claim.role', 'service_role', true);
set local role service_role;
select public.run_daily_record_monitoring(200);
reset role;
select pg_temp.assert_true(
  (select status = 'overdue' and overdue_at is not null
   from public.daily_record_monitoring_expectations
   where farm_id = '31000000-0000-4000-8000-000000000001'
     and batch_id = '32000000-0000-4000-8000-000000000002'
     and record_date = timezone('America/Los_Angeles', now())::date),
  'batch closed after deadline retains overdue status'
);

insert into public.daily_records (
  farm_id, batch_id, record_date, dead, culled, feed_given_kg, feed_left_kg,
  water_liters, created_by
) values (
  '31000000-0000-4000-8000-000000000001',
  '32000000-0000-4000-8000-000000000001',
  timezone('America/Los_Angeles', now())::date,
  0, 0, 0, 0, 0,
  '30000000-0000-4000-8000-000000000003'
);
update public.daily_records
set dead = 1
where farm_id = '31000000-0000-4000-8000-000000000001'
  and batch_id = '32000000-0000-4000-8000-000000000001'
  and record_date = timezone('America/Los_Angeles', now())::date;
select pg_temp.assert_true(
  (select status = 'submitted' and overdue_at is not null and resolved_record_id is not null
   from public.daily_record_monitoring_expectations
   where farm_id = '31000000-0000-4000-8000-000000000001'
     and batch_id = '32000000-0000-4000-8000-000000000001'
     and record_date = timezone('America/Los_Angeles', now())::date),
  'late daily record resolves expectation and preserves overdue history'
);
select pg_temp.assert_true(
  (select count(*) = 2 from public.daily_record_monitoring_reminders reminder
   join public.daily_record_monitoring_expectations expectation on expectation.id = reminder.expectation_id
   where expectation.farm_id = '31000000-0000-4000-8000-000000000001'
     and expectation.batch_id = '32000000-0000-4000-8000-000000000001'
     and expectation.record_date = timezone('America/Los_Angeles', now())::date
     and reminder.reminder_stage = 'first_reminder'),
  'late submission preserves reminder history'
);
select pg_temp.assert_true(
  (select count(*) = 2
   from public.farm_notifications notification
   join public.farm_memberships member
     on member.farm_id = notification.farm_id
    and member.user_id = notification.recipient_id
   where notification.farm_id = '31000000-0000-4000-8000-000000000001'
     and notification.event_key like 'daily-late:%'
     and member.role in ('owner', 'manager')
     and notification.details->>'batchCode' = 'MON-A-SUBMITTED'
     and notification.details->>'recordedByUserId' = '30000000-0000-4000-8000-000000000003'),
  'late daily record notifies farm owner and manager with recorder and batch details'
);
select pg_temp.assert_true(
  (select count(*) = 2 from public.daily_record_monitoring_reminders reminder
   join public.daily_record_monitoring_expectations expectation on expectation.id = reminder.expectation_id
   where expectation.farm_id = '31000000-0000-4000-8000-000000000001'
     and expectation.batch_id = '32000000-0000-4000-8000-000000000001'
     and expectation.record_date = timezone('America/Los_Angeles', now())::date
     and reminder.reminder_stage = 'first_reminder'),
  'editing an existing daily record does not create another reminder event'
);

insert into public.daily_records (
  farm_id, batch_id, record_date, dead, culled, feed_given_kg, feed_left_kg,
  water_liters, created_by
) values (
  '31000000-0000-4000-8000-000000000001',
  '32000000-0000-4000-8000-000000000001',
  timezone('America/Los_Angeles', now())::date - 1,
  0, 0, 0, 0, 0,
  '30000000-0000-4000-8000-000000000003'
);
select pg_temp.assert_true(
  (select status = 'submitted' and overdue_at is not null
          and resolved_at is not null and resolved_record_id is not null
   from public.daily_record_monitoring_expectations
   where farm_id = '31000000-0000-4000-8000-000000000001'
     and batch_id = '32000000-0000-4000-8000-000000000001'
     and record_date = timezone('America/Los_Angeles', now())::date - 1),
  'backdated record submission resolves the historical overdue expectation'
);

do $$
declare
  rejected boolean := false;
begin
  begin
    insert into public.daily_records (farm_id, batch_id, record_date, created_by)
    values (
      '31000000-0000-4000-8000-000000000001',
      '32000000-0000-4000-8000-000000000001',
      timezone('America/Los_Angeles', now())::date,
      '30000000-0000-4000-8000-000000000003'
    );
  exception when unique_violation then
    rejected := true;
  end;
  perform pg_temp.assert_true(rejected, 'existing daily record uniqueness remains enforced');
end;
$$;

set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', '30000000-0000-4000-8000-000000000003', true);
do $$
declare
  own_notifications integer;
  other_notifications integer;
begin
  select count(*) into own_notifications from public.farm_notifications
  where farm_id = '31000000-0000-4000-8000-000000000001'
    and event_key like 'daily-monitor:%'
    and recipient_id = '30000000-0000-4000-8000-000000000003';
  select count(*) into other_notifications from public.farm_notifications
  where farm_id = '31000000-0000-4000-8000-000000000001'
    and event_key like 'daily-monitor:%'
    and recipient_id = '30000000-0000-4000-8000-000000000004';
  perform pg_temp.assert_true(own_notifications = 2, 'attendant can read only their monitoring notifications');
  perform pg_temp.assert_true(other_notifications = 0, 'attendant cannot read another recipient monitoring notifications');
end;
$$;
reset role;

select count(*) as daily_monitoring_assertions_passed from daily_monitoring_assertions;
rollback;
