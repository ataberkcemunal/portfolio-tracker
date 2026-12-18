-- Site ve zamanlanmış görev aynı satır doğrulamasını kullanır. Sahip çağırandan alınmaz.
begin;
create function vault_app.store_live(who uuid,payload jsonb) returns integer language plpgsql set search_path='' as $$
declare n integer;
begin
 if who is null then raise exception 'denied'; end if;
 if jsonb_typeof(payload) is distinct from 'array' or jsonb_array_length(payload)>200 or length(payload::text)>100000 then raise exception 'format'; end if;
 if exists(select from jsonb_array_elements(payload) e where e->>'kind' is null or e->>'at' is null or e->>'at'!~'^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$' or (e->>'at')::timestamptz>now()+interval '5 minutes') then raise exception 'format'; end if;
 insert into public.live_quotes as q(owner_id,kind,symbol,provider,price,currency,quality,observed_at)
  select who,e->>'kind',e->>'symbol',e->>'provider',(e->>'price')::numeric,e->>'currency',e->>'quality',(e->>'at')::timestamptz from jsonb_array_elements(payload) e
  on conflict(owner_id,kind,symbol) do update set provider=excluded.provider,price=excluded.price,currency=excluded.currency,quality=excluded.quality,observed_at=excluded.observed_at,saved_at=now()
  where excluded.observed_at>q.observed_at or (excluded.observed_at=q.observed_at and excluded.price<>q.price);
 get diagnostics n=row_count;
 return n;
end $$;
revoke all on function vault_app.store_live(uuid,jsonb) from public,anon,authenticated,service_role;

create or replace function public.save_live(payload jsonb) returns integer language plpgsql security definer set search_path='' as $$
begin
 if not public.is_portfolio_owner() then raise exception 'denied'; end if;
 return vault_app.store_live(auth.uid(),payload);
end $$;

-- Eski görev yalnız arşivi gönderir. Yeni görev önbelleği ayrı çağrıda yazar.
create or replace function public.job_save(secret text,payload jsonb) returns integer language plpgsql security definer set search_path='' as $$
declare who uuid:=vault_app.job_owner(secret);
begin
 if payload ? 'live' then
  return vault_app.store_live(who,payload->'live');
 end if;
 return vault_app.store_prices(who,payload);
end $$;
commit;
