-- 15 dakikalık fiyat arşivi ve siteden bağımsız çalışan fiyat görevi. Defter tablolarına dokunmaz.
begin;
create table public.market_bars(
 owner_id uuid not null references public.portfolios,
 instrument_id uuid not null references public.instruments,
 ends_at timestamptz not null,
 provider text not null check(provider<>''),
 price public.decimal_unsigned not null check(price>0),
 currency public.currency_code not null,
 fetched_at timestamptz not null default now(),
 primary key(instrument_id,ends_at)
);
comment on column public.market_bars.ends_at is 'Dilimin bittiği an. Fiyat, dilimin son işlem fiyatıdır.';
create index market_bars_owner on public.market_bars(owner_id,ends_at);
alter table public.market_bars enable row level security;
revoke all on public.market_bars from public,anon,authenticated;
grant select on public.market_bars to authenticated;
create policy owner_read on public.market_bars for select to authenticated using(owner_id=(select auth.uid()) and (select public.is_portfolio_owner()));
create trigger immutable before update or delete or truncate on public.market_bars for each statement execute function vault_app.reject_change();

-- Son 40 günün bütün dilimleri, daha eskilerden yalnız günün sonuncusu döner.
create function vault_app.price_archive(who uuid,since timestamptz) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object(
  'prices',coalesce((select jsonb_agg(jsonb_build_object('symbol',i.symbol,'provider',m.provider,'price',m.price::text,'currency',m.currency,'quality',m.quality,'date',to_char(m.observed_at at time zone 'Europe/Istanbul','YYYY-MM-DD')) order by m.observed_at,i.symbol)
   from public.market_prices m join public.instruments i on i.id=m.instrument_id where m.owner_id=who),'[]'),
  'fx',coalesce((select jsonb_agg(jsonb_build_object('symbol',f.base,'provider',f.provider,'price',f.rate::text,'currency',f.quote,'quality',f.quality,'date',to_char(f.observed_at at time zone 'Europe/Istanbul','YYYY-MM-DD')) order by f.observed_at,f.base)
   from public.fx_rates f where f.owner_id=who),'[]'),
  'bars',coalesce((select jsonb_agg(jsonb_build_object('symbol',i.symbol,'provider',g.provider,'currency',g.currency,'rows',g.list) order by i.symbol)
   from (select b.instrument_id,max(b.provider) provider,max(b.currency) currency,jsonb_agg(jsonb_build_array(extract(epoch from b.ends_at)::bigint,b.price::text) order by b.ends_at) list
    from (select x.*,lead(x.ends_at) over(partition by x.instrument_id order by x.ends_at) following from public.market_bars x where x.owner_id=who and (since is null or x.ends_at>since)) b
    where b.ends_at>now()-interval '40 days' or b.following is null
     or ((b.ends_at-interval '1 second') at time zone 'Europe/Istanbul')::date<>((b.following-interval '1 second') at time zone 'Europe/Istanbul')::date
    group by b.instrument_id) g join public.instruments i on i.id=g.instrument_id),'[]'))
$$;

