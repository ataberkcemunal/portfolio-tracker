-- Tek JSONB defteri ayrı NUMERIC tablolara taşır.
-- Uygulama sözleşmesi değişmez: journals okunur, save_journal yazılır.
-- Kâr/zarar ve bakiye hesabı burada yapılmaz. Tek hesap yeri lib/engine.ts dosyasıdır.
begin;

do $$ begin
 if (select count(*) from public.journals)>1 or exists(select from public.journals where jsonb_array_length(book->'events')>0 or revision<>1) then
  raise exception 'Defterde yeni hareket var. Önce yedek alıp ayrı bir veri geçişi hazırlayın.';
 end if;
end $$;
drop function public.save_journal(integer,jsonb);
-- Eski kayıt silinmez. Kapalı şemada salt yedek olarak durur.
drop policy owner_read on public.journals;
revoke all on public.journals from public,anon,authenticated;
alter table public.journals rename to legacy_journals;
alter table public.legacy_journals set schema vault_app;
alter table vault_app.audit rename to legacy_audit;

-- Sınırlar lib/engine.ts içindeki num() ile aynıdır. Üst sınır NaN ve Infinity değerlerini de reddeder.
create domain public.decimal_unsigned as numeric check(value>=0 and value<1e16 and scale(value)<=18);
create domain public.decimal_signed as numeric check(value>-1e16 and value<1e16 and scale(value)<=18);
create domain public.currency_code as text check(value ~ '^[A-Z]{3,5}$');
create domain public.clock_text as text check(value ~ '^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$');
comment on domain public.clock_text is 'Kaynaktaki saat hassasiyeti korunur. Eksik saniye eklenmez.';

create table public.portfolios(
 owner_id uuid primary key references vault_app.owner(uid),
 format_version integer not null check(format_version=1),
 source_ref text not null,
 revision integer not null check(revision>0),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);

-- Tanımlar
create table public.institutions(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.portfolios,
 name text not null check(name<>''),
 unique(owner_id,name)
);
create table public.accounts(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.portfolios,
 institution_id uuid not null references public.institutions,
 name text not null check(name<>''),
 currency public.currency_code not null,
 unique(owner_id,name)
);
create table public.credit_cards(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.portfolios,
 name text not null check(name<>''),
 unique(owner_id,name)
);
create table public.instruments(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.portfolios,
 symbol text not null check(symbol ~ '^[A-Z0-9.-]{1,16}$'),
 name text,
 asset_class text,
 market text,
 isin text check(isin ~ '^[A-Z]{2}[A-Z0-9]{9}\d$'),
 identity_verified boolean not null default false,
 unique(owner_id,symbol)
);
comment on column public.instruments.identity_verified is 'Kimlik doğrulanmadan sembole canlı fiyat bağlanmaz.';
create table public.instrument_aliases(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.portfolios,
 instrument_id uuid not null references public.instruments,
 source text not null check(source<>''),
 value text not null check(value<>''),
 unique(owner_id,source,value)
);

