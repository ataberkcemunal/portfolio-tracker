-- Son anlık fiyat ve kur. Sayfa açılırken dünkü kapanış yerine en son görülen fiyat gösterilir.
-- Resmî arşive karışmaz: sembol başına tek satırdır, yenisi gelince üzerine yazılır. Defter tablolarına dokunmaz.
begin;
create table public.live_quotes(
 owner_id uuid not null references public.portfolios,
 kind text not null check(kind in('price','rate')),
 symbol text not null check(symbol ~ '^[A-Za-z0-9._-]{1,24}$'),
 provider text not null check(provider<>'' and length(provider)<=80),
 price public.decimal_unsigned not null check(price>0),
 currency public.currency_code not null,
 quality text not null check(quality in('Canlı','Gecikmeli','Kapanış')),
 observed_at timestamptz not null,
 saved_at timestamptz not null default now(),
 primary key(owner_id,kind,symbol)
);
comment on table public.live_quotes is 'Sembol başına son anlık fiyat (price) ve anlık kur (rate). Yalnız açılıştaki ilk görüntü içindir.';
alter table public.live_quotes enable row level security;
revoke all on public.live_quotes from public,anon,authenticated;
grant select on public.live_quotes to authenticated;
create policy owner_read on public.live_quotes for select to authenticated using(owner_id=(select auth.uid()) and (select public.is_portfolio_owner()));

-- Yalnız bugünün (İstanbul) kayıtları döner. Daha eskisinin yerini resmî kapanış alır.
create function public.read_live() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare who uuid:=case when public.is_portfolio_owner() then auth.uid() end;
 today date:=(now() at time zone 'Europe/Istanbul')::date;
begin
 return jsonb_build_object(
  'live',coalesce((select jsonb_agg(jsonb_build_object('symbol',q.symbol,'provider',q.provider,'price',q.price::text,'currency',q.currency,'quality',q.quality,
    'date',to_char(q.observed_at at time zone 'Europe/Istanbul','YYYY-MM-DD'),'time',to_char(q.observed_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) order by q.symbol)
   from public.live_quotes q where q.owner_id=who and q.kind='price' and (q.observed_at at time zone 'Europe/Istanbul')::date=today),'[]'),
  'rates',coalesce((select jsonb_agg(jsonb_build_object('symbol',q.symbol,'provider',q.provider,'currency',q.currency,'rows',jsonb_build_array(jsonb_build_array(floor(extract(epoch from q.observed_at))::bigint,q.price::text))) order by q.symbol)
   from public.live_quotes q where q.owner_id=who and q.kind='rate' and (q.observed_at at time zone 'Europe/Istanbul')::date=today),'[]'));
end $$;

-- Yalnız daha yeni fiyat eskisinin yerine geçer. Gelecek zaman ve bozuk satır bütün işlemi geri alır.
create function public.save_live(payload jsonb) returns integer language plpgsql security definer set search_path='' as $$
declare who uuid:=auth.uid(); n integer;
begin
 if not public.is_portfolio_owner() or who is null then raise exception 'denied'; end if;
 if jsonb_typeof(payload) is distinct from 'array' or jsonb_array_length(payload)>200 or length(payload::text)>100000 then raise exception 'format'; end if;
 if exists(select from jsonb_array_elements(payload) e where e->>'kind' is null or e->>'at' is null or e->>'at'!~'^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$' or (e->>'at')::timestamptz>now()+interval '5 minutes') then raise exception 'format'; end if;
 insert into public.live_quotes as q(owner_id,kind,symbol,provider,price,currency,quality,observed_at)
  select who,e->>'kind',e->>'symbol',e->>'provider',(e->>'price')::numeric,e->>'currency',e->>'quality',(e->>'at')::timestamptz from jsonb_array_elements(payload) e
  on conflict(owner_id,kind,symbol) do update set provider=excluded.provider,price=excluded.price,currency=excluded.currency,quality=excluded.quality,observed_at=excluded.observed_at,saved_at=now()
  where excluded.observed_at>=q.observed_at;
 get diagnostics n=row_count;
 return n;
end $$;
revoke all on function public.read_live(),public.save_live(jsonb) from public,anon,authenticated;
grant execute on function public.read_live(),public.save_live(jsonb) to authenticated;
commit;
