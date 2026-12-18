-- Fiyat arşivine yazma ve okuma yolu. Defter tablolarına dokunmaz.
-- Yazma yalnız sahip oturumu ve sunucu anahtarıyla, yalnız ekleme olarak yapılır.
begin;

comment on column public.market_prices.observed_at is 'Kapanış ve NAV kayıtlarında fiyatın ait olduğu günün İstanbul saatiyle başlangıcıdır.';

create function public.read_prices() returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object(
  'prices',coalesce((select jsonb_agg(jsonb_build_object('symbol',i.symbol,'provider',m.provider,'price',m.price::text,'currency',m.currency,'quality',m.quality,'date',to_char(m.observed_at at time zone 'Europe/Istanbul','YYYY-MM-DD')) order by m.observed_at,i.symbol)
   from public.market_prices m join public.instruments i on i.id=m.instrument_id),'[]'),
  'fx',coalesce((select jsonb_agg(jsonb_build_object('symbol',f.base,'provider',f.provider,'price',f.rate::text,'currency',f.quote,'quality',f.quality,'date',to_char(f.observed_at at time zone 'Europe/Istanbul','YYYY-MM-DD')) order by f.observed_at,f.base)
   from public.fx_rates f),'[]'))
$$;

create function public.save_prices(payload jsonb) returns integer language plpgsql security definer set search_path='' as $$
declare who uuid:=auth.uid(); added integer; total integer;
begin
 if not public.is_portfolio_owner() or who is null then raise exception 'denied'; end if;
 if jsonb_typeof(payload->'prices') is distinct from 'array' or jsonb_typeof(payload->'fx') is distinct from 'array' or length(payload::text)>1000000 then raise exception 'format'; end if;
 -- Canlı fiyat arşivlenmez. Gelecek tarih ve bilinmeyen sembol bütün işlemi geri alır.
 if exists(select from jsonb_array_elements((payload->'prices')||(payload->'fx')) e where e->>'date' is null or e->>'date'!~'^\d{4}-\d\d-\d\d$' or (e->>'date')::date>(now() at time zone 'Europe/Istanbul')::date or e->>'quality' not in('Kapanış','NAV','Resmî günlük')) then raise exception 'format'; end if;
 insert into public.market_prices(owner_id,instrument_id,provider,price,currency,quality,observed_at)
  select who,(select i.id from public.instruments i where i.owner_id=who and i.symbol=e->>'symbol'),e->>'provider',(e->>'price')::numeric,e->>'currency',e->>'quality',(e->>'date')::timestamp at time zone 'Europe/Istanbul'
  from jsonb_array_elements(payload->'prices') e on conflict do nothing;
 get diagnostics total=row_count;
 insert into public.fx_rates(owner_id,base,quote,provider,rate,quality,observed_at)
  select who,e->>'symbol',e->>'currency',e->>'provider',(e->>'price')::numeric,e->>'quality',(e->>'date')::timestamp at time zone 'Europe/Istanbul'
  from jsonb_array_elements(payload->'fx') e on conflict do nothing;
 get diagnostics added=row_count;
 return total+added;
end $$;

revoke all on function public.read_prices(),public.save_prices(jsonb) from public,anon;
grant execute on function public.read_prices(),public.save_prices(jsonb) to authenticated;

commit;
