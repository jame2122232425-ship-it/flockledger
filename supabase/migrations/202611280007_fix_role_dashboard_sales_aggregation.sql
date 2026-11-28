-- Patch the manager dashboard's nested sales aggregate without duplicating its RPC body.
do $migration$
declare
  v_function_definition text;
  v_old_fragment text := $old$
        'rows', coalesce((
          select jsonb_agg(jsonb_build_object(
            'date', sale.sale_date::text, 'sales', 1, 'birds', sum(sale.birds_sold)
          ) order by sale.sale_date desc)
          from public.sales sale where sale.farm_id = p_farm_id and sale.sale_date >= v_week_start
          group by sale.sale_date
        ), '[]'::jsonb)
$old$;
  v_new_fragment text := $new$
        'rows', coalesce((
          select jsonb_agg(jsonb_build_object(
            'date', sales_by_day.sale_date::text,
            'sales', sales_by_day.sales_count,
            'birds', sales_by_day.birds_sold
          ) order by sales_by_day.sale_date desc)
          from (
            select sale.sale_date, count(*) as sales_count, sum(sale.birds_sold) as birds_sold
            from public.sales sale
            where sale.farm_id = p_farm_id and sale.sale_date >= v_week_start
            group by sale.sale_date
          ) sales_by_day
        ), '[]'::jsonb)
$new$;
  v_occurrences integer;
begin
  select pg_get_functiondef(
    'public.get_role_dashboard(text, uuid)'::regprocedure
  )
  into v_function_definition;

  v_function_definition := replace(v_function_definition, E'\r\n', E'\n');
  v_old_fragment := replace(v_old_fragment, E'\r\n', E'\n');
  v_new_fragment := replace(v_new_fragment, E'\r\n', E'\n');

  v_occurrences :=
    (length(v_function_definition)
      - length(replace(v_function_definition, v_old_fragment, '')))
    / length(v_old_fragment);

  if v_occurrences <> 1 then
    raise exception 'Expected one nested sales aggregate in get_role_dashboard; found %.', v_occurrences;
  end if;

  execute replace(v_function_definition, v_old_fragment, v_new_fragment);
end;
$migration$;