-- Açılış kayıtları. Kaynak satırların sırası ordinal ile korunur.
create table public.opening_trades(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.portfolios,
 ordinal integer not null,
 sequence integer not null check(sequence>0),
 traded_on date not null,
 traded_at public.clock_text,
 time_quality text,
 institution_id uuid not null references public.institutions,
 instrument_id uuid not null references public.instruments,
 market text,
 side text not null check(side in('Alış','Satış')),
 currency public.currency_code not null,
 quantity public.decimal_unsigned not null check(quantity>0),
 unit_price public.decimal_unsigned,
 recorded_total public.decimal_unsigned,
 gross_amount public.decimal_unsigned not null,
 commission public.decimal_unsigned not null,
 withholding_tax public.decimal_unsigned,
 deduction_status text not null check(deduction_status in('Doğrulandı','Kaynaktan alındı','Hesaplandı','Tahmini','Eksik','Mutabakat bekliyor','Manuel')),
 net_amount public.decimal_unsigned,
 fx_rate public.decimal_unsigned check(fx_rate>0),
 note text,
 source_url text,
 source_quantity text,
 closes_position boolean not null default false check(not closes_position or side='Satış'),
 unique(owner_id,ordinal),
 unique(owner_id,sequence),
 unique(owner_id,source_url)
);
comment on column public.opening_trades.withholding_tax is 'Boş değer bilinmiyor demektir. Sıfır yazılmaz.';
create table public.opening_positions(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.portfolios,
 ordinal integer not null,
 instrument_id uuid not null references public.instruments,
 institution_id uuid not null references public.institutions,
 currency public.currency_code not null,
 displayed_quantity public.decimal_unsigned not null,
 quantity public.decimal_unsigned not null,
 unit_cost public.decimal_unsigned,
 unit_price public.decimal_unsigned,
 cost_try public.decimal_unsigned not null,
 value_try public.decimal_unsigned not null,
 potential_tax_try public.decimal_unsigned,
 value_after_tax_try public.decimal_unsigned,
 displayed_gain_try public.decimal_signed,
 displayed_return public.decimal_signed,
 valued_on date not null,
 note text,
 source_url text,
 unique(owner_id,ordinal),
 unique(owner_id,instrument_id,institution_id)
);
comment on column public.opening_positions.potential_tax_try is 'Gerçekleşmiş vergi değildir. Boş değer bilinmiyor demektir.';
create table public.opening_balances(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.portfolios,
 ordinal integer not null,
 account_id uuid not null unique references public.accounts,
 available public.decimal_unsigned not null,
 pending_settlement public.decimal_unsigned not null,
 fx_rate public.decimal_unsigned check(fx_rate>0),
 value_try public.decimal_unsigned,
 valued_on date,
 note text,
 source_url text,
 unique(owner_id,ordinal)
);
create table public.opening_liabilities(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.portfolios,
 ordinal integer not null,
 label text not null,
 creditor text,
 currency public.currency_code not null,
 principal public.decimal_unsigned not null,
 repaid public.decimal_unsigned not null,
 remaining public.decimal_unsigned not null,
 status text,
 repaid_on date,
 note text,
 source_url text,
 check(remaining=principal-repaid),
 unique(owner_id,ordinal)
);
create table public.opening_income(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.portfolios,
 ordinal integer not null,
 occurred_on date not null,
 occurred_at public.clock_text,
 kind text not null check(kind<>''),
 status text not null check(status in('Gerçekleşti','Planlandı')),
 institution_id uuid not null references public.institutions,
 currency public.currency_code not null,
 amount public.decimal_unsigned not null,
 fx_rate public.decimal_unsigned check(fx_rate>0),
 period_ref text,
 note text,
 source_url text,
 amount_try public.decimal_signed,
 external_flow_try public.decimal_signed,
 valuation_confirmed boolean,
 value_before_try public.decimal_signed,
 value_after_try public.decimal_signed,
 unique(owner_id,ordinal)
);
comment on table public.opening_income is 'Teyitli bakiyeye yansımış geçmiş gelirler ve maaş planı. Bakiyeye tekrar eklenmez.';
create table public.opening_card_items(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.portfolios,
 ordinal integer not null,
 label text not null,
 statement_month text check(statement_month ~ '^\d{4}-(0[1-9]|1[0-2])(-\d\d)?$'),
 category text,
 amount_try public.decimal_signed not null,
 card_scope text,
 transacted_on date,
 paid_on date,
 nature text,
 source_url text,
 unique(owner_id,ordinal)
);
comment on table public.opening_card_items is 'Toplulaştırılmış ekstre arşivi. Güncel kart borcu değildir.';
create table public.opening_valuations(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.portfolios,
 ordinal integer not null,
 valued_on date not null,
 assets_try public.decimal_unsigned not null,
 entrusted_debt_try public.decimal_unsigned not null,
 other_debt_try public.decimal_unsigned,
 potential_tax_try public.decimal_unsigned not null,
 after_debt_try public.decimal_signed not null,
 after_tax_try public.decimal_signed not null,
 realized_gain_try public.decimal_signed,
 open_gain_try public.decimal_signed,
 scope text,
 note text,
 source_url text,
 check(after_debt_try=assets_try-entrusted_debt_try-coalesce(other_debt_try,0)),
 check(after_tax_try=after_debt_try-potential_tax_try),
 unique(owner_id,ordinal),
 unique(owner_id,valued_on)
);
create table public.reconciliation_issues(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.portfolios,
 ordinal integer not null,
 topic text not null,
 status text,
 detail text,
 unique(owner_id,ordinal)
);
create table public.import_differences(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.portfolios,
 ordinal integer not null,
 section text not null,
 record text,
 field text,
 local_value text,
 remote_value text,
 unique(owner_id,ordinal)
);

