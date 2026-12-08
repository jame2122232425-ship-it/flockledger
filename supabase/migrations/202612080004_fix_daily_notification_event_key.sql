create or replace function public.send_daily_record_monitoring_notification(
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
  v_event_key text;
begin
  if p_reminder_stage not in ('deadline_notice', 'grace_warning') then
    raise exception 'Unsupported daily reminder stage.' using errcode = '22023';
  end if;

  v_event_key := 'daily-monitor:' || p_expectation_id::text || ':' || p_reminder_stage;

  insert into public.farm_notifications (
    farm_id, recipient_id, actor_id, event_key, notification_type,
    title, message, href, details
  ) values (
    p_farm_id, p_recipient_id, null,
    v_event_key,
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
      and notification.event_key = v_event_key;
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
