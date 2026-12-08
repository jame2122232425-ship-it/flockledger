insert into public.permission_catalog (permission_key, category, description)
values ('reports.manage', 'reports', 'Generate, schedule, and delete farm reports.')
on conflict (permission_key) do nothing;

insert into public.farm_role_permissions (role, permission_key)
values
  ('owner', 'reports.manage'),
  ('manager', 'reports.manage')
on conflict do nothing;

drop policy if exists farm_reports_select on public.farm_reports;
create policy farm_reports_select on public.farm_reports for select to authenticated
  using (public.has_farm_permission(farm_id, 'reports.view'));

drop policy if exists farm_reports_insert on public.farm_reports;
create policy farm_reports_insert on public.farm_reports for insert to authenticated
  with check (public.has_farm_permission(farm_id, 'reports.manage'));

drop policy if exists farm_reports_delete on public.farm_reports;
create policy farm_reports_delete on public.farm_reports for delete to authenticated
  using (public.has_farm_permission(farm_id, 'reports.manage'));

drop policy if exists farm_report_schedules_select on public.farm_report_schedules;
create policy farm_report_schedules_select on public.farm_report_schedules for select to authenticated
  using (public.has_farm_permission(farm_id, 'reports.view'));

drop policy if exists farm_report_schedules_modify on public.farm_report_schedules;
create policy farm_report_schedules_modify on public.farm_report_schedules for all to authenticated
  using (public.has_farm_permission(farm_id, 'reports.manage'))
  with check (public.has_farm_permission(farm_id, 'reports.manage'));

do $$
declare
  v_function_oid oid;
  v_definition text;
  v_updated_count integer := 0;
begin
  for v_function_oid in
    select p.oid
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = any(array[
        'get_farm_executive_report',
        'get_batch_performance_report',
        'get_daily_operations_report',
        'get_growth_flock_performance_report',
        'get_feed_inventory_report',
        'get_poultry_health_report',
        'get_financial_performance_report',
        'get_employee_activity_report'
      ])
  loop
    v_definition := pg_catalog.pg_get_functiondef(v_function_oid);
    if position($permission$'dashboard.view'$permission$ in v_definition) = 0 then
      raise exception 'Expected dashboard permission check missing from report RPC %.',
        v_function_oid::regprocedure;
    end if;
    execute replace(
      v_definition,
      $old$'dashboard.view'$old$,
      $new$'reports.view'$new$
    );
    v_updated_count := v_updated_count + 1;
  end loop;

  if v_updated_count <> 8 then
    raise exception 'Expected to update 8 report RPCs, updated %.', v_updated_count;
  end if;
end;
$$;

do $$
declare
  v_function_oid oid;
  v_definition text;
begin
  select p.oid
    into v_function_oid
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'generate_scheduled_farm_report';

  if v_function_oid is null then
    raise exception 'Scheduled farm report RPC was not found.';
  end if;

  v_definition := pg_catalog.pg_get_functiondef(v_function_oid);
  if position($permission$'dashboard.view'$permission$ in v_definition) = 0 then
    raise exception 'Expected dashboard permission check missing from scheduled farm report RPC.';
  end if;
  execute replace(
    v_definition,
    $old$'dashboard.view'$old$,
    $new$'reports.manage'$new$
  );
end;
$$;

notify pgrst, 'reload schema';