-- Açılıştan sonraki bütün hareketler. Yalnız ekleme yapılır.
create table public.movements(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.portfolios,
 ordinal integer not null,
 revision integer not null,
 client_id text not null check(length(client_id) between 1 and 120),
 occurred_on date not null,
 kind text not null check(kind in('Maaş','Harcama','Masraf İadesi','Transfer','Borç iadesi','Takas','Kart harcaması','Kart ödemesi','Kart açılış borcu','Alış','Satış','Fiyat','Kur')),
 account_id uuid not null references public.accounts,
 target_account_id uuid references public.accounts,
 credit_card_id uuid references public.credit_cards,
 counterparty text,
 amount public.decimal_unsigned not null check(amount>0),
 instrument_id uuid references public.instruments,
 quantity public.decimal_unsigned check(quantity>0),
 commission public.decimal_unsigned,
 tax public.decimal_unsigned,
 lot_sequence integer check(lot_sequence>0),
 note text not null check(length(note)<=180),
 recorded_at timestamptz not null default now(),
 check((kind='Transfer')=(target_account_id is not null)),
 check(target_account_id<>account_id),
 check((kind in('Kart harcaması','Kart ödemesi','Kart açılış borcu'))=(credit_card_id is not null)),
 check(kind not in('Alış','Satış') or (instrument_id is not null and quantity is not null and commission is not null and tax is not null)),
 check(kind<>'Fiyat' or instrument_id is not null),
 unique(owner_id,ordinal),
 unique(owner_id,client_id)
);
comment on column public.movements.tax is 'Alış ve satışta gerçekleşen stopaj, Fiyat kaydında potansiyel stopajdır.';
create unique index movements_one_card_opening on public.movements(owner_id,credit_card_id) where kind='Kart açılış borcu';
create index movements_account on public.movements(account_id);
create index movements_instrument on public.movements(instrument_id);
create index opening_trades_instrument on public.opening_trades(instrument_id,traded_on);

-- Fiyat arşivi. Yazma yolu piyasa verisi adımında eklenecek.
create table public.market_prices(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.portfolios,
 instrument_id uuid not null references public.instruments,
 provider text not null check(provider<>''),
 price public.decimal_unsigned not null check(price>0),
 currency public.currency_code not null,
 quality text not null check(quality in('Canlı','Gecikmeli','Kapanış','NAV')),
 observed_at timestamptz not null,
 fetched_at timestamptz not null default now(),
 unique(instrument_id,provider,currency,quality,observed_at)
);
create table public.fx_rates(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.portfolios,
 base public.currency_code not null,
 quote public.currency_code not null check(quote<>base),
 provider text not null check(provider<>''),
 rate public.decimal_unsigned not null check(rate>0),
 quality text not null check(quality in('Resmî günlük','Piyasa')),
 observed_at timestamptz not null,
 fetched_at timestamptz not null default now(),
 unique(owner_id,base,quote,provider,quality,observed_at)
);

-- Denetim izi. Hareketler silinmediği için her revizyon yeniden kurulabilir.
create table vault_app.revisions(
 owner_id uuid not null references vault_app.owner(uid),
 revision integer not null,
 action text not null check(action in('Açılış','Hareket')),
 movement_count integer not null,
 book_sha256 bytea not null,
 created_at timestamptz not null default now(),
 primary key(owner_id,revision)
);
alter table vault_app.revisions enable row level security;

create function vault_app.reject_change() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'Kesinleşmiş kayıt değiştirilemez: %',tg_table_name; end $$;

