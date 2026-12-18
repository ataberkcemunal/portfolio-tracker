-- İptal ve düzeltme kayıtları. Eski hareket silinmez ve değişmez, yeni satır ona atıf yapar.
-- Geçerli defter lib/engine.ts içindeki resolve() ile hesaplanır. Var olan satırlara dokunulmaz.
begin;

alter table public.movements add column corrects text;
alter table public.movements drop constraint movements_kind_check;
alter table public.movements add constraint movements_kind_check check(kind in('Maaş','Harcama','Masraf İadesi','Transfer','Borç iadesi','Takas','Kart harcaması','Kart ödemesi','Kart açılış borcu','Alış','Satış','Fiyat','Kur','İptal'));
alter table public.movements add constraint movements_corrects_fkey foreign key(owner_id,corrects) references public.movements(owner_id,client_id);
alter table public.movements add constraint movements_corrects_check check(corrects<>client_id);
alter table public.movements add constraint movements_cancel_check check(kind<>'İptal' or (corrects is not null and counterparty is null and instrument_id is null and quantity is null and commission is null and tax is null and lot_sequence is null));
comment on column public.movements.corrects is 'İptal edilen veya düzeltilen hareketin client_id değeri.';
-- Bir hareket en çok bir kez iptal edilir ve en çok bir kez düzeltilir. Sonraki düzeltme son kayda yapılır.
create unique index movements_one_correction on public.movements(owner_id,corrects,(kind='İptal')) where corrects is not null;
-- İptal edilen kart açılışı yeniden girilebilir. Tek geçerli açılış kuralını lib/engine.ts uygular.
drop index public.movements_one_card_opening;

