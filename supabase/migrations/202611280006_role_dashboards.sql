-- Role-scoped dashboard reads.
-- Every branch explicitly checks the caller's farm role/permissions and returns
-- only the columns that role is allowed to see. Tenant finance and clinical
-- records are never returned to platform administrators.

create or replace function public.get_role_dashboard(
  p_role text,
  p_farm_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_today date := (timezone('Africa/Nairobi', now()))::date;
  v_week_start date := v_today - 6;
  v_member_role text;
  v_summary jsonb := '{}'::jsonb;
  v_series jsonb := '[]'::jsonb;
  v_tables jsonb := '[]'::jsonb;
  v_alerts jsonb := '[]'::jsonb;
  v_tasks jsonb := '[]'::jsonb;
  v_activity jsonb := '[]'::jsonb;
  v_unavailable text[] := '{}'::text[];
begin
  if auth.uid() is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if p_role is null or p_role not in (
    'owner', 'manager', 'accountant', 'attendant', 'veterinarian', 'inventory_officer'
  ) then
    raise exception 'Unknown farm dashboard role.' using errcode = '42501';
  end if;

  select membership.role::text
  into v_member_role
  from public.farm_memberships membership
  join public.farms farm
    on farm.id = membership.farm_id
    and farm.lifecycle_status = 'active'
  where membership.farm_id = p_farm_id
    and membership.user_id = auth.uid();

  if v_member_role is null then
    raise exception 'Farm membership required.' using errcode = '42501';
  end if;

  if v_member_role <> p_role then
    raise exception 'Dashboard role does not match your farm membership.' using errcode = '42501';
  end if;

  if p_role = 'owner' then
    select jsonb_build_object(
      'live_birds', coalesce((
        select sum(greatest(batch.chicks_received - batch.dead - batch.culled - batch.birds_sold, 0))
        from public.batch_performance batch
        where batch.farm_id = p_farm_id and batch.status = 'running'
      ), 0),
      'active_batches', (
        select count(*) from public.batches batch
        where batch.farm_id = p_farm_id and batch.status = 'running'
      ),
      'revenue_kes', coalesce((select summary.revenue_kes from public.farm_dashboard summary where summary.farm_id = p_farm_id), 0),
      'expenses_kes', coalesce((select summary.total_expenses_kes from public.farm_dashboard summary where summary.farm_id = p_farm_id), 0),
      'mortality_percent', coalesce((
        select case when sum(batch.chicks_received) > 0
          then (sum(batch.dead + batch.culled) * 100.0 / sum(batch.chicks_received))
          else 0 end
        from public.batch_performance batch where batch.farm_id = p_farm_id
      ), 0),
      'accounts_receivable_kes', coalesce((select summary.accounts_receivable_kes from public.farm_dashboard summary where summary.farm_id = p_farm_id), 0),
      'feed_on_hand_kg', coalesce((select summary.feed_stock_on_hand_kg from public.farm_dashboard summary where summary.farm_id = p_farm_id), 0)
    ) into v_summary;

    v_series := jsonb_build_array(
      jsonb_build_object(
        'key', 'batch_mortality', 'title', 'Mortality by batch', 'type', 'bar', 'unit', 'percent',
        'points', coalesce((
          select jsonb_agg(jsonb_build_object('label', batch.batch_code, 'value', batch.mortality_percent)
            order by batch.date_placed desc)
          from public.batch_performance batch where batch.farm_id = p_farm_id
        ), '[]'::jsonb)
      ),
      jsonb_build_object(
        'key', 'cashflow', 'title', 'Cash in and out', 'type', 'bar', 'unit', 'kes',
        'points', coalesce((
          select jsonb_agg(jsonb_build_object(
            'label', day::date::text,
            'value', coalesce((
              select sum(sale.amount_kes) from public.sales sale
              where sale.farm_id = p_farm_id and sale.sale_date = day::date
            ), 0),
            'secondary', coalesce((
              select sum(entry.money_out_kes) from public.cash_entries entry
              where entry.farm_id = p_farm_id and entry.entry_date = day::date
            ), 0)
          ) order by day)
          from generate_series(v_week_start, v_today, interval '1 day') day
        ), '[]'::jsonb)
      ),
      jsonb_build_object(
        'key', 'livability', 'title', 'Livability by batch', 'type', 'line', 'unit', 'percent',
        'points', coalesce((
          select jsonb_agg(jsonb_build_object('label', batch.batch_code, 'value', batch.livability_percent)
            order by batch.date_placed desc)
          from public.batch_performance batch where batch.farm_id = p_farm_id
        ), '[]'::jsonb)
      )
    );

    v_tables := jsonb_build_array(
      jsonb_build_object(
        'key', 'active_batches', 'title', 'Active batches',
        'columns', jsonb_build_array(
          jsonb_build_object('key', 'batch', 'label', 'Batch'),
          jsonb_build_object('key', 'birds', 'label', 'Live birds', 'format', 'number'),
          jsonb_build_object('key', 'age', 'label', 'Age (days)', 'format', 'number'),
          jsonb_build_object('key', 'mortality', 'label', 'Mortality', 'format', 'percent')
        ),
        'rows', coalesce((
          select jsonb_agg(jsonb_build_object(
            'batch', batch.batch_code,
            'birds', greatest(batch.chicks_received - batch.dead - batch.culled - batch.birds_sold, 0),
            'age', batch.age_days,
            'mortality', batch.mortality_percent
          ) order by batch.date_placed desc)
          from public.batch_performance batch
          where batch.farm_id = p_farm_id and batch.status = 'running'
        ), '[]'::jsonb)
      ),
      jsonb_build_object(
        'key', 'inventory_alerts', 'title', 'Inventory alerts',
        'columns', jsonb_build_array(
          jsonb_build_object('key', 'item', 'label', 'Item'),
          jsonb_build_object('key', 'balance', 'label', 'Balance', 'format', 'number'),
          jsonb_build_object('key', 'reorder', 'label', 'Reorder level', 'format', 'number')
        ),
        'rows', coalesce((
          select jsonb_agg(jsonb_build_object(
            'item', balance.name, 'balance', balance.balance, 'reorder', balance.reorder_level
          ) order by balance.balance asc)
          from public.inventory_balances balance
          where balance.farm_id = p_farm_id and balance.balance <= balance.reorder_level
        ), '[]'::jsonb)
      ),
      jsonb_build_object(
        'key', 'veterinary_alerts', 'title', 'Veterinary alerts',
        'columns', jsonb_build_array(
          jsonb_build_object('key', 'batch', 'label', 'Batch'),
          jsonb_build_object('key', 'summary', 'label', 'Incident'),
          jsonb_build_object('key', 'date', 'label', 'Date')
        ),
        'rows', coalesce((
          select jsonb_agg(jsonb_build_object(
            'batch', batch.batch_code, 'summary', incident.summary, 'date', incident.incident_date::text
          ) order by incident.incident_date desc)
          from public.health_incidents incident
          left join public.batches batch on batch.farm_id = incident.farm_id and batch.id = incident.batch_id
          where incident.farm_id = p_farm_id and incident.incident_date >= v_week_start
        ), '[]'::jsonb)
      ),
      jsonb_build_object(
        'key', 'workforce', 'title', 'Workforce overview',
        'columns', jsonb_build_array(
          jsonb_build_object('key', 'role', 'label', 'Role'),
          jsonb_build_object('key', 'members', 'label', 'Members', 'format', 'number')
        ),
        'rows', coalesce((
          select jsonb_agg(jsonb_build_object('role', membership.role::text, 'members', membership.member_count)
            order by membership.role::text)
          from (
            select role, count(*) as member_count
            from public.farm_memberships where farm_id = p_farm_id group by role
          ) membership
        ), '[]'::jsonb)
      )
    );

    v_activity := coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', event.id::text,
        'title', event.table_name || ' ' || lower(event.operation),
        'detail', coalesce(event.new_data ->> 'batch_code', event.new_data ->> 'name', ''),
        'at', event.occurred_at::text,
        'tab', 'audit'
      ) order by event.occurred_at desc)
      from public.audit_events event
      where event.farm_id = p_farm_id
      limit 10
    ), '[]'::jsonb);

    v_unavailable := array_append(v_unavailable, 'Tagged batch profit is not shown: the source view reports cost under a profit-named column.');

  elsif p_role = 'manager' then
    select jsonb_build_object(
      'active_batches', (
        select count(*) from public.batches batch
        where batch.farm_id = p_farm_id and batch.status = 'running'
      ),
      'live_birds', coalesce((
        select sum(greatest(batch.chicks_received - batch.dead - batch.culled - batch.birds_sold, 0))
        from public.batch_performance batch
        where batch.farm_id = p_farm_id and batch.status = 'running'
      ), 0),
      'today_mortality', coalesce((
        select sum(record.dead + record.culled)
        from public.daily_records record where record.farm_id = p_farm_id and record.record_date = v_today
      ), 0),
      'feed_consumed_today_kg', coalesce((
        select sum(greatest(record.feed_given_kg - record.feed_left_kg, 0))
        from public.daily_records record where record.farm_id = p_farm_id and record.record_date = v_today
      ), 0),
      'action_queue_count', (
        select
          (select count(*) from public.corrections correction where correction.farm_id = p_farm_id)
          + (select count(*) from public.health_incidents incident where incident.farm_id = p_farm_id and incident.incident_date >= v_week_start)
          + (select count(*) from public.inventory_adjustment_requests request where request.farm_id = p_farm_id and request.status = 'pending')
      ),
      'sales_count', (
        select count(*) from public.sales sale where sale.farm_id = p_farm_id
      )
    ) into v_summary;

    v_series := jsonb_build_array(
      jsonb_build_object(
        'key', 'batch_mortality', 'title', 'Mortality by batch', 'type', 'bar', 'unit', 'percent',
        'points', coalesce((
          select jsonb_agg(jsonb_build_object('label', batch.batch_code, 'value', batch.mortality_percent)
            order by batch.date_placed desc)
          from public.batch_performance batch where batch.farm_id = p_farm_id
        ), '[]'::jsonb)
      ),
      jsonb_build_object(
        'key', 'feed_by_batch', 'title', 'Feed consumed by batch', 'type', 'bar', 'unit', 'kg',
        'points', coalesce((
          select jsonb_agg(jsonb_build_object('label', batch.batch_code, 'value', batch.feed_consumed_kg)
            order by batch.date_placed desc)
          from public.batch_performance batch where batch.farm_id = p_farm_id
        ), '[]'::jsonb)
      ),
      jsonb_build_object(
        'key', 'sales_activity', 'title', 'Sales activity', 'type', 'line', 'unit', 'number',
        'points', coalesce((
          select jsonb_agg(jsonb_build_object(
            'label', day::date::text,
            'value', (select count(*) from public.sales sale where sale.farm_id = p_farm_id and sale.sale_date = day::date)
          ) order by day)
          from generate_series(v_week_start, v_today, interval '1 day') day
        ), '[]'::jsonb)
      )
    );

    v_tables := jsonb_build_array(
      jsonb_build_object(
        'key', 'batch_performance', 'title', 'Batch performance',
        'columns', jsonb_build_array(
          jsonb_build_object('key', 'batch', 'label', 'Batch'),
          jsonb_build_object('key', 'age', 'label', 'Age (days)', 'format', 'number'),
          jsonb_build_object('key', 'feed', 'label', 'Feed (kg)', 'format', 'kg'),
          jsonb_build_object('key', 'mortality', 'label', 'Mortality', 'format', 'percent')
        ),
        'rows', coalesce((
          select jsonb_agg(jsonb_build_object(
            'batch', batch.batch_code, 'age', batch.age_days,
            'feed', batch.feed_consumed_kg, 'mortality', batch.mortality_percent
          ) order by batch.date_placed desc)
          from public.batch_performance batch where batch.farm_id = p_farm_id
        ), '[]'::jsonb)
      ),
      jsonb_build_object(
        'key', 'sales_activity', 'title', 'Sales activity',
        'columns', jsonb_build_array(
          jsonb_build_object('key', 'date', 'label', 'Date'),
          jsonb_build_object('key', 'sales', 'label', 'Sales', 'format', 'number'),
          jsonb_build_object('key', 'birds', 'label', 'Birds sold', 'format', 'number')
        ),
        'rows', coalesce((
          select jsonb_agg(jsonb_build_object(
            'date', sale.sale_date::text, 'sales', 1, 'birds', sum(sale.birds_sold)
          ) order by sale.sale_date desc)
          from public.sales sale where sale.farm_id = p_farm_id and sale.sale_date >= v_week_start
          group by sale.sale_date
        ), '[]'::jsonb)
      ),
      jsonb_build_object(
        'key', 'staff_activity', 'title', 'Staff activity',
        'columns', jsonb_build_array(
          jsonb_build_object('key', 'worker', 'label', 'Worker'),
          jsonb_build_object('key', 'type', 'label', 'Type'),
          jsonb_build_object('key', 'date', 'label', 'Date')
        ),
        'rows', coalesce((
          select jsonb_agg(jsonb_build_object(
            'worker', labour.worker_name, 'type', labour.record_type, 'date', labour.record_date::text
          ) order by labour.record_date desc)
          from public.labour_records labour where labour.farm_id = p_farm_id and labour.record_date >= v_week_start
        ), '[]'::jsonb)
      ),
      jsonb_build_object(
        'key', 'operational_corrections', 'title', 'Operational corrections',
        'columns', jsonb_build_array(
          jsonb_build_object('key', 'batch', 'label', 'Batch'),
          jsonb_build_object('key', 'reason', 'label', 'Reason'),
          jsonb_build_object('key', 'date', 'label', 'Created')
        ),
        'rows', coalesce((
          select jsonb_agg(jsonb_build_object(
            'batch', batch.batch_code, 'reason', correction.reason,
            'date', correction.created_at::text
          ) order by correction.created_at desc)
          from public.corrections correction
          left join public.batches batch on batch.farm_id = correction.farm_id and batch.id = correction.batch_id
          where correction.farm_id = p_farm_id
        ), '[]'::jsonb)
      )
    );

    v_tasks := coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', request.id::text,
        'title', 'Inventory adjustment: ' || request.request_type,
        'detail', request.reason,
        'due', request.request_date::text,
        'tab', 'inventory'
      ) order by request.request_date desc)
      from public.inventory_adjustment_requests request
      where request.farm_id = p_farm_id and request.status = 'pending'
    ), '[]'::jsonb);

    v_unavailable := array_append(v_unavailable, 'Financial totals are restricted for the Farm Manager role. Amounts are not displayed as zero.');

  elsif p_role = 'accountant' then
    select jsonb_build_object(
      'sales_revenue_kes', coalesce((select summary.revenue_kes from public.farm_dashboard summary where summary.farm_id = p_farm_id), 0),
      'payments_received_kes', coalesce((
        select sum(payment.amount_kes) from public.sale_payments payment where payment.farm_id = p_farm_id
      ), 0),
      'outstanding_kes', coalesce((select summary.accounts_receivable_kes from public.farm_dashboard summary where summary.farm_id = p_farm_id), 0),
      'expenses_kes', coalesce((select summary.total_expenses_kes from public.farm_dashboard summary where summary.farm_id = p_farm_id), 0),
      'cashbook_balance_kes', coalesce((select summary.cash_balance_kes from public.farm_dashboard summary where summary.farm_id = p_farm_id), 0),
      'pending_corrections', (
        select count(*) from public.financial_correction_requests request
        where request.farm_id = p_farm_id
          and not exists (
            select 1 from public.financial_correction_decisions decision
            where decision.farm_id = request.farm_id and decision.request_id = request.id
          )
      )
    ) into v_summary;

    v_series := jsonb_build_array(
      jsonb_build_object(
        'key', 'revenue_trend', 'title', 'Revenue trend', 'type', 'line', 'unit', 'kes',
        'points', coalesce((
          select jsonb_agg(jsonb_build_object(
            'label', day::date::text,
            'value', coalesce((
              select sum(sale.amount_kes) from public.sales sale
              where sale.farm_id = p_farm_id and sale.sale_date = day::date
            ), 0)
          ) order by day)
          from generate_series(v_week_start, v_today, interval '1 day') day
        ), '[]'::jsonb)
      ),
      jsonb_build_object(
        'key', 'expense_breakdown', 'title', 'Expense breakdown', 'type', 'donut', 'unit', 'kes',
        'points', coalesce((
          select jsonb_agg(jsonb_build_object('label', expense.category, 'value', expense.amount)
            order by expense.amount desc)
          from (
            select entry.category, sum(entry.money_out_kes) as amount
            from public.cash_entries entry
            where entry.farm_id = p_farm_id and entry.entry_date >= v_week_start
            group by entry.category
          ) expense
        ), '[]'::jsonb)
      )
    );

    v_tables := jsonb_build_array(
      jsonb_build_object(
        'key', 'payment_history', 'title', 'Payment history',
        'columns', jsonb_build_array(
          jsonb_build_object('key', 'date', 'label', 'Date'),
          jsonb_build_object('key', 'amount', 'label', 'Amount', 'format', 'kes'),
          jsonb_build_object('key', 'reference', 'label', 'Reference')
        ),
        'rows', coalesce((
          select jsonb_agg(jsonb_build_object(
            'date', payment.payment_date::text,
            'amount', payment.amount_kes,
            'reference', coalesce(payment.reference, '—')
          ) order by payment.payment_date desc)
          from public.sale_payments payment where payment.farm_id = p_farm_id limit 20
        ), '[]'::jsonb)
      ),
      jsonb_build_object(
        'key', 'pending_corrections', 'title', 'Pending corrections',
        'columns', jsonb_build_array(
          jsonb_build_object('key', 'kind', 'label', 'Type'),
          jsonb_build_object('key', 'reason', 'label', 'Reason'),
          jsonb_build_object('key', 'date', 'label', 'Created')
        ),
        'rows', coalesce((
          select jsonb_agg(jsonb_build_object(
            'kind', request.correction_kind, 'reason', request.reason,
            'date', request.created_at::text
          ) order by request.created_at desc)
          from public.financial_correction_requests request
          where request.farm_id = p_farm_id
            and not exists (
              select 1 from public.financial_correction_decisions decision
              where decision.farm_id = request.farm_id and decision.request_id = request.id
            )
        ), '[]'::jsonb)
      ),
      jsonb_build_object(
        'key', 'financial_audit', 'title', 'Financial audit activity',
        'columns', jsonb_build_array(
          jsonb_build_object('key', 'table', 'label', 'Area'),
          jsonb_build_object('key', 'operation', 'label', 'Change'),
          jsonb_build_object('key', 'at', 'label', 'When')
        ),
        'rows', coalesce((
          select jsonb_agg(jsonb_build_object(
            'table', event.table_name, 'operation', event.operation, 'at', event.occurred_at::text
          ) order by event.occurred_at desc)
          from public.audit_events event
          where event.farm_id = p_farm_id
            and event.table_name in ('sales', 'sale_payments', 'cash_entries', 'financial_correction_requests')
          limit 20
        ), '[]'::jsonb)
      )
    );

    v_unavailable := array_append(v_unavailable, 'Production and health metrics are not available to the Accountant role.');
    v_unavailable := array_append(v_unavailable, 'Expense categories come from existing cashbook categories; uncategorised entries remain uncategorised.');

  elsif p_role = 'attendant' then
    select jsonb_build_object(
      'assigned_batches', (
        select count(*) from public.batches batch
        where batch.farm_id = p_farm_id and public.has_farm_batch_access(p_farm_id, batch.id)
      ),
      'birds_in_care', coalesce((
        select sum(greatest(batch.chicks_received - batch.dead - batch.culled - batch.birds_sold, 0))
        from public.batch_performance batch
        where batch.farm_id = p_farm_id and public.has_farm_batch_access(p_farm_id, batch.batch_id)
      ), 0),
      'today_mortality', coalesce((
        select sum(record.dead + record.culled)
        from public.daily_records record
        where record.farm_id = p_farm_id and record.record_date = v_today
          and public.has_farm_batch_access(p_farm_id, record.batch_id)
      ), 0),
      'feed_consumed_today_kg', coalesce((
        select sum(greatest(record.feed_given_kg - record.feed_left_kg, 0))
        from public.daily_records record
        where record.farm_id = p_farm_id and record.record_date = v_today
          and public.has_farm_batch_access(p_farm_id, record.batch_id)
      ), 0),
      'checklist_total', (
        select count(*) from public.batches batch
        where batch.farm_id = p_farm_id and batch.status = 'running'
          and public.has_farm_batch_access(p_farm_id, batch.id)
      ),
      'checklist_complete', (
        select count(*) from public.batches batch
        where batch.farm_id = p_farm_id and batch.status = 'running'
          and public.has_farm_batch_access(p_farm_id, batch.id)
          and exists (
            select 1 from public.daily_records record
            where record.farm_id = p_farm_id and record.batch_id = batch.id and record.record_date = v_today
          )
      )
    ) into v_summary;

    v_series := jsonb_build_array(
      jsonb_build_object(
        'key', 'daily_mortality', 'title', 'Daily losses', 'type', 'bar', 'unit', 'number',
        'points', coalesce((
          select jsonb_agg(jsonb_build_object(
            'label', day::date::text,
            'value', coalesce((
              select sum(record.dead + record.culled)
              from public.daily_records record
              where record.farm_id = p_farm_id and record.record_date = day::date
                and public.has_farm_batch_access(p_farm_id, record.batch_id)
            ), 0)
          ) order by day)
          from generate_series(v_week_start, v_today, interval '1 day') day
        ), '[]'::jsonb)
      ),
      jsonb_build_object(
        'key', 'daily_feed', 'title', 'Feed consumed', 'type', 'line', 'unit', 'kg',
        'points', coalesce((
          select jsonb_agg(jsonb_build_object(
            'label', day::date::text,
            'value', coalesce((
              select sum(greatest(record.feed_given_kg - record.feed_left_kg, 0))
              from public.daily_records record
              where record.farm_id = p_farm_id and record.record_date = day::date
                and public.has_farm_batch_access(p_farm_id, record.batch_id)
            ), 0)
          ) order by day)
          from generate_series(v_week_start, v_today, interval '1 day') day
        ), '[]'::jsonb)
      )
    );

    v_tables := jsonb_build_array(
      jsonb_build_object(
        'key', 'daily_checklist', 'title', 'Today’s checklist',
        'columns', jsonb_build_array(
          jsonb_build_object('key', 'batch', 'label', 'Assigned batch'),
          jsonb_build_object('key', 'status', 'label', 'Status')
        ),
        'rows', coalesce((
          select jsonb_agg(jsonb_build_object(
            'batch', batch.batch_code,
            'status', case when exists (
              select 1 from public.daily_records record
              where record.farm_id = p_farm_id and record.batch_id = batch.id and record.record_date = v_today
            ) then 'Logged' else 'Not logged' end
          ) order by batch.batch_code)
          from public.batches batch
          where batch.farm_id = p_farm_id and batch.status = 'running'
            and public.has_farm_batch_access(p_farm_id, batch.id)
        ), '[]'::jsonb)
      ),
      jsonb_build_object(
        'key', 'assigned_batches', 'title', 'Assigned batches',
        'columns', jsonb_build_array(
          jsonb_build_object('key', 'batch', 'label', 'Batch'),
          jsonb_build_object('key', 'birds', 'label', 'Live birds', 'format', 'number'),
          jsonb_build_object('key', 'age', 'label', 'Age (days)', 'format', 'number')
        ),
        'rows', coalesce((
          select jsonb_agg(jsonb_build_object(
            'batch', batch.batch_code,
            'birds', greatest(batch.chicks_received - batch.dead - batch.culled - batch.birds_sold, 0),
            'age', batch.age_days
          ) order by batch.date_placed desc)
          from public.batch_performance batch
          where batch.farm_id = p_farm_id and public.has_farm_batch_access(p_farm_id, batch.batch_id)
        ), '[]'::jsonb)
      ),
      jsonb_build_object(
        'key', 'recent_submissions', 'title', 'Recent production submissions',
        'columns', jsonb_build_array(
          jsonb_build_object('key', 'batch', 'label', 'Batch'),
          jsonb_build_object('key', 'date', 'label', 'Date'),
          jsonb_build_object('key', 'feed', 'label', 'Feed (kg)', 'format', 'kg')
        ),
        'rows', coalesce((
          select jsonb_agg(jsonb_build_object(
            'batch', batch.batch_code, 'date', record.record_date::text,
            'feed', greatest(record.feed_given_kg - record.feed_left_kg, 0)
          ) order by record.record_date desc)
          from public.daily_records record
          left join public.batches batch on batch.farm_id = record.farm_id and batch.id = record.batch_id
          where record.farm_id = p_farm_id and public.has_farm_batch_access(p_farm_id, record.batch_id)
          limit 10
        ), '[]'::jsonb)
      )
    );

    v_tasks := coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', batch.batch_id::text,
        'title', 'Log daily record: ' || batch.batch_code,
        'detail', 'Due for the Nairobi day ' || v_today::text,
        'complete', exists (
          select 1 from public.daily_records record
          where record.farm_id = p_farm_id and record.batch_id = batch.batch_id and record.record_date = v_today
        ),
        'tab', 'daily'
      ) order by batch.batch_code)
      from public.batch_performance batch
      where batch.farm_id = p_farm_id and batch.status = 'running'
        and public.has_farm_batch_access(p_farm_id, batch.batch_id)
    ), '[]'::jsonb);

  elsif p_role = 'veterinarian' then
    select jsonb_build_object(
      'monitored_batches', (
        select count(*) from public.batches batch where batch.farm_id = p_farm_id
      ),
      'active_incidents', (
        select count(*) from public.health_incidents incident
        where incident.farm_id = p_farm_id and incident.incident_date >= v_week_start
      ),
      'vaccinations_due', (
        select count(*) from public.health_records record
        where record.farm_id = p_farm_id and record.record_type = 'Vaccination'
          and record.record_date <= v_today and record.record_date >= v_week_start
      ),
      'treatments_due', (
        select count(*) from public.health_records record
        where record.farm_id = p_farm_id and record.record_type = 'Treatment'
          and record.record_date <= v_today and record.record_date >= v_week_start
      ),
      'mortality_incidents', coalesce((
        select sum(record.dead + record.culled)
        from public.daily_records record where record.farm_id = p_farm_id and record.record_date >= v_week_start
      ), 0),
      'biosecurity_visits_7d', (
        select count(*) from public.biosecurity_visits visit
        where visit.farm_id = p_farm_id and visit.visit_date >= v_week_start
      )
    ) into v_summary;

    v_series := jsonb_build_array(
      jsonb_build_object(
        'key', 'incidents_trend', 'title', 'Health incidents', 'type', 'line', 'unit', 'number',
        'points', coalesce((
          select jsonb_agg(jsonb_build_object(
            'label', day::date::text,
            'value', (select count(*) from public.health_incidents incident
              where incident.farm_id = p_farm_id and incident.incident_date = day::date)
          ) order by day)
          from generate_series(v_week_start, v_today, interval '1 day') day
        ), '[]'::jsonb)
      ),
      jsonb_build_object(
        'key', 'health_record_types', 'title', 'Clinical records by type', 'type', 'bar', 'unit', 'number',
        'points', coalesce((
          select jsonb_agg(jsonb_build_object('label', item.record_type, 'value', item.record_count)
            order by item.record_type)
          from (
            select record.record_type::text as record_type, count(*) as record_count
            from public.health_records record
            where record.farm_id = p_farm_id and record.record_date >= v_week_start
            group by record.record_type
          ) item
        ), '[]'::jsonb)
      )
    );

    v_tables := jsonb_build_array(
      jsonb_build_object(
        'key', 'active_incidents', 'title', 'Active health incidents',
        'columns', jsonb_build_array(
          jsonb_build_object('key', 'batch', 'label', 'Batch'),
          jsonb_build_object('key', 'summary', 'label', 'Incident'),
          jsonb_build_object('key', 'affected', 'label', 'Birds affected', 'format', 'number'),
          jsonb_build_object('key', 'date', 'label', 'Date')
        ),
        'rows', coalesce((
          select jsonb_agg(jsonb_build_object(
            'batch', coalesce(batch.batch_code, 'Farm-wide'),
            'summary', incident.summary, 'affected', incident.birds_affected,
            'date', incident.incident_date::text
          ) order by incident.incident_date desc)
          from public.health_incidents incident
          left join public.batches batch on batch.farm_id = incident.farm_id and batch.id = incident.batch_id
          where incident.farm_id = p_farm_id and incident.incident_date >= v_week_start
        ), '[]'::jsonb)
      ),
      jsonb_build_object(
        'key', 'vaccination_due', 'title', 'Vaccinations and treatments',
        'columns', jsonb_build_array(
          jsonb_build_object('key', 'batch', 'label', 'Batch'),
          jsonb_build_object('key', 'type', 'label', 'Type'),
          jsonb_build_object('key', 'product', 'label', 'Product'),
          jsonb_build_object('key', 'date', 'label', 'Date')
        ),
        'rows', coalesce((
          select jsonb_agg(jsonb_build_object(
            'batch', batch.batch_code, 'type', record.record_type::text,
            'product', coalesce(record.product_name, '—'), 'date', record.record_date::text
          ) order by record.record_date desc)
          from public.health_records record
          left join public.batches batch on batch.farm_id = record.farm_id and batch.id = record.batch_id
          where record.farm_id = p_farm_id and record.record_date >= v_week_start
          limit 20
        ), '[]'::jsonb)
      ),
      jsonb_build_object(
        'key', 'clinical_records', 'title', 'Clinical records',
        'columns', jsonb_build_array(
          jsonb_build_object('key', 'batch', 'label', 'Batch'),
          jsonb_build_object('key', 'type', 'label', 'Type'),
          jsonb_build_object('key', 'reason', 'label', 'Reason'),
          jsonb_build_object('key', 'date', 'label', 'Date')
        ),
        'rows', coalesce((
          select jsonb_agg(jsonb_build_object(
            'batch', batch.batch_code, 'type', record.record_type::text,
            'reason', coalesce(record.disease_reason, '—'), 'date', record.record_date::text
          ) order by record.record_date desc)
          from public.health_records record
          left join public.batches batch on batch.farm_id = record.farm_id and batch.id = record.batch_id
          where record.farm_id = p_farm_id
          limit 20
        ), '[]'::jsonb)
      ),
      jsonb_build_object(
        'key', 'biosecurity', 'title', 'Biosecurity monitoring',
        'columns', jsonb_build_array(
          jsonb_build_object('key', 'visitor', 'label', 'Visitor'),
          jsonb_build_object('key', 'purpose', 'label', 'Purpose'),
          jsonb_build_object('key', 'date', 'label', 'Date')
        ),
        'rows', coalesce((
          select jsonb_agg(jsonb_build_object(
            'visitor', visit.visitor_name, 'purpose', coalesce(visit.organization_purpose, '—'),
            'date', visit.visit_date::text
          ) order by visit.visit_date desc)
          from public.biosecurity_visits visit
          where visit.farm_id = p_farm_id and visit.visit_date >= v_week_start
        ), '[]'::jsonb)
      )
    );

    v_unavailable := array_append(v_unavailable, 'Financial and sales data are not available to the Veterinarian role.');

  elsif p_role = 'inventory_officer' then
    select jsonb_build_object(
      'inventory_items', (select count(*) from public.inventory_items item where item.farm_id = p_farm_id),
      'low_stock_items', (
        select count(*) from public.inventory_balances balance
        where balance.farm_id = p_farm_id and balance.balance <= balance.reorder_level and balance.balance > 0
      ),
      'out_of_stock_items', (
        select count(*) from public.inventory_balances balance
        where balance.farm_id = p_farm_id and balance.balance <= 0
      ),
      'expiring_medicines', (
        select count(*) from public.inventory_items item
        where item.farm_id = p_farm_id and item.expiry_date is not null
          and item.expiry_date between v_today and v_today + 30
          and lower(item.item_type) in ('medicine', 'medicines', 'vaccine', 'vaccines', 'drug', 'drugs')
      ),
      'stock_movements_7d', (
        select count(*) from public.stock_movements movement
        where movement.farm_id = p_farm_id and movement.movement_date >= v_week_start
      ),
      'pending_adjustments', (
        select count(*) from public.inventory_adjustment_requests request
        where request.farm_id = p_farm_id and request.status = 'pending'
      ),
      'feed_consumed_7d_kg', coalesce((
        select sum(greatest(record.feed_given_kg - record.feed_left_kg, 0))
        from public.daily_records record
        where record.farm_id = p_farm_id and record.record_date >= v_week_start
      ), 0)
    ) into v_summary;

    v_series := jsonb_build_array(
      jsonb_build_object(
        'key', 'stock_movement_trend', 'title', 'Stock movements', 'type', 'bar', 'unit', 'number',
        'points', coalesce((
          select jsonb_agg(jsonb_build_object(
            'label', day::date::text,
            'value', (select count(*) from public.stock_movements movement
              where movement.farm_id = p_farm_id and movement.movement_date = day::date)
          ) order by day)
          from generate_series(v_week_start, v_today, interval '1 day') day
        ), '[]'::jsonb)
      ),
      jsonb_build_object(
        'key', 'stock_by_category', 'title', 'Stock by category', 'type', 'donut', 'unit', 'number',
        'points', coalesce((
          select jsonb_agg(jsonb_build_object('label', balance.item_type, 'value', balance.balance)
            order by balance.balance desc)
          from (
            select item.item_type, sum(greatest(balance.balance, 0)) as balance
            from public.inventory_balances balance
            join public.inventory_items item on item.farm_id = balance.farm_id and item.id = balance.item_id
            where balance.farm_id = p_farm_id
            group by item.item_type
          ) balance
        ), '[]'::jsonb)
      )
    );

    v_tables := jsonb_build_array(
      jsonb_build_object(
        'key', 'low_stock', 'title', 'Low and out-of-stock items',
        'columns', jsonb_build_array(
          jsonb_build_object('key', 'item', 'label', 'Item'),
          jsonb_build_object('key', 'balance', 'label', 'Balance', 'format', 'number'),
          jsonb_build_object('key', 'reorder', 'label', 'Reorder level', 'format', 'number')
        ),
        'rows', coalesce((
          select jsonb_agg(jsonb_build_object(
            'item', balance.name, 'balance', balance.balance, 'reorder', balance.reorder_level
          ) order by balance.balance asc)
          from public.inventory_balances balance
          where balance.farm_id = p_farm_id and balance.balance <= balance.reorder_level
        ), '[]'::jsonb)
      ),
      jsonb_build_object(
        'key', 'expiring_stock', 'title', 'Expiring medicines',
        'columns', jsonb_build_array(
          jsonb_build_object('key', 'item', 'label', 'Item'),
          jsonb_build_object('key', 'expiry', 'label', 'Expiry date'),
          jsonb_build_object('key', 'type', 'label', 'Type')
        ),
        'rows', coalesce((
          select jsonb_agg(jsonb_build_object(
            'item', item.name, 'expiry', item.expiry_date::text, 'type', item.item_type
          ) order by item.expiry_date)
          from public.inventory_items item
          where item.farm_id = p_farm_id and item.expiry_date is not null
            and item.expiry_date <= v_today + 30
        ), '[]'::jsonb)
      ),
      jsonb_build_object(
        'key', 'stock_movements', 'title', 'Recent stock movements',
        'columns', jsonb_build_array(
          jsonb_build_object('key', 'item', 'label', 'Item'),
          jsonb_build_object('key', 'received', 'label', 'Received', 'format', 'number'),
          jsonb_build_object('key', 'used', 'label', 'Used', 'format', 'number'),
          jsonb_build_object('key', 'date', 'label', 'Date')
        ),
        'rows', coalesce((
          select jsonb_agg(jsonb_build_object(
            'item', item.name, 'received', movement.received, 'used', movement.used,
            'date', movement.movement_date::text
          ) order by movement.movement_date desc)
          from public.stock_movements movement
          join public.inventory_items item on item.farm_id = movement.farm_id and item.id = movement.item_id
          where movement.farm_id = p_farm_id
          limit 20
        ), '[]'::jsonb)
      ),
      jsonb_build_object(
        'key', 'pending_adjustments', 'title', 'Pending adjustment requests',
        'columns', jsonb_build_array(
          jsonb_build_object('key', 'item', 'label', 'Item'),
          jsonb_build_object('key', 'type', 'label', 'Type'),
          jsonb_build_object('key', 'reason', 'label', 'Reason'),
          jsonb_build_object('key', 'date', 'label', 'Date')
        ),
        'rows', coalesce((
          select jsonb_agg(jsonb_build_object(
            'item', item.name, 'type', request.request_type, 'reason', request.reason,
            'date', request.request_date::text
          ) order by request.request_date desc)
          from public.inventory_adjustment_requests request
          join public.inventory_items item on item.farm_id = request.farm_id and item.id = request.item_id
          where request.farm_id = p_farm_id and request.status = 'pending'
        ), '[]'::jsonb)
      )
    );

    v_alerts := coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', request.id::text,
        'tone', 'warning',
        'title', request.request_type || ' request pending',
        'detail', request.reason,
        'tab', 'inventory'
      ) order by request.request_date desc)
      from public.inventory_adjustment_requests request
      where request.farm_id = p_farm_id and request.status = 'pending'
      limit 5
    ), '[]'::jsonb);

    v_unavailable := array_append(v_unavailable, 'Batch and clinical dashboards are not available to the Inventory Officer role.');
  end if;

  return jsonb_build_object(
    'role', p_role,
    'farmId', p_farm_id,
    'generatedAt', now()::text,
    'summary', v_summary,
    'series', v_series,
    'tables', v_tables,
    'alerts', v_alerts,
    'tasks', v_tasks,
    'activity', v_activity,
    'unavailable', to_jsonb(v_unavailable)
  );
