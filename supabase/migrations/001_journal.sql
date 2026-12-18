begin;
create schema if not exists vault_app;
revoke all on schema vault_app from public, anon, authenticated;
create table vault_app.owner (singleton boolean primary key default true check(singleton), gate_hash bytea not null, uid uuid unique not null references auth.users(id));
alter table vault_app.owner enable row level security;
create function public.is_portfolio_owner() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from vault_app.owner where uid=auth.uid() and gate_hash=pg_catalog.sha256(pg_catalog.convert_to(nullif(current_setting('request.headers',true)::jsonb->>'x-portfolio-gate',''),'UTF8')))
$$;
revoke all on function public.is_portfolio_owner() from public,anon;
grant execute on function public.is_portfolio_owner() to authenticated;
create table public.journals(owner_id uuid primary key references vault_app.owner(uid),revision integer not null,book jsonb not null,updated_at timestamptz not null default now());
alter table public.journals enable row level security;
revoke all on public.journals from anon,authenticated,public;
grant select on public.journals to authenticated;
create policy owner_read on public.journals for select to authenticated using (owner_id=(select auth.uid()) and (select public.is_portfolio_owner()));
create table vault_app.audit(id uuid primary key default gen_random_uuid(),owner_id uuid not null,revision integer not null,created_at timestamptz default now(),book jsonb not null,unique(owner_id,revision));
alter table vault_app.audit enable row level security;
create function public.save_journal(expected integer,payload jsonb) returns integer language plpgsql security definer set search_path='' as $$
declare who uuid:=auth.uid(); previous public.journals;
begin
 if not public.is_portfolio_owner() or who is null then raise exception 'denied'; end if;
 perform pg_advisory_xact_lock(812090);
 select * into previous from public.journals where owner_id=who for update;
 if expected is distinct from coalesce(previous.revision,0) then return null; end if;
 if jsonb_typeof(payload->'events') is distinct from 'array' or jsonb_typeof(payload->'trades') is distinct from 'array' or length(payload::text)>3000000 then raise exception 'format';end if;
 if expected>0 and (previous.book-'events' <> payload-'events' or jsonb_array_length(payload->'events')<=jsonb_array_length(previous.book->'events') or exists(select from jsonb_array_elements(previous.book->'events') with ordinality as x(item,idx) where item is distinct from (payload->'events')->(idx::int-1))) then raise exception 'append only';end if;
 insert into public.journals values(who,expected+1,payload,now()) on conflict(owner_id) do update set book=excluded.book,revision=excluded.revision,updated_at=now();
 insert into vault_app.audit(owner_id,revision,book) values(who,expected+1,payload);
 return expected+1;
end $$;
revoke all on function public.save_journal(integer,jsonb) from public,anon;
grant execute on function public.save_journal(integer,jsonb) to authenticated;
insert into storage.buckets(id,name,public) values('portfolio-statements','portfolio-statements',false) on conflict(id) do update set public=false;
create policy statements_read on storage.objects for select to authenticated using(bucket_id='portfolio-statements' and (select public.is_portfolio_owner()) and (storage.foldername(name))[1]=auth.uid()::text);
create policy statements_add on storage.objects for insert to authenticated with check(bucket_id='portfolio-statements' and (select public.is_portfolio_owner()) and (storage.foldername(name))[1]=auth.uid()::text);
commit;
