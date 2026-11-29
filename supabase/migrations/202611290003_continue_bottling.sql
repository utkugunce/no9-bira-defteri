create function public.continue_bottling(production uuid, portion_id uuid)
returns void language plpgsql security invoker set search_path=public as $$
declare source public.batches%rowtype;
begin
 select * into strict source from public.batches where id=production for update;
 if exists(select 1 from public.batches where id=portion_id and parent_batch=production) then return; end if;
 if source.parent_batch is not null or source.bottled is null then
  raise exception 'Bu şişeleme zaten açık veya ayrı bir kısım';
 end if;
 insert into public.batches(id,parent_batch,name,started,"fermentDays","conditionDays",bottled,count,volume,"sugarRate",remaining,drinking_days)
 values(portion_id,production,source.name,source.started,source."fermentDays",source."conditionDays",source.bottled,source.count,source.volume,source."sugarRate",source.remaining,source.drinking_days);
 update public.batches set bottled=null,count=null,volume=null,"sugarRate"=null,remaining=null,drinking_days='{}'::jsonb where id=production;
end;
$$;
revoke all on function public.continue_bottling(uuid,uuid) from public,anon;
grant execute on function public.continue_bottling(uuid,uuid) to authenticated;