end;
$$;

revoke all on function public.get_role_dashboard(text, uuid) from public, anon;
grant execute on function public.get_role_dashboard(text, uuid) to authenticated;

create or replace function public.get_platform_dashboard()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_today date := (timezone('Africa/Nairobi', now()))::date;
  v_week_start date := v_today - 6;
  v_summary jsonb;
  v_series jsonb;
  v_tables jsonb;
  v_activity jsonb;
begin
  if auth.uid() is null or not public.is_platform_admin() then
    raise exception 'Platform administrator permission required.' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'registered_farms', (select count(*) from public.farms),
    'active_farms', (select count(*) from public.farms where lifecycle_status = 'active'),
    'pending_applications', (select count(*) from public.farm_onboarding_applications where status in ('pending_setup', 'pending_approval')),
    'suspended_farms', (select count(*) from public.farms where lifecycle_status = 'suspended'),
    'registered_users', (select count(*) from public.profiles),
    'governance_events_7d', (
      select count(*) from public.platform_audit_events where occurred_at::date >= v_week_start
    )
  ) into v_summary;

  v_series := jsonb_build_array(
    jsonb_build_object(
      'key', 'farms_by_status', 'title', 'Farms by lifecycle status', 'type', 'bar', 'unit', 'number',
      'points', coalesce((
        select jsonb_agg(jsonb_build_object('label', status.name, 'value', status.total) order by status.name)
        from (
          select farm.lifecycle_status::text as name, count(*) as total
          from public.farms farm group by farm.lifecycle_status
        ) status
      ), '[]'::jsonb)
    ),
    jsonb_build_object(
      'key', 'application_trend', 'title', 'Applications by day', 'type', 'line', 'unit', 'number',
      'points', coalesce((
        select jsonb_agg(jsonb_build_object(
          'label', day::date::text,
          'value', (select count(*) from public.farm_onboarding_applications application
            where application.created_at::date = day::date)
        ) order by day)
        from generate_series(v_week_start, v_today, interval '1 day') day
      ), '[]'::jsonb)
    )
  );

  v_tables := jsonb_build_array(
    jsonb_build_object(
      'key', 'farm_applications', 'title', 'Farm applications',
      'columns', jsonb_build_array(
        jsonb_build_object('key', 'farm', 'label', 'Farm'),
        jsonb_build_object('key', 'status', 'label', 'Status'),
        jsonb_build_object('key', 'owner', 'label', 'Owner'),
        jsonb_build_object('key', 'date', 'label', 'Created')
      ),
      'rows', coalesce((
        select jsonb_agg(jsonb_build_object(
          'farm', application.farm_name, 'status', application.status,
          'owner', application.owner_email, 'date', application.created_at::text
        ) order by application.created_at desc)
        from public.list_platform_farm_applications() application limit 20
      ), '[]'::jsonb)
    ),
    jsonb_build_object(
      'key', 'lifecycle_events', 'title', 'Farm lifecycle events',
      'columns', jsonb_build_array(
        jsonb_build_object('key', 'farm', 'label', 'Farm ID'),
        jsonb_build_object('key', 'change', 'label', 'Change'),
        jsonb_build_object('key', 'at', 'label', 'When')
      ),
      'rows', coalesce((
        select jsonb_agg(jsonb_build_object(
          'farm', event.farm_id::text,
          'change', coalesce(event.from_status::text, 'none') || ' → ' || event.to_status::text,
          'at', event.occurred_at::text
        ) order by event.occurred_at desc)
        from public.farm_lifecycle_events event limit 20
      ), '[]'::jsonb)
    ),
    jsonb_build_object(
      'key', 'governance_activity', 'title', 'Governance activity',
      'columns', jsonb_build_array(
        jsonb_build_object('key', 'event', 'label', 'Event'),
        jsonb_build_object('key', 'farm', 'label', 'Farm ID'),
        jsonb_build_object('key', 'at', 'label', 'When')
      ),
      'rows', coalesce((
        select jsonb_agg(jsonb_build_object(
          'event', event.event_type, 'farm', coalesce(event.farm_id::text, '—'),
          'at', event.occurred_at::text
        ) order by event.occurred_at desc)
        from public.platform_audit_events event limit 20
      ), '[]'::jsonb)
    )
  );

  v_activity := coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', event.id::text,
      'title', event.event_type,
      'detail', coalesce(event.reason, ''),
      'at', event.occurred_at::text
    ) order by event.occurred_at desc)
    from public.platform_audit_events event limit 10
  ), '[]'::jsonb);

  return jsonb_build_object(
    'role', 'platform_admin',
    'farmId', null,
    'generatedAt', now()::text,
    'summary', v_summary,
    'series', v_series,
    'tables', v_tables,
    'alerts', '[]'::jsonb,
    'tasks', '[]'::jsonb,
    'activity', v_activity,
    'unavailable', to_jsonb(array[
      'Tenant financial, production and clinical data are deliberately excluded from platform administration.'
    ])
  );
end;
$$;

revoke all on function public.get_platform_dashboard() from public, anon;
grant execute on function public.get_platform_dashboard() to authenticated;
