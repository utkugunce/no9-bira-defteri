alter table public.batches add column parent_batch uuid references public.batches(id);
create index batches_parent_idx on public.batches(parent_batch) where parent_batch is not null;

create function public.bottle_portion(production uuid, portion_id uuid, bottled_on date,
  bottles integer, ml integer, sugar numeric) returns void
language plpgsql security invoker set search_path=public as $$
declare source public.batches%rowtype;
begin
 select * into strict source from public.batches where id=production for update;
 if exists(select 1 from public.batches where id=portion_id and parent_batch=production) then return; end if;
 if source.bottled is not null or source.parent_batch is not null then
  raise exception 'Şişeleme zaten tamamlandı';
 end if;
 if bottled_on is null or bottled_on < source.started or bottled_on > (now() at time zone 'Europe/Istanbul')::date
    or bottles is null or ml is null or sugar is null then raise exception 'Geçersiz şişeleme'; end if;
 insert into public.batches(id,parent_batch,name,started,"fermentDays","conditionDays",bottled,count,volume,"sugarRate",remaining)
 values(portion_id,production,source.name,source.started,source."fermentDays",source."conditionDays",bottled_on,bottles,ml,sugar,bottles);
end;
$$;
revoke all on function public.bottle_portion(uuid,uuid,date,integer,integer,numeric) from public,anon;
grant execute on function public.bottle_portion(uuid,uuid,date,integer,integer,numeric) to authenticated;
