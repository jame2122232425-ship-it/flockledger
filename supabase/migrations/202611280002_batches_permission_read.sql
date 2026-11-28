drop policy if exists batches_member_read on public.batches;

create policy batches_permission_read on public.batches
for select to authenticated
using (public.has_farm_permission(farm_id, 'batches.view'));