-- Yetkiler: anonim erişim yok, sahip yalnız okur, yazma yalnız save_journal ile yapılır.
do $$ declare t text; begin
 foreach t in array array['portfolios','institutions','accounts','credit_cards','instruments','instrument_aliases','opening_trades','opening_positions','opening_balances','opening_liabilities','opening_income','opening_card_items','opening_valuations','reconciliation_issues','import_differences','movements','market_prices','fx_rates'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant select on public.%I to authenticated',t);
  execute format('create policy owner_read on public.%I for select to authenticated using(owner_id=(select auth.uid()) and (select public.is_portfolio_owner()))',t);
 end loop;
 foreach t in array array['public.institutions','public.accounts','public.credit_cards','public.opening_trades','public.opening_positions','public.opening_balances','public.opening_liabilities','public.opening_income','public.opening_card_items','public.opening_valuations','public.reconciliation_issues','public.import_differences','public.movements','vault_app.revisions'] loop
  execute format('create trigger immutable before update or delete or truncate on %s for each statement execute function vault_app.reject_change()',t);
 end loop;
end $$;

-- Defteri tablolardan Book v1 biçiminde kurar. Çağıranın RLS yetkisiyle çalışır.
create function public.build_book(who uuid) returns jsonb language sql stable set search_path='' as $$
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
    ||jsonb_strip_nulls(jsonb_build_object('symbol',i.symbol,'qty',m.quantity::text,'fee',m.commission::text,'tax',m.tax::text,'lot',m.lot_sequence::text)) order by m.ordinal)
   from public.movements m join public.accounts a on a.id=m.account_id left join public.accounts ta on ta.id=m.target_account_id left join public.credit_cards c on c.id=m.credit_card_id left join public.instruments i on i.id=m.instrument_id where m.owner_id=who),'[]')
 ) from public.portfolios p where p.owner_id=who
$$;

create view public.journals with(security_invoker=true) as
 select p.owner_id,p.revision,public.build_book(p.owner_id) as book,p.updated_at from public.portfolios p;

create function vault_app.insert_opening(who uuid,payload jsonb) returns void language plpgsql set search_path='' as $$
begin
 insert into public.institutions(owner_id,name)
  select distinct who,n from (
   select r->>4 from jsonb_array_elements(payload->'trades') r union all
   select r->>1 from jsonb_array_elements(payload->'marks') r union all
   select r->>1 from jsonb_array_elements(payload->'cash') r union all
   select r->>4 from jsonb_array_elements(payload->'flows') r) s(n);
 insert into public.instruments(owner_id,symbol,market)
  select who,s,case when count(distinct m)=1 then max(m) end from (
   select r->>6,r->>5 from jsonb_array_elements(payload->'trades') r union all
   select r->>0,null from jsonb_array_elements(payload->'marks') r) x(s,m) group by s;
 insert into public.accounts(owner_id,institution_id,name,currency)
  select who,b.id,r->>0,r->>2 from jsonb_array_elements(payload->'cash') r
  left join public.institutions b on b.owner_id=who and b.name=r->>1;
 insert into public.opening_trades(owner_id,ordinal,sequence,traded_on,traded_at,time_quality,institution_id,market,instrument_id,side,currency,quantity,unit_price,recorded_total,gross_amount,commission,withholding_tax,deduction_status,net_amount,fx_rate,note,source_url,source_quantity,closes_position)
  select who,n,(r->>0)::integer,(r->>1)::date,r->>2,r->>3,b.id,r->>5,i.id,r->>7,r->>8,(r->>9)::numeric,(r->>10)::numeric,(r->>11)::numeric,(r->>12)::numeric,(r->>13)::numeric,(r->>14)::numeric,r->>15,(r->>16)::numeric,(r->>17)::numeric,r->>18,r->>19,r->>20,(r->>21) is not null
  from jsonb_array_elements(payload->'trades') with ordinality x(r,n)
  left join public.institutions b on b.owner_id=who and b.name=r->>4 left join public.instruments i on i.owner_id=who and i.symbol=r->>6;
 insert into public.opening_positions(owner_id,ordinal,instrument_id,institution_id,currency,displayed_quantity,quantity,unit_cost,unit_price,cost_try,value_try,potential_tax_try,value_after_tax_try,displayed_gain_try,displayed_return,valued_on,note,source_url)
  select who,n,i.id,b.id,r->>2,(r->>3)::numeric,(r->>4)::numeric,(r->>5)::numeric,(r->>6)::numeric,(r->>7)::numeric,(r->>8)::numeric,(r->>9)::numeric,(r->>10)::numeric,(r->>11)::numeric,(r->>12)::numeric,(r->>13)::date,r->>14,r->>15
  from jsonb_array_elements(payload->'marks') with ordinality x(r,n)
  left join public.institutions b on b.owner_id=who and b.name=r->>1 left join public.instruments i on i.owner_id=who and i.symbol=r->>0;
 insert into public.opening_balances(owner_id,ordinal,account_id,available,pending_settlement,fx_rate,value_try,valued_on,note,source_url)
  select who,n,a.id,(r->>3)::numeric,(r->>4)::numeric,(r->>5)::numeric,(r->>6)::numeric,(r->>7)::date,r->>8,r->>9
  from jsonb_array_elements(payload->'cash') with ordinality x(r,n) left join public.accounts a on a.owner_id=who and a.name=r->>0;
 insert into public.opening_liabilities(owner_id,ordinal,label,creditor,currency,principal,repaid,remaining,status,repaid_on,note,source_url)
  select who,n,r->>0,r->>1,r->>2,(r->>3)::numeric,(r->>4)::numeric,(r->>5)::numeric,r->>6,(r->>7)::date,r->>8,r->>9
  from jsonb_array_elements(payload->'debt') with ordinality x(r,n);
 insert into public.opening_income(owner_id,ordinal,occurred_on,occurred_at,kind,status,institution_id,currency,amount,fx_rate,period_ref,note,source_url,amount_try,external_flow_try,valuation_confirmed,value_before_try,value_after_try)
  select who,n,(r->>0)::date,r->>1,r->>2,r->>3,b.id,r->>5,(r->>6)::numeric,(r->>7)::numeric,r->>8,r->>9,r->>10,(r->>11)::numeric,(r->>12)::numeric,(r->>13)::boolean,(r->>14)::numeric,(r->>15)::numeric
  from jsonb_array_elements(payload->'flows') with ordinality x(r,n) left join public.institutions b on b.owner_id=who and b.name=r->>4;
 insert into public.opening_card_items(owner_id,ordinal,label,statement_month,category,amount_try,card_scope,transacted_on,paid_on,nature,source_url)
  select who,n,r->>0,r->>1,r->>2,(r->>3)::numeric,r->>4,(r->>5)::date,(r->>6)::date,r->>7,r->>8
  from jsonb_array_elements(payload->'cards') with ordinality x(r,n);
 insert into public.opening_valuations(owner_id,ordinal,valued_on,assets_try,entrusted_debt_try,other_debt_try,potential_tax_try,after_debt_try,after_tax_try,realized_gain_try,open_gain_try,scope,note,source_url)
  select who,n,(r->>0)::date,(r->>1)::numeric,(r->>2)::numeric,(r->>3)::numeric,(r->>4)::numeric,(r->>5)::numeric,(r->>6)::numeric,(r->>7)::numeric,(r->>8)::numeric,r->>9,r->>10,r->>11
  from jsonb_array_elements(payload->'history') with ordinality x(r,n);
 insert into public.reconciliation_issues(owner_id,ordinal,topic,status,detail)
  select who,n,r->>0,r->>1,r->>2 from jsonb_array_elements(payload->'issues') with ordinality x(r,n);
 insert into public.import_differences(owner_id,ordinal,section,record,field,local_value,remote_value)
  select who,n,r->>0,r->>1,r->>2,r->>3,r->>4 from jsonb_array_elements(payload->'diff') with ordinality x(r,n);
