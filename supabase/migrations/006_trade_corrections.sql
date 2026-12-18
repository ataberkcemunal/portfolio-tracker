-- Sahip, açılış işlemlerini ekrandan düzeltir. Açılış satırı yine değişmez, her düzeltme satırın son hâlini taşır.
begin;
alter table public.opening_corrections
 add column quantity public.decimal_unsigned check(quantity>0),
 add column unit_price public.decimal_unsigned,
 add column gross_amount public.decimal_unsigned check(gross_amount>0),
 add column commission public.decimal_unsigned,
 alter column withholding_tax drop not null,
 alter column net_amount drop not null,
 alter column note drop not null,
 drop constraint opening_corrections_deduction_status_check,
 add constraint opening_corrections_deduction_status_check check(deduction_status in('Doğrulandı','Kaynaktan alındı','Hesaplandı','Tahmini','Eksik','Mutabakat bekliyor','Manuel')),
 add constraint opening_corrections_net_check check((withholding_tax is null)=(net_amount is null));
comment on table public.opening_corrections is 'Aynı işlemin son düzeltmesi geçerlidir. Boş adet, fiyat, brüt ve komisyon açılış değerini korur. Boş stopaj bilinmiyor demektir.';

create or replace function public.build_book(who uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object(
  'version',p.format_version,
  'source',p.source_ref,
  'trades',coalesce((select jsonb_agg(jsonb_build_array(t.sequence::text,to_char(coalesce(x.traded_on,t.traded_on),'YYYY-MM-DD'),case when x.id is null then t.traded_at else x.traded_at end,t.time_quality,b.name,t.market,i.symbol,t.side,t.currency,coalesce(x.quantity,t.quantity)::text,coalesce(x.unit_price,t.unit_price)::text,t.recorded_total::text,coalesce(x.gross_amount,t.gross_amount)::text,coalesce(x.commission,t.commission)::text,case when x.id is null then t.withholding_tax else x.withholding_tax end::text,coalesce(x.deduction_status,t.deduction_status),case when x.id is null then t.net_amount else x.net_amount end::text,t.fx_rate::text,case when x.id is null then t.note else x.note end,t.source_url,t.source_quantity,case when t.closes_position then 'close' end) order by t.ordinal)
   from public.opening_trades t join public.institutions b on b.id=t.institution_id join public.instruments i on i.id=t.instrument_id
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
  'events',coalesce((select jsonb_agg(jsonb_build_object('id',m.client_id,'date',to_char(m.occurred_on,'YYYY-MM-DD'),'kind',m.kind,'account',a.name,'target',coalesce(ta.name,c.name,m.counterparty,''),'amount',m.amount::text,'note',m.note)
    ||jsonb_strip_nulls(jsonb_build_object('symbol',i.symbol,'qty',m.quantity::text,'fee',m.commission::text,'tax',m.tax::text,'lot',m.lot_sequence::text,'corrects',m.corrects)) order by m.ordinal)
   from public.movements m join public.accounts a on a.id=m.account_id left join public.accounts ta on ta.id=m.target_account_id left join public.credit_cards c on c.id=m.credit_card_id left join public.instruments i on i.id=m.instrument_id where m.owner_id=who),'[]')
 ) from public.portfolios p where p.owner_id=who
$$;

-- Adet ve pozisyon mutabakatını sunucudaki lib/engine.ts denetler. Burada yetki, sürüm ve tutar ilişkisi denetlenir.
create function public.correct_trade(expected integer,seq integer,fix jsonb) returns integer language plpgsql security definer set search_path='' as $$
declare who uuid:=auth.uid(); current_revision integer; t public.opening_trades; c public.opening_corrections;
begin
 if not public.is_portfolio_owner() or who is null then raise exception 'denied'; end if;
 perform pg_advisory_xact_lock(812090);
 select revision into current_revision from public.portfolios where owner_id=who for update;
 if current_revision is null or expected is distinct from current_revision then return null; end if;
 select * into t from public.opening_trades where owner_id=who and sequence=seq;
 if not found then raise exception 'trade'; end if;
 update public.portfolios set revision=expected+1,updated_at=now() where owner_id=who;
 insert into public.opening_corrections(owner_id,revision,trade_id,traded_on,traded_at,quantity,unit_price,gross_amount,commission,withholding_tax,net_amount,deduction_status,note)
  values(who,expected+1,t.id,(fix->>'date')::date,fix->>'time',(fix->>'qty')::numeric,(fix->>'price')::numeric,(fix->>'gross')::numeric,(fix->>'fee')::numeric,(fix->>'tax')::numeric,(fix->>'net')::numeric,fix->>'status',fix->>'note') returning * into c;
 if c.quantity is null or c.gross_amount is null or c.commission is null
  or c.net_amount<>c.gross_amount+(case when t.side='Alış' then 1 else -1 end)*(c.commission+c.withholding_tax) then raise exception 'amounts'; end if;
 insert into vault_app.revisions(owner_id,revision,action,movement_count,book_sha256)
  values(who,expected+1,'Düzeltme',0,pg_catalog.sha256(pg_catalog.convert_to(public.build_book(who)::text,'UTF8')));
 return expected+1;
end $$;
revoke all on function public.correct_trade(integer,integer,jsonb) from public,anon;
grant execute on function public.correct_trade(integer,integer,jsonb) to authenticated;
-- Yönetici yolu yeni sütunları bilmez, yerini correct_trade alır.
drop function vault_app.correct_opening(uuid,integer,integer,date,text,numeric,text,text,text,text);
commit;