create function vault_app.store_prices(who uuid,payload jsonb) returns integer language plpgsql set search_path='' as $$
declare n integer; total integer:=0;
begin
 if who is null then raise exception 'denied'; end if;
 if jsonb_typeof(payload->'prices') is distinct from 'array' or jsonb_typeof(payload->'fx') is distinct from 'array' or jsonb_typeof(coalesce(payload->'bars','[]')) is distinct from 'array' or length(payload::text)>3000000 then raise exception 'format'; end if;
 -- Canlı fiyat arşivlenmez. Gelecek tarih ve bilinmeyen sembol bütün işlemi geri alır.
 if exists(select from jsonb_array_elements((payload->'prices')||(payload->'fx')) e where e->>'date' is null or e->>'date'!~'^\d{4}-\d\d-\d\d$' or (e->>'date')::date>(now() at time zone 'Europe/Istanbul')::date or e->>'quality' not in('Kapanış','NAV','Resmî günlük')) then raise exception 'format'; end if;
 insert into public.market_prices(owner_id,instrument_id,provider,price,currency,quality,observed_at)
  select who,(select i.id from public.instruments i where i.owner_id=who and i.symbol=e->>'symbol'),e->>'provider',(e->>'price')::numeric,e->>'currency',e->>'quality',(e->>'date')::timestamp at time zone 'Europe/Istanbul'
  from jsonb_array_elements(payload->'prices') e on conflict do nothing;
 get diagnostics n=row_count; total:=total+n;
 insert into public.fx_rates(owner_id,base,quote,provider,rate,quality,observed_at)
  select who,e->>'symbol',e->>'currency',e->>'provider',(e->>'price')::numeric,e->>'quality',(e->>'date')::timestamp at time zone 'Europe/Istanbul'
  from jsonb_array_elements(payload->'fx') e on conflict do nothing;
 get diagnostics n=row_count; total:=total+n;
 if exists(select from jsonb_array_elements(coalesce(payload->'bars','[]')) b,jsonb_array_elements(b->'rows') r where (r->>0)::bigint>extract(epoch from now())) then raise exception 'format'; end if;
 insert into public.market_bars(owner_id,instrument_id,ends_at,provider,price,currency)
  select who,(select i.id from public.instruments i where i.owner_id=who and i.symbol=b->>'symbol'),to_timestamp((r->>0)::bigint),b->>'provider',(r->>1)::numeric,b->>'currency'
  from jsonb_array_elements(coalesce(payload->'bars','[]')) b,jsonb_array_elements(b->'rows') r on conflict do nothing;
 get diagnostics n=row_count; total:=total+n;
 return total;
end $$;

drop function public.read_prices();
create function public.read_prices(since timestamptz default null) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 -- Sahip olmayan oturum boş arşiv görür.
 return vault_app.price_archive(case when public.is_portfolio_owner() then auth.uid() end,since);
end $$;
create or replace function public.save_prices(payload jsonb) returns integer language plpgsql security definer set search_path='' as $$
begin
 if not public.is_portfolio_owner() or auth.uid() is null then raise exception 'denied'; end if;
 return vault_app.store_prices(auth.uid(),payload);
end $$;

-- Görev anahtarı veritabanında üretilir, yalnız özeti burada durur. Defteri okur, yalnız fiyat yazar.
create table vault_app.price_job(one boolean primary key default true check(one),secret_hash bytea not null);
alter table vault_app.price_job enable row level security;
revoke all on vault_app.price_job from public,anon,authenticated;
create function vault_app.job_owner(secret text) returns uuid language plpgsql stable set search_path='' as $$
declare who uuid;
begin
 select o.uid into who from vault_app.owner o,vault_app.price_job j where length(secret)>=64 and j.secret_hash=pg_catalog.sha256(pg_catalog.convert_to(secret,'UTF8'));
 if who is null then raise exception 'denied'; end if;
 return who;
end $$;
create function public.job_read(secret text) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare who uuid:=vault_app.job_owner(secret);
begin
 return jsonb_build_object('book',public.build_book(who),'archive',vault_app.price_archive(who,null));
end $$;
create function public.job_save(secret text,payload jsonb) returns integer language plpgsql security definer set search_path='' as $$
begin
 return vault_app.store_prices(vault_app.job_owner(secret),payload);
end $$;
revoke all on function public.read_prices(timestamptz),public.save_prices(jsonb),public.job_read(text),public.job_save(text,jsonb),vault_app.price_archive(uuid,timestamptz),vault_app.store_prices(uuid,jsonb),vault_app.job_owner(text) from public,anon,authenticated;
grant execute on function public.read_prices(timestamptz),public.save_prices(jsonb) to authenticated;
do $$ begin
 if exists(select from pg_roles where rolname='service_role') then
  grant execute on function public.job_read(text),public.job_save(text,jsonb) to service_role;
 end if;
end $$;
commit;
