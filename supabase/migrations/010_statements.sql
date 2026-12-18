begin;
-- Kart ekstreleri. Defter tablolarına dokunmaz, serveti değiştirmez. Satır değişmez: düzeltme, aynı ekstrenin
-- yeni sürümünü ekler ve okuma yalnız son sürümü verir.
create table public.statements(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references vault_app.owner(uid),
 card text not null check(card<>'' and length(card)<=40),
 closes_on date not null,
 due_on date not null check(due_on>=closes_on),
 -- Önceki dönemden kalan borç eksi dönem içi ödemeler.
 carried numeric not null check(scale(carried)<=2),
 debt numeric not null check(scale(debt)<=2),
 -- Bu ekstrenin yerini aldığı toplu eski kayıtların ayı.
 replaces text check(replaces~'^\d{4}-(0[1-9]|1[0-2])$'),
 revision integer not null check(revision>0),
 added_at timestamptz not null default now(),
 unique(owner_id,card,closes_on,revision)
);
create table public.statement_lines(
 statement_id uuid not null references public.statements,
 ordinal integer not null check(ordinal>0),
 owner_id uuid not null references vault_app.owner(uid),
 happened_on date not null,
 -- Harcamanın sayıldığı ay. Taksitte ekstrenin ayı.
 month text not null check(month~'^\d{4}-(0[1-9]|1[0-2])$'),
 name text not null check(name<>'' and length(name)<=120),
 category text not null check(category<>'' and length(category)<=40),
 -- İade ve indirim eksidir.
 amount numeric not null check(amount<>0 and scale(amount)<=2),
 installment text check(installment~'^\d{1,2}/\d{1,2}$'),
 -- Nakit avans anaparası harcama değildir.
 financing boolean not null default false,
 primary key(statement_id,ordinal)
);
create index statement_lines_owner on public.statement_lines(owner_id,month);
do $$ declare t text; begin
 foreach t in array array['statements','statement_lines'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant select on public.%I to authenticated',t);
  execute format('create policy owner_read on public.%I for select to authenticated using(owner_id=(select auth.uid()) and (select public.is_portfolio_owner()))',t);
  execute format('create trigger immutable before update or delete or truncate on public.%I for each statement execute function vault_app.reject_change()',t);
 end loop;
end $$;

-- Ekstreyi yalnız veritabanı yöneticisi ekler. Satırların toplamı ekstre borcunu tutmazsa hiçbir şey yazılmaz.
create function vault_app.add_statement(payload jsonb) returns uuid language plpgsql set search_path='' as $$
declare who uuid; key uuid; next_revision integer; total numeric;
begin
 select uid into strict who from vault_app.owner;
 if jsonb_typeof(payload->'lines') is distinct from 'array' or jsonb_array_length(payload->'lines')=0 then raise exception 'format'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('statements'));
 select coalesce(max(s.revision),0)+1 into next_revision from public.statements s where s.owner_id=who and s.card=payload->>'card' and s.closes_on=(payload->>'closes_on')::date;
 -- Aynı ekstre yanlışlıkla ikinci kez eklenmez, düzeltme açıkça istenir.
 if next_revision>1 and (payload->>'correction')::boolean is distinct from true then raise exception 'duplicate'; end if;
 select sum((l->>'amount')::numeric) into total from jsonb_array_elements(payload->'lines') l;
 if (payload->>'carried')::numeric+total is distinct from (payload->>'debt')::numeric then raise exception 'total'; end if;
 insert into public.statements(owner_id,card,closes_on,due_on,carried,debt,replaces,revision)
  values(who,payload->>'card',(payload->>'closes_on')::date,(payload->>'due_on')::date,(payload->>'carried')::numeric,(payload->>'debt')::numeric,payload->>'replaces',next_revision) returning id into key;
 insert into public.statement_lines(statement_id,ordinal,owner_id,happened_on,month,name,category,amount,installment,financing)
  select key,n,who,(l->>'date')::date,case when l->>'installment' is null then substr(l->>'date',1,7) else to_char((payload->>'closes_on')::date,'YYYY-MM') end,
   l->>'name',l->>'category',(l->>'amount')::numeric,l->>'installment',coalesce((l->>'financing')::boolean,false)
  from jsonb_array_elements(payload->'lines') with ordinality x(l,n);
 return key;
