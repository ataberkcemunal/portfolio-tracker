-- Nakit bir ödeme kaynağıdır. Eski hareket ve hesaplar değişmez.
begin;
alter table public.accounts add constraint accounts_reserved_cash check(name <> 'Nakit');
alter table public.movements alter column account_id drop not null,
 add constraint movements_cash_source check(account_id is not null or
   (kind in ('Harcama','İptal') and (kind='İptal' or counterparty is not null)
    and instrument_id is null and quantity is null and commission is null and tax is null and lot_sequence is null));
create or replace function public.build_book(who uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object(
  'version',p.format_version,
  'source',p.source_ref,
  'trades',coalesce((select jsonb_agg(jsonb_build_array(t.sequence::text,to_char(coalesce(x.traded_on,t.traded_on),'YYYY-MM-DD'),case when x.id is null then t.traded_at else x.traded_at end,t.time_quality,b.name,t.market,i.symbol,t.side,t.currency,coalesce(x.quantity,t.quantity)::text,coalesce(x.unit_price,t.unit_price)::text,t.recorded_total::text,coalesce(x.gross_amount,t.gross_amount)::text,coalesce(x.commission,t.commission)::text,case when x.id is null then t.withholding_tax else x.withholding_tax end::text,coalesce(x.deduction_status,t.deduction_status),case when x.id is null then t.net_amount else x.net_amount end::text,coalesce(t.fx_rate,r.rate)::text,case when x.id is null then t.note else x.note end,t.source_url,t.source_quantity,case when t.closes_position then 'close' end) order by t.ordinal)
   from public.opening_trades t left join public.trade_rates r on r.owner_id=t.owner_id and r.sequence=t.sequence join public.institutions b on b.id=t.institution_id join public.instruments i on i.id=t.instrument_id
    left join lateral (select c.* from public.opening_corrections c where c.trade_id=t.id order by c.revision desc limit 1) x on true where t.owner_id=who),'[]'),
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
  'issues',coalesce((select jsonb_agg(jsonb_build_array(t.topic,case when x.resolution is null then t.status else 'Çözüldü' end,coalesce(x.resolution,t.detail)) order by t.ordinal)
   from public.reconciliation_issues t
    left join lateral (select c.resolution from public.opening_corrections c where c.issue_id=t.id order by c.revision desc limit 1) x on true where t.owner_id=who),'[]'),
  'diff',coalesce((select jsonb_agg(jsonb_build_array(t.section,t.record,t.field,t.local_value,t.remote_value) order by t.ordinal)
   from public.import_differences t where t.owner_id=who),'[]'),
  'events',coalesce((select jsonb_agg(jsonb_build_object('id',m.client_id,'date',to_char(m.occurred_on,'YYYY-MM-DD'),'kind',m.kind,'account',coalesce(a.name,'Nakit'),'target',coalesce(ta.name,c.name,m.counterparty,''),'amount',m.amount::text,'note',m.note)
    ||jsonb_strip_nulls(jsonb_build_object('tradeFx',r.rate::text,'fxSource',r.source,'received',m.received_amount::text,'rate',m.exchange_rate::text,'symbol',i.symbol,'qty',m.quantity::text,'fee',m.commission::text,'tax',m.tax::text,'lot',m.lot_sequence::text,'corrects',m.corrects)) order by m.ordinal)
   from public.movements m left join public.trade_rates r on r.owner_id=m.owner_id and r.client_id=m.client_id left join public.accounts a on a.id=m.account_id left join public.accounts ta on ta.id=m.target_account_id left join public.credit_cards c on c.id=m.credit_card_id left join public.instruments i on i.id=m.instrument_id where m.owner_id=who),'[]')
 ) from public.portfolios p where p.owner_id=who
$$;
create or replace function vault_app.insert_movements(who uuid,payload jsonb,known integer,next_revision integer) returns void language plpgsql set search_path='' as $$
begin
 insert into public.credit_cards(owner_id,name)
  select distinct who,e->>'target' from jsonb_array_elements(payload->'events') e where e->>'kind' like 'Kart %' on conflict do nothing;
 insert into public.instruments(owner_id,symbol)
  select distinct who,e->>'symbol' from jsonb_array_elements(payload->'events') e where e->>'symbol' is not null on conflict do nothing;
 -- Yalnız açıkça belirtilen Nakit kaynağı hesapsız olabilir.
 if exists(select from jsonb_array_elements(payload->'events') with ordinality x(e,n)
   where n>known and (e->>'account' is distinct from 'Nakit')
     and not exists(select from public.accounts a where a.owner_id=who and a.name=e->>'account'))
 then raise exception 'unknown account'; end if;
 insert into public.movements(owner_id,ordinal,revision,client_id,occurred_on,kind,account_id,target_account_id,credit_card_id,counterparty,amount,instrument_id,quantity,commission,tax,lot_sequence,note,corrects,received_amount,exchange_rate)
  select who,n,next_revision,e->>'id',(e->>'date')::date,e->>'kind',a.id,ta.id,c.id,case when ta.id is null and c.id is null then nullif(e->>'target','') end,(e->>'amount')::numeric,i.id,(e->>'qty')::numeric,(e->>'fee')::numeric,(e->>'tax')::numeric,(e->>'lot')::integer,e->>'note',e->>'corrects',(e->>'received')::numeric,(e->>'rate')::numeric
  from jsonb_array_elements(payload->'events') with ordinality x(e,n)
  left join public.accounts a on a.owner_id=who and a.name=e->>'account'
  left join public.accounts ta on ta.owner_id=who and ta.name=e->>'target' and e->>'kind' in ('Transfer','Döviz Alım/Satım')
  left join public.credit_cards c on c.owner_id=who and c.name=e->>'target' and e->>'kind' like 'Kart %'
  left join public.instruments i on i.owner_id=who and i.symbol=e->>'symbol'
  where n>known;
 insert into public.trade_rates(owner_id,revision,client_id,rate,source)
  select who,next_revision,e->>'id',(e->>'tradeFx')::numeric,e->>'fxSource'
  from jsonb_array_elements(payload->'events') with ordinality x(e,n)
  join public.accounts a on a.owner_id=who and a.name=e->>'account'
  where n>known and e->>'kind' in ('Alış','Satış') and a.currency<>'TRY' and e ? 'tradeFx';
 -- Hesapların para birimi ve beyan edilen kur, iki tutarla uyuşmalı.
 if exists(select from public.movements m join public.accounts a on a.id=m.account_id
  join public.accounts t on t.id=m.target_account_id
  where m.owner_id=who and m.ordinal>known and m.kind='Döviz Alım/Satım'
    and (a.currency=t.currency or case when t.currency='TRY'
      then round(m.amount*m.exchange_rate,greatest(2,min_scale(m.received_amount)))<>m.received_amount
      else round(m.received_amount*m.exchange_rate,greatest(2,min_scale(m.amount)))<>m.amount end))
 then raise exception 'exchange'; end if;
 -- Yeni hareket, kendisinden önce kaydedilmiş ve o anda geçerli olan hareketlerden eski tarihli olamaz.
 if exists(select from public.movements m join public.movements p on p.owner_id=who and p.ordinal<m.ordinal and p.kind<>'İptal' and p.account_id is not null and p.occurred_on>m.occurred_on
  where m.owner_id=who and m.ordinal>known and m.corrects is null and m.account_id is not null
   and not (m.kind in('Nema','Emanet','Harcama') and m.occurred_on<(select v.valued_on from public.opening_valuations v where v.owner_id=who order by v.ordinal desc limit 1))
   and not exists(select from public.movements r where r.owner_id=who and r.corrects=p.client_id and r.ordinal<m.ordinal)) then raise exception 'date order'; end if;
 -- Atıf yalnız önceki bir harekete yapılır. İptal kaydı iptal edilemez, düzeltilmiş kayıt sonradan iptal edilemez.
 if exists(select from public.movements m join public.movements p on p.owner_id=who and p.client_id=m.corrects
  where m.owner_id=who and m.ordinal>known and (p.ordinal>=m.ordinal or p.kind='İptal'
   or (m.kind='İptal' and (p.account_id is distinct from m.account_id or p.amount<>m.amount
    or exists(select from public.movements r where r.owner_id=who and r.corrects=p.client_id and r.kind<>'İptal' and r.ordinal<m.ordinal))))) then raise exception 'correction'; end if;
end $$;
commit;
