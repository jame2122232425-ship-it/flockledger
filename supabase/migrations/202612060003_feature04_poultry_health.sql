-- Feature 04: Complete Poultry Health Management System

-- 1. Vaccination Programmes (Templates/Schedules)
create table public.vaccination_programmes (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references public.farms(id) on delete cascade,
  batch_id uuid,
  program_name text not null,
  vaccine_name text not null,
  target_age_days integer not null check (target_age_days >= 0),
  scheduled_date date,
  dose_route text,
  administered boolean not null default false,
  notes text,
  created_at timestamptz not null default now(),
  foreign key (farm_id, batch_id) references public.batches(farm_id, id) on delete restrict
);

create index if not exists vaccination_programmes_farm_idx on public.vaccination_programmes(farm_id);
create index if not exists vaccination_programmes_batch_idx on public.vaccination_programmes(farm_id, batch_id);

alter table public.vaccination_programmes enable row level security;
revoke all on public.vaccination_programmes from public, anon, authenticated;
grant select, insert, update, delete on public.vaccination_programmes to authenticated;

create policy vaccination_programmes_select on public.vaccination_programmes for select to authenticated
  using (public.has_farm_permission(farm_id, 'health.view'));
create policy vaccination_programmes_insert on public.vaccination_programmes for insert to authenticated
  with check (public.has_farm_permission(farm_id, 'health.manage'));
create policy vaccination_programmes_update on public.vaccination_programmes for update to authenticated
  using (public.has_farm_permission(farm_id, 'health.manage'))
  with check (public.has_farm_permission(farm_id, 'health.manage'));
create policy vaccination_programmes_delete on public.vaccination_programmes for delete to authenticated
  using (public.has_farm_permission(farm_id, 'health.manage'));


-- health_incidents already exists from the role/permission migrations. Extend
-- it in place so its farm-scoped batch FK, reporter constraints, and audit
-- trigger remain intact.
alter table public.health_incidents
  add column if not exists status text not null default 'reported'
    check (status in ('reported', 'investigating', 'resolved', 'closed')),
  add column if not exists severity text not null default 'moderate'
    check (severity in ('low', 'moderate', 'high', 'critical')),
  add column if not exists suspected_cause text,
  add column if not exists resolved_at timestamptz;

create unique index if not exists health_incidents_farm_id_id_unique
  on public.health_incidents(farm_id, id);
create index if not exists health_incidents_farm_idx on public.health_incidents(farm_id);
create index if not exists health_incidents_batch_idx on public.health_incidents(farm_id, batch_id);

alter table public.health_incidents enable row level security;
grant update (status, severity, resolved_at) on public.health_incidents to authenticated;
create policy health_incidents_authorized_update on public.health_incidents for update to authenticated
  using (public.has_farm_permission(farm_id, 'health.coordinate') or public.has_farm_permission(farm_id, 'health.manage'))
  with check (public.has_farm_permission(farm_id, 'health.coordinate') or public.has_farm_permission(farm_id, 'health.manage'));

create trigger health_incidents_update_audit
after update on public.health_incidents
for each row execute function public.write_audit_event();


-- 3. Clinical Treatments & Withdrawal Period Tracking
create table public.treatments (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references public.farms(id) on delete cascade,
  batch_id uuid,
  incident_id uuid,
  treatment_date date not null default current_date,
  disease_reason text not null,
  product_name text not null,
  inventory_item_id uuid,
  quantity_used numeric(12,2) check (quantity_used >= 0),
  unit text,
  dose_route text,
  duration_days integer not null default 1 check (duration_days >= 1),
  withdrawal_days integer not null default 0 check (withdrawal_days >= 0),
  earliest_sale_date date generated always as ((treatment_date + (duration_days + withdrawal_days) * interval '1 day')::date) stored,
  cost_kes numeric(12,2) not null default 0 check (cost_kes >= 0),
  given_by text,
  veterinarian_consulted boolean not null default false,
  remarks text,
  created_at timestamptz not null default now(),
  foreign key (farm_id, batch_id) references public.batches(farm_id, id) on delete restrict,
  foreign key (farm_id, incident_id) references public.health_incidents(farm_id, id) on delete set null (incident_id),
  foreign key (farm_id, inventory_item_id) references public.inventory_items(farm_id, id) on delete set null (inventory_item_id)
);

create index if not exists treatments_farm_idx on public.treatments(farm_id);
create index if not exists treatments_batch_idx on public.treatments(farm_id, batch_id);

alter table public.treatments enable row level security;
revoke all on public.treatments from public, anon, authenticated;
grant select, insert, update on public.treatments to authenticated;

create policy treatments_select on public.treatments for select to authenticated
  using (public.has_farm_permission(farm_id, 'health.view'));
create policy treatments_insert on public.treatments for insert to authenticated
  with check (public.has_farm_permission(farm_id, 'health.manage') or public.has_farm_permission(farm_id, 'health.record'));
create policy treatments_update on public.treatments for update to authenticated
  using (public.has_farm_permission(farm_id, 'health.manage'))
  with check (public.has_farm_permission(farm_id, 'health.manage'));


-- 4. Health Alerts / Notifications Table Extension or dedicated
create table public.health_alerts (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references public.farms(id) on delete cascade,
  batch_id uuid,
  alert_type text not null check (alert_type in ('upcoming_vaccination', 'withdrawal_active', 'overdue_treatment')),
  message text not null,
  is_acknowledged boolean not null default false,
  created_at timestamptz not null default now(),
  foreign key (farm_id, batch_id) references public.batches(farm_id, id) on delete restrict
);

create index if not exists health_alerts_farm_idx on public.health_alerts(farm_id);
create index if not exists health_alerts_unacknowledged_idx on public.health_alerts(farm_id) where not is_acknowledged;

alter table public.health_alerts enable row level security;
revoke all on public.health_alerts from public, anon, authenticated;
grant select, update on public.health_alerts to authenticated;

create policy health_alerts_select on public.health_alerts for select to authenticated
  using (public.has_farm_permission(farm_id, 'health.view'));
create policy health_alerts_update on public.health_alerts for update to authenticated
  using (public.has_farm_permission(farm_id, 'health.manage'))
  with check (public.has_farm_permission(farm_id, 'health.manage'));

notify pgrst, 'reload schema';
