-- Açılış işlemlerinin sonradan öğrenilen alanları. Açılış satırı değişmez, düzeltme ayrı satırda durur.
begin;
create table public.opening_corrections(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.portfolios,
 revision integer not null,
 trade_id uuid not null references public.opening_trades,
 traded_on date not null,
 traded_at public.clock_text,
 withholding_tax public.decimal_unsigned not null,
 net_amount public.decimal_unsigned not null,
 deduction_status text not null check(deduction_status in('Doğrulandı','Hesaplandı','Manuel')),
 note text not null check(note<>''),
 issue_id uuid references public.reconciliation_issues,
 resolution text check(resolution<>''),
 recorded_at timestamptz not null default now(),
 check((issue_id is null)=(resolution is null)),
 unique(owner_id,revision)
);
comment on table public.opening_corrections is 'Aynı işlemin son düzeltmesi geçerlidir. Adet, fiyat ve brüt tutar düzeltilemez.';
create index opening_corrections_trade on public.opening_corrections(trade_id);
create index opening_corrections_issue on public.opening_corrections(issue_id);
alter table public.opening_corrections enable row level security;
revoke all on public.opening_corrections from public,anon,authenticated;
grant select on public.opening_corrections to authenticated;
create policy owner_read on public.opening_corrections for select to authenticated using(owner_id=(select auth.uid()) and (select public.is_portfolio_owner()));
create trigger immutable before update or delete or truncate on public.opening_corrections for each statement execute function vault_app.reject_change();
alter table vault_app.revisions drop constraint revisions_action_check;
alter table vault_app.revisions add constraint revisions_action_check check(action in('Açılış','Hareket','Düzeltme'));

create or replace function public.build_book(who uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object(
  'version',p.format_version,
  'source',p.source_ref,
  'trades',coalesce((select jsonb_agg(jsonb_build_array(t.sequence::text,to_char(coalesce(x.traded_on,t.traded_on),'YYYY-MM-DD'),coalesce(x.traded_at,t.traded_at),t.time_quality,b.name,t.market,i.symbol,t.side,t.currency,t.quantity::text,t.unit_price::text,t.recorded_total::text,t.gross_amount::text,t.commission::text,coalesce(x.withholding_tax,t.withholding_tax)::text,coalesce(x.deduction_status,t.deduction_status),coalesce(x.net_amount,t.net_amount)::text,t.fx_rate::text,coalesce(x.note,t.note),t.source_url,t.source_quantity,case when t.closes_position then 'close' end) order by t.ordinal)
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

-- Yalnız yönetici bağlantısından çağrılır. Sürüm denetimi ve denetim izi save_journal ile aynıdır.
create function vault_app.correct_opening(who uuid,expected integer,seq integer,sold_on date,sold_at text,tax numeric,status text,reason text,topic_name text default null,outcome text default null) returns integer language plpgsql set search_path='' as $$
declare t public.opening_trades; issue uuid;
begin
 perform pg_advisory_xact_lock(812090);
 perform from public.portfolios where owner_id=who and revision=expected for update;
 if not found then raise exception 'revision'; end if;
 select * into t from public.opening_trades where owner_id=who and sequence=seq;
 if not found or t.side<>'Satış' then raise exception 'trade'; end if;
 if topic_name is not null then
  select id into strict issue from public.reconciliation_issues where owner_id=who and topic=topic_name;
 end if;
 update public.portfolios set revision=expected+1,updated_at=now() where owner_id=who;
 insert into public.opening_corrections(owner_id,revision,trade_id,traded_on,traded_at,withholding_tax,net_amount,deduction_status,note,issue_id,resolution)
  values(who,expected+1,t.id,sold_on,sold_at,tax,t.gross_amount-t.commission-tax,status,reason,issue,outcome);
 insert into vault_app.revisions(owner_id,revision,action,movement_count,book_sha256)
  values(who,expected+1,'Düzeltme',0,pg_catalog.sha256(pg_catalog.convert_to(public.build_book(who)::text,'UTF8')));
 return expected+1;
end $$;
revoke all on function vault_app.correct_opening(uuid,integer,integer,date,text,numeric,text,text,text,text) from public,anon,authenticated;
commit;
