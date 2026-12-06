-- Feature 06: Employee Activity Report RPC
-- Provides staff performance metrics for the employee_activity report category.
-- Aggregates labour records (attendance, payroll) per worker for a given period.

create or replace function public.get_employee_activity_report(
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
  v_total_workers integer;
  v_attendance_records integer;
  v_total_hours_worked numeric;
  v_total_payroll_kes numeric;
  v_payroll_records integer;
begin
  if not public.has_farm_permission(p_farm_id, 'dashboard.view') then
    raise exception 'Access denied.' using errcode = '42501';
  end if;

  -- Count distinct workers with attendance records in period
  select count(distinct worker_name)
  into v_total_workers
  from public.labour_records
  where farm_id = p_farm_id
    and record_type = 'attendance'
    and record_date between p_period_start and p_period_end;

  -- Count attendance records
  select count(*)
  into v_attendance_records
  from public.labour_records
  where farm_id = p_farm_id
    and record_type = 'attendance'
    and record_date between p_period_start and p_period_end;

  -- Total hours worked
  select coalesce(sum(hours_worked)::numeric, 0)
  into v_total_hours_worked
  from public.labour_records
  where farm_id = p_farm_id
    and record_type = 'attendance'
    and record_date between p_period_start and p_period_end;

  -- Count payroll records
  select count(*)
  into v_payroll_records
  from public.labour_records
  where farm_id = p_farm_id
    and record_type = 'payroll'
    and record_date between p_period_start and p_period_end;

  -- Total payroll amount
  select coalesce(sum(amount_kes)::numeric, 0)
  into v_total_payroll_kes
  from public.labour_records
  where farm_id = p_farm_id
    and record_type = 'payroll'
    and record_date between p_period_start and p_period_end;

  return jsonb_build_object(
    'farm_id', p_farm_id,
    'reporting_period_start', p_period_start,
    'reporting_period_end', p_period_end,
    'total_workers', v_total_workers,
    'attendance_records', v_attendance_records,
    'total_hours_worked', v_total_hours_worked,
    'average_hours_per_worker', case when v_total_workers > 0
      then round(v_total_hours_worked / v_total_workers, 2)
      else 0 end,
    'payroll_records', v_payroll_records,
    'total_payroll_kes', v_total_payroll_kes,
    'workers', coalesce((
      select jsonb_agg(jsonb_build_object(
        'worker_name', lr.worker_name,
        'attendance_records', lr.att_count,
        'total_hours_worked', lr.total_hours,
        'average_hours_per_day', case when lr.att_count > 0
          then round(lr.total_hours / lr.att_count, 2)
          else 0 end,
        'payroll_amount_kes', coalesce(lr.total_payroll, 0)
      ) order by lr.total_hours desc)
      from (
        select worker_name,
          count(*) filter (where record_type = 'attendance') as att_count,
          coalesce(sum(hours_worked)::numeric, 0) as total_hours,
          coalesce(sum(amount_kes)::numeric, 0) as total_payroll
        from public.labour_records
        where farm_id = p_farm_id
          and record_date between p_period_start and p_period_end
        group by worker_name
      ) lr
    ), '[]'::jsonb),
    'data_completeness', case when v_total_workers > 0 then 'complete' else 'partially_complete' end,
    'generated_at', now()
  );
end;
$$;

notify pgrst, 'reload schema';