end $$;
revoke all on function vault_app.add_statement(jsonb) from public,anon,authenticated;

-- Harcama düzenlemeleri. İlk kayıt ve önceki düzenlemeler silinmez, okuma son düzenlemeyi verir.
-- target: card:<toplu kaydın sırası> veya line:<ekstre>:<satır>.
create table public.expense_edits(
 id bigint generated always as identity primary key,
 owner_id uuid not null references vault_app.owner(uid),
 target text not null check(target~'^(card:\d+|line:[0-9a-f-]{36}:\d+)$'),
 name text not null check(name<>'' and length(name)<=120),
 category text not null check(category<>'' and length(category)<=40),
 amount numeric not null check(amount<>0 and scale(amount)<=2),
 excluded boolean not null,
 edited_at timestamptz not null default now()
);
create index expense_edits_target on public.expense_edits(owner_id,target,id desc);
alter table public.expense_edits enable row level security;
revoke all on public.expense_edits from public,anon,authenticated;
grant select on public.expense_edits to authenticated;
create policy owner_read on public.expense_edits for select to authenticated using(owner_id=(select auth.uid()) and (select public.is_portfolio_owner()));
create trigger immutable before update or delete or truncate on public.expense_edits for each statement execute function vault_app.reject_change();

create function public.read_spending() returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object(
 'statements',(select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'card',s.card,'closes',to_char(s.closes_on,'YYYY-MM-DD'),'due',to_char(s.due_on,'YYYY-MM-DD'),'debt',s.debt::text,'replaces',s.replaces,
  'lines',(select jsonb_agg(jsonb_build_object('date',to_char(l.happened_on,'YYYY-MM-DD'),'month',l.month,'name',l.name,'category',l.category,'amount',l.amount::text,'installment',l.installment,'financing',l.financing) order by l.ordinal)
   from public.statement_lines l where l.statement_id=s.id)) order by s.closes_on,s.card),'[]')
  from public.statements s
  where not exists(select from public.statements n where n.owner_id=s.owner_id and n.card=s.card and n.closes_on=s.closes_on and n.revision>s.revision)),
 'edits',(select coalesce(jsonb_agg(jsonb_build_object('target',e.target,'name',e.name,'category',e.category,'amount',e.amount::text,'excluded',e.excluded)),'[]')
  from (select distinct on(x.target) x.* from public.expense_edits x order by x.target,x.id desc) e),
 'seen',(select coalesce(max(x.id),0) from public.expense_edits x))
$$;
-- seen, ekranın gördüğü son düzenlemedir. Arada başka cihazdan düzenleme yapıldıysa hiçbir şey yazılmaz.
create function public.save_expense_edits(payload jsonb) returns integer language plpgsql security definer set search_path='' as $$
declare who uuid:=auth.uid(); n integer;
begin
 if not public.is_portfolio_owner() or who is null then raise exception 'denied'; end if;
 if jsonb_typeof(payload->'edits') is distinct from 'array' or jsonb_array_length(payload->'edits') not between 1 and 1000 then raise exception 'format'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('expense_edits'));
 if (payload->>'seen')::bigint is distinct from (select coalesce(max(x.id),0) from public.expense_edits x where x.owner_id=who) then raise exception 'conflict'; end if;
 if exists(select from jsonb_array_elements(payload->'edits') e
  where not exists(select from public.opening_card_items c where c.owner_id=who and 'card:'||c.ordinal=e->>'target')
   and not exists(select from public.statement_lines l where l.owner_id=who and 'line:'||l.statement_id||':'||l.ordinal=e->>'target')) then raise exception 'target'; end if;
 insert into public.expense_edits(owner_id,target,name,category,amount,excluded)
  select who,e->>'target',e->>'name',e->>'category',(e->>'amount')::numeric,(e->>'excluded')::boolean from jsonb_array_elements(payload->'edits') e;
 get diagnostics n=row_count;
 return n;
end $$;
revoke all on function public.read_spending(),public.save_expense_edits(jsonb) from public,anon,authenticated;
grant execute on function public.read_spending(),public.save_expense_edits(jsonb) to authenticated;
commit;