end $$;

create function vault_app.insert_movements(who uuid,payload jsonb,known integer,next_revision integer) returns void language plpgsql set search_path='' as $$
begin
 insert into public.credit_cards(owner_id,name)
  select distinct who,e->>'target' from jsonb_array_elements(payload->'events') e where e->>'kind' like 'Kart %' on conflict do nothing;
 insert into public.instruments(owner_id,symbol)
  select distinct who,e->>'symbol' from jsonb_array_elements(payload->'events') e where e->>'symbol' is not null on conflict do nothing;
 insert into public.movements(owner_id,ordinal,revision,client_id,occurred_on,kind,account_id,target_account_id,credit_card_id,counterparty,amount,instrument_id,quantity,commission,tax,lot_sequence,note)
  select who,n,next_revision,e->>'id',(e->>'date')::date,e->>'kind',a.id,ta.id,c.id,case when ta.id is null and c.id is null then nullif(e->>'target','') end,(e->>'amount')::numeric,i.id,(e->>'qty')::numeric,(e->>'fee')::numeric,(e->>'tax')::numeric,(e->>'lot')::integer,e->>'note'
  from jsonb_array_elements(payload->'events') with ordinality x(e,n)
  left join public.accounts a on a.owner_id=who and a.name=e->>'account'
  left join public.accounts ta on ta.owner_id=who and ta.name=e->>'target' and e->>'kind'='Transfer'
  left join public.credit_cards c on c.owner_id=who and c.name=e->>'target' and e->>'kind' like 'Kart %'
  left join public.instruments i on i.owner_id=who and i.symbol=e->>'symbol'
  where n>known;
 if exists(select from (select occurred_on,lag(occurred_on) over(order by ordinal) as before from public.movements where owner_id=who) s where before>occurred_on) then raise exception 'date order'; end if;
