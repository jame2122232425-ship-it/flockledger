drop trigger if exists farms_rosy_batch_id_defaults on public.farms;

create function public.default_farm_batch_id_prefix(p_farm_name text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  normalized_name text := lower(trim(coalesce(p_farm_name, '')));
  letters_only text := upper(regexp_replace(trim(coalesce(p_farm_name, '')), '[^A-Za-z]', '', 'g'));
begin
  if normalized_name in ('rosy poultry farm', 'rossy poultry farm') then
    return 'RPF';
  end if;
  if char_length(letters_only) < 2 then
    return 'FLK';
  end if;
  return left(letters_only, 3);
end;
$$;

create function public.configure_farm_batch_ids_for_farm()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.farm_batch_id_settings (farm_id, prefix, include_house_identifier)
  values (new.id, public.default_farm_batch_id_prefix(new.name), false)
  on conflict (farm_id) do nothing;
  return new;
end;
$$;

create trigger farms_batch_id_defaults
after insert or update on public.farms
for each row execute function public.configure_farm_batch_ids_for_farm();

drop function public.configure_rosy_batch_ids_for_farm();

revoke all on function public.default_farm_batch_id_prefix(text) from public, anon, authenticated;
revoke all on function public.configure_farm_batch_ids_for_farm() from public, anon, authenticated;

insert into public.farm_batch_id_settings (farm_id, prefix, include_house_identifier)
select id, public.default_farm_batch_id_prefix(name), false
from public.farms
on conflict (farm_id) do nothing;
