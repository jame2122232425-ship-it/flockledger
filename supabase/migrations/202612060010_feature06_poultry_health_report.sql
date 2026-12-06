-- Feature 06: Poultry Health Report RPC
-- Provides health incident data for the poultry_health report category.
-- Aggregates health incidents, treatments, and bird health trends.

create or replace function public.get_poultry_health_report(
  p_farm_id uuid,
  p_period_start date,
  p_period_end date
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_incident_count integer;
  v_high_severity_count integer;
  v_critical_count integer;
  v_resolved_count integer;
  v_open_count integer;
  v_total_birds_affected numeric;
begin
  if not public.has_farm_permission(p_farm_id, 'dashboard.view') then
    raise exception 'Access denied.' using errcode = '42501';
  end if;

  -- Count health incidents in period
  select count(*)
  into v_incident_count
  from public.health_incidents
  where farm_id = p_farm_id
    and incident_date between p_period_start and p_period_end;

  -- Count high severity incidents
  select count(*)
  into v_high_severity_count
  from public.health_incidents
  where farm_id = p_farm_id
    and incident_date between p_period_start and p_period_end
    and severity in ('high', 'critical');

  -- Count critical severity incidents
  select count(*)
  into v_critical_count
  from public.health_incidents
  where farm_id = p_farm_id
    and incident_date between p_period_start and p_period_end
    and severity = 'critical';

  -- Count resolved incidents
  select count(*)
  into v_resolved_count
  from public.health_incidents
  where farm_id = p_farm_id
    and incident_date between p_period_start and p_period_end
    and status in ('resolved', 'closed');

  -- Count open incidents
  select count(*)
  into v_open_count
  from public.health_incidents
  where farm_id = p_farm_id
    and incident_date between p_period_start and p_period_end
    and status = 'reported';

  -- Total birds affected
  select coalesce(sum(birds_affected)::numeric, 0)
  into v_total_birds_affected
  from public.health_incidents
  where farm_id = p_farm_id
    and incident_date between p_period_start and p_period_end;

  return jsonb_build_object(
    'farm_id', p_farm_id,
    'reporting_period_start', p_period_start,
    'reporting_period_end', p_period_end,
    'total_incidents', v_incident_count,
    'high_severity_incidents', v_high_severity_count,
    'critical_incidents', v_critical_count,
    'resolved_incidents', v_resolved_count,
    'open_incidents', v_open_count,
    'total_birds_affected', v_total_birds_affected,
    'resolution_rate_percent', case when v_incident_count > 0
      then round(((v_resolved_count::numeric / v_incident_count::numeric) * 100), 2)
      else 0 end,
    'incidents', coalesce((
      select jsonb_agg(jsonb_build_object(
        'incident_id', hi.id,
        'batch_id', hi.batch_id,
        'incident_date', hi.incident_date,
        'status', hi.status,
        'severity', hi.severity,
        'summary', hi.summary,
        'observed_signs', hi.observed_signs,
        'birds_affected', hi.birds_affected,
        'suspected_cause', hi.suspected_cause,
        'immediate_actions', hi.immediate_actions,
        'reported_at', hi.created_at,
        'resolved_at', hi.resolved_at
      ) order by hi.incident_date desc)
      from public.health_incidents hi
      where hi.farm_id = p_farm_id
        and hi.incident_date between p_period_start and p_period_end
    ), '[]'::jsonb),
    'data_completeness', case when v_incident_count > 0 then 'complete' else 'partially_complete' end,
    'generated_at', now()
  );
end;
$$;

notify pgrst, 'reload schema';
