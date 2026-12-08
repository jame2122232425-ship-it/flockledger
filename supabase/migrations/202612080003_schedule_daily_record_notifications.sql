create extension if not exists pg_cron with schema pg_catalog;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated, service_role;

create function private.run_daily_record_notification_jobs()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('request.jwt.claim.role', 'service_role', true);
  perform public.run_daily_record_monitoring(200);
  perform public.run_daily_record_deadline_notifications(200);
end;
$$;

revoke all on function private.run_daily_record_notification_jobs()
  from public, anon, authenticated, service_role;

do $$
declare
  existing_job record;
begin
  for existing_job in
    select jobid from cron.job
    where jobname = 'daily-record-notification-monitoring'
  loop
    perform cron.unschedule(existing_job.jobid);
  end loop;

  perform cron.schedule(
    'daily-record-notification-monitoring',
    '* * * * *',
    'select private.run_daily_record_notification_jobs();'
  );
end;
$$;
