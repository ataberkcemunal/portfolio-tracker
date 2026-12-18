-- Emanet kaydı: borç paranın hangi varlıkta durduğu. Bakiye değiştirmez, kâr ve zarar payı lib/engine.ts içinde hesaplanır.
begin;
alter table public.movements drop constraint movements_kind_check;
alter table public.movements add constraint movements_kind_check check(kind in('Maaş','Harcama','Masraf İadesi','Nema','Transfer','Borç iadesi','Emanet','Takas','Kart harcaması','Kart ödemesi','Kart açılış borcu','Alış','Satış','Fiyat','Kur','İptal'));

-- Nema ve emanet açılış öncesi tarihle de girilebilir, o kayıtlar tarih sırası kuralının dışındadır.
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
   and not (m.kind in('Nema','Emanet') and m.occurred_on<(select v.valued_on from public.opening_valuations v where v.owner_id=who order by v.ordinal desc limit 1))
   and not exists(select from public.movements r where r.owner_id=who and r.corrects=p.client_id and r.ordinal<m.ordinal)) then raise exception 'date order'; end if;
 -- Atıf yalnız önceki bir harekete yapılır. İptal kaydı iptal edilemez, düzeltilmiş kayıt sonradan iptal edilemez.
 if exists(select from public.movements m join public.movements p on p.owner_id=who and p.client_id=m.corrects
  where m.owner_id=who and m.ordinal>known and (p.ordinal>=m.ordinal or p.kind='İptal'
   or (m.kind='İptal' and (p.account_id<>m.account_id or p.amount<>m.amount
    or exists(select from public.movements r where r.owner_id=who and r.corrects=p.client_id and r.kind<>'İptal' and r.ordinal<m.ordinal))))) then raise exception 'correction'; end if;
end $$;
alter table public.movements add constraint movements_entrusted_check check(kind<>'Emanet' or instrument_id is not null);
commit;
