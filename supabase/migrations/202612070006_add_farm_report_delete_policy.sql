create policy farm_reports_delete on public.farm_reports for delete to authenticated
  using (public.has_farm_permission(farm_id, 'dashboard.view'));