create or replace function public.build_book(who uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object(
  'version',p.format_version,
  'source',p.source_ref,
  'trades',coalesce((select jsonb_agg(jsonb_build_array(t.sequence::text,to_char(t.traded_on,'YYYY-MM-DD'),t.traded_at,t.time_quality,b.name,t.market,i.symbol,t.side,t.currency,t.quantity::text,t.unit_price::text,t.recorded_total::text,t.gross_amount::text,t.commission::text,t.withholding_tax::text,t.deduction_status,t.net_amount::text,t.fx_rate::text,t.note,t.source_url,t.source_quantity,case when t.closes_position then 'close' end) order by t.ordinal)
   from public.opening_trades t join public.institutions b on b.id=t.institution_id join public.instruments i on i.id=t.instrument_id where t.owner_id=who),'[]'),
  'marks',coalesce((select jsonb_agg(jsonb_build_array(i.symbol,b.name,t.currency,t.displayed_quantity::text,t.quantity::text,t.unit_cost::text,t.unit_price::text,t.cost_try::text,t.value_try::text,t.potential_tax_try::text,t.value_after_tax_try::text,t.displayed_gain_try::text,t.displayed_return::text,to_char(t.valued_on,'YYYY-MM-DD'),t.note,t.source_url) order by t.ordinal)
   from public.opening_positions t join public.institutions b on b.id=t.institution_id join public.instruments i on i.id=t.instrument_id where t.owner_id=who),'[]'),
  'cash',coalesce((select jsonb_agg(jsonb_build_array(a.name,b.name,a.currency,t.available::text,t.pending_settlement::text,t.fx_rate::text,t.value_try::text,to_char(t.valued_on,'YYYY-MM-DD'),t.note,t.source_url) order by t.ordinal)
   from public.opening_balances t join public.accounts a on a.id=t.account_id join public.institutions b on b.id=a.institution_id where t.owner_id=who),'[]'),
  'debt',coalesce((select jsonb_agg(jsonb_build_array(t.label,t.creditor,t.currency,t.principal::text,t.repaid::text,t.remaining::text,t.status,to_char(t.repaid_on,'YYYY-MM-DD'),t.note,t.source_url) order by t.ordinal)
   from public.opening_liabilities t where t.owner_id=who),'[]'),
  'flows',coalesce((select jsonb_agg(jsonb_build_array(to_char(t.occurred_on,'YYYY-MM-DD'),t.occurred_at,t.kind,t.status,b.name,t.currency,t.amount::text,t.fx_rate::text,t.period_ref,t.note,t.source_url,t.amount_try::text,t.external_flow_try::text,t.valuation_confirmed,t.value_before_try::text,t.value_after_try::text) order by t.ordinal)
   from public.opening_income t join public.institutions b on b.id=t.institution_id where t.owner_id=who),'[]'),
  'cards',coalesce((select jsonb_agg(jsonb_build_array(t.label,t.statement_month,t.category,t.amount_try::text,t.card_scope,to_char(t.transacted_on,'YYYY-MM-DD'),to_char(t.paid_on,'YYYY-MM-DD'),t.nature,t.source_url) order by t.ordinal)
   from public.opening_card_items t where t.owner_id=who),'[]'),
  'history',coalesce((select jsonb_agg(jsonb_build_array(to_char(t.valued_on,'YYYY-MM-DD'),t.assets_try::text,t.entrusted_debt_try::text,t.other_debt_try::text,t.potential_tax_try::text,t.after_debt_try::text,t.after_tax_try::text,t.realized_gain_try::text,t.open_gain_try::text,t.scope,t.note,t.source_url) order by t.ordinal)
   from public.opening_valuations t where t.owner_id=who),'[]'),
  'issues',coalesce((select jsonb_agg(jsonb_build_array(t.topic,t.status,t.detail) order by t.ordinal)
   from public.reconciliation_issues t where t.owner_id=who),'[]'),
  'diff',coalesce((select jsonb_agg(jsonb_build_array(t.section,t.record,t.field,t.local_value,t.remote_value) order by t.ordinal)
   from public.import_differences t where t.owner_id=who),'[]'),
  'events',coalesce((select jsonb_agg(jsonb_build_object('id',m.client_id,'date',to_char(m.occurred_on,'YYYY-MM-DD'),'kind',m.kind,'account',a.name,'target',coalesce(ta.name,c.name,m.counterparty,''),'amount',m.amount::text,'note',m.note)
    ||jsonb_strip_nulls(jsonb_build_object('symbol',i.symbol,'qty',m.quantity::text,'fee',m.commission::text,'tax',m.tax::text,'lot',m.lot_sequence::text,'corrects',m.corrects)) order by m.ordinal)
   from public.movements m join public.accounts a on a.id=m.account_id left join public.accounts ta on ta.id=m.target_account_id left join public.credit_cards c on c.id=m.credit_card_id left join public.instruments i on i.id=m.instrument_id where m.owner_id=who),'[]')
 ) from public.portfolios p where p.owner_id=who
$$;

create or replace function vault_app.insert_movements(who uuid,payload jsonb,known integer,next_revision integer) returns void language plpgsql set search_path='' as $$
begin
 insert into public.credit_cards(owner_id,name)
  select distinct who,e->>'target' from jsonb_array_elements(payload->'events') e where e->>'kind' like 'Kart %' on conflict do nothing;
 insert into public.instruments(owner_id,symbol)
  select distinct who,e->>'symbol' from jsonb_array_elements(payload->'events') e where e->>'symbol' is not null on conflict do nothing;
 insert into public.movements(owner_id,ordinal,revision,client_id,occurred_on,kind,account_id,target_account_id,credit_card_id,counterparty,amount,instrument_id,quantity,commission,tax,lot_sequence,note,corrects)
  select who,n,next_revision,e->>'id',(e->>'date')::date,e->>'kind',a.id,ta.id,c.id,case when ta.id is null and c.id is null then nullif(e->>'target','') end,(e->>'amount')::numeric,i.id,(e->>'qty')::numeric,(e->>'fee')::numeric,(e->>'tax')::numeric,(e->>'lot')::integer,e->>'note',e->>'corrects'
  from jsonb_array_elements(payload->'events') with ordinality x(e,n)
  left join public.accounts a on a.owner_id=who and a.name=e->>'account'
  left join public.accounts ta on ta.owner_id=who and ta.name=e->>'target' and e->>'kind'='Transfer'
  left join public.credit_cards c on c.owner_id=who and c.name=e->>'target' and e->>'kind' like 'Kart %'
  left join public.instruments i on i.owner_id=who and i.symbol=e->>'symbol'
  where n>known;
 -- Yeni hareket, kendisinden önce kaydedilmiş ve o anda geçerli olan hareketlerden eski tarihli olamaz.
 if exists(select from public.movements m join public.movements p on p.owner_id=who and p.ordinal<m.ordinal and p.kind<>'İptal' and p.occurred_on>m.occurred_on
  where m.owner_id=who and m.ordinal>known and m.corrects is null
   and not exists(select from public.movements r where r.owner_id=who and r.corrects=p.client_id and r.ordinal<m.ordinal)) then raise exception 'date order'; end if;
 -- Atıf yalnız önceki bir harekete yapılır. İptal kaydı iptal edilemez, düzeltilmiş kayıt sonradan iptal edilemez.
 if exists(select from public.movements m join public.movements p on p.owner_id=who and p.client_id=m.corrects
  where m.owner_id=who and m.ordinal>known and (p.ordinal>=m.ordinal or p.kind='İptal'
   or (m.kind='İptal' and (p.account_id<>m.account_id or p.amount<>m.amount
    or exists(select from public.movements r where r.owner_id=who and r.corrects=p.client_id and r.kind<>'İptal' and r.ordinal<m.ordinal))))) then raise exception 'correction'; end if;
end $$;

commit;
