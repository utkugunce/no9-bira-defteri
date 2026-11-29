alter table public.batches add column drinking_days jsonb not null default '{}'::jsonb;
create function public.record_drink(batch_id uuid, drink_day date, amount integer)
returns void language plpgsql security invoker set search_path=public as $$
begin
 if amount is null or amount not between 1 and 10000 or drink_day is null
    or drink_day > (now() at time zone 'Europe/Istanbul')::date then
  raise exception 'Geçersiz içim kaydı';
 end if;
 update public.batches
 set remaining = remaining - amount,
     drinking_days = jsonb_set(drinking_days, array[to_char(drink_day,'YYYY-MM-DD')],
       to_jsonb(coalesce((drinking_days ->> to_char(drink_day,'YYYY-MM-DD'))::integer,0) + amount))
 where id = batch_id and bottled <= drink_day and remaining >= amount;
 if not found then raise exception 'Tarihi ve kalan stoğu kontrol et'; end if;
end;
$$;
revoke all on function public.record_drink(uuid,date,integer) from public,anon;
grant execute on function public.record_drink(uuid,date,integer) to authenticated;