end $$;

create function public.save_journal(expected integer,payload jsonb) returns integer language plpgsql security definer set search_path='' as $$
declare who uuid:=auth.uid(); current_revision integer; previous jsonb; known integer:=0; k text;
begin
 if not public.is_portfolio_owner() or who is null then raise exception 'denied'; end if;
 perform pg_advisory_xact_lock(812090);
 select revision into current_revision from public.portfolios where owner_id=who for update;
 if expected is distinct from coalesce(current_revision,0) then return null; end if;
 foreach k in array array['trades','marks','cash','debt','flows','cards','history','issues','diff','events'] loop
  if jsonb_typeof(payload->k) is distinct from 'array' then raise exception 'format'; end if;
 end loop;
 if length(payload::text)>3000000 then raise exception 'format'; end if;
 if expected=0 then
  insert into public.portfolios(owner_id,format_version,source_ref,revision) values(who,(payload->>'version')::integer,payload->>'source',1);
  perform vault_app.insert_opening(who,payload);
 else
  previous:=public.build_book(who);
  known:=jsonb_array_length(previous->'events');
  if previous-'events' is distinct from payload-'events' or jsonb_array_length(payload->'events')<=known
   or exists(select from jsonb_array_elements(previous->'events') with ordinality x(item,n) where item is distinct from (payload->'events')->(n::integer-1)) then raise exception 'append only'; end if;
  update public.portfolios set revision=expected+1,updated_at=now() where owner_id=who;
 end if;
 perform vault_app.insert_movements(who,payload,known,expected+1);
 -- Tablolardan kurulan defter gelenle birebir aynı değilse bütün işlem geri alınır.
 if public.build_book(who) is distinct from payload then raise exception 'lossy'; end if;
 insert into vault_app.revisions(owner_id,revision,action,movement_count,book_sha256)
  values(who,expected+1,case when expected=0 then 'Açılış' else 'Hareket' end,jsonb_array_length(payload->'events')-known,pg_catalog.sha256(pg_catalog.convert_to(payload::text,'UTF8')));
 return expected+1;
end $$;

-- Var olan açılış defterini yeni tablolara taşır. Kısa satırlar null ile tamamlanır, değerler değişmez.
do $$ declare old record; payload jsonb; k text; width integer; begin
 for old in select * from vault_app.legacy_journals loop
  payload:=old.book;
  for k,width in select * from (values('trades',22),('marks',16),('cash',10),('debt',10),('flows',16),('cards',9),('history',12),('issues',3),('diff',5)) v loop
   payload:=jsonb_set(payload,array[k],coalesce((select jsonb_agg((select jsonb_agg(coalesce(r->i,'null')order by i) from generate_series(0,greatest(width,jsonb_array_length(r))-1) i) order by n) from jsonb_array_elements(payload->k) with ordinality x(r,n)),'[]'));
  end loop;
  insert into public.portfolios(owner_id,format_version,source_ref,revision,created_at,updated_at) values(old.owner_id,(payload->>'version')::integer,payload->>'source',old.revision,old.updated_at,old.updated_at);
  perform vault_app.insert_opening(old.owner_id,payload);
  if public.build_book(old.owner_id) is distinct from payload then raise exception 'lossy'; end if;
  insert into vault_app.revisions(owner_id,revision,action,movement_count,book_sha256,created_at)
   values(old.owner_id,old.revision,'Açılış',0,pg_catalog.sha256(pg_catalog.convert_to(payload::text,'UTF8')),old.updated_at);
 end loop;
end $$;

revoke all on public.journals from public,anon,authenticated;
grant select on public.journals to authenticated;
revoke all on function public.build_book(uuid),public.save_journal(integer,jsonb) from public,anon;
grant execute on function public.build_book(uuid),public.save_journal(integer,jsonb) to authenticated;
revoke all on all functions in schema vault_app from public,anon,authenticated;
commit;
