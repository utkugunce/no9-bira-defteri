create function public.edit_brew(target uuid, fields jsonb)
returns void language plpgsql security invoker set search_path=public as $$
declare
 b public.batches%rowtype;
 start_day date := (fields->>'started')::date;
 bottle_day date := (fields->>'bottled')::date;
 local_day date := (now() at time zone 'Europe/Istanbul')::date;
 new_count integer := (fields->>'count')::integer;
begin
 select * into strict b from public.batches where id=target for update;
 if start_day is null or start_day>local_day or start_day>coalesce(bottle_day,local_day)
    or (b.bottled is null)<>(bottle_day is null)
    or bottle_day>local_day or exists(select 1 from jsonb_object_keys(b.drinking_days) d where d::date<bottle_day)
    or exists(select 1 from public.batches where parent_batch=target and bottled<start_day)
 then raise exception 'Geçersiz tarih'; end if;
 update public.batches set name=trim(fields->>'name'),started=start_day,
 "fermentDays"=(fields->>'fermentDays')::integer,"conditionDays"=(fields->>'conditionDays')::integer,
 bottled=bottle_day,count=new_count,remaining=new_count-(b.count-b.remaining),
 volume=(fields->>'volume')::integer,"sugarRate"=(fields->>'sugarRate')::numeric where id=target;
 if b.parent_batch is null then
  update public.batches set name=trim(fields->>'name'),started=start_day,"fermentDays"=(fields->>'fermentDays')::integer where parent_batch=target;
 end if;
end;
$$;
create function public.delete_brew(target uuid, expected_parts integer)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.brewery_members where user_id=auth.uid()) then raise exception 'Erişim yok'; end if;
 perform 1 from public.batches where id=target for update;
 if not found or (select count(*) from public.batches where parent_batch=target)<>expected_parts then raise exception 'Parti değişti'; end if;
 delete from public.batches where parent_batch=target;
 delete from public.batches where id=target;
end;
$$;
revoke all on function public.edit_brew(uuid,jsonb),public.delete_brew(uuid,integer) from public,anon;
grant execute on function public.edit_brew(uuid,jsonb),public.delete_brew(uuid,integer) to authenticated;
