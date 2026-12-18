begin;
alter table public.movements drop constraint movements_kind_check;
alter table public.movements add constraint movements_kind_check check(kind in('Maaş','Harcama','Masraf İadesi','Nema','Transfer','Döviz Alım/Satım','Borç iadesi','Emanet','Takas','Kuruş farkı','Kart harcaması','Kart ödemesi','Kart açılış borcu','Alış','Satış','Fiyat','Kur','İptal'));
alter table public.movements add constraint movements_reconciliation_check check (
 kind <> 'Kuruş farkı' or (
  amount = 0.01 and counterparty is not null and counterparty in ('Artış','Azalış')
  and note is not null and length(regexp_replace(btrim(note),'^[0-9]{2}:[0-9]{2}[[:space:]]*','')) >= 8
  and instrument_id is null and quantity is null and commission is null and tax is null and lot_sequence is null
 ));

-- İptal veya düzeltme ile geçersizleşen kayıtlar günlük hakkı tüketmez.
create function vault_app.check_reconciliation() returns trigger language plpgsql set search_path='' as $$
begin
 if exists (
  select from public.movements m
  where m.kind='Kuruş farkı' and m.owner_id in (select owner_id from inserted where kind='Kuruş farkı')
   and not exists (select from public.movements r where r.owner_id=m.owner_id and r.corrects=m.client_id)
  group by m.owner_id,m.account_id,m.occurred_on having count(*)>1
 ) then raise exception 'duplicate reconciliation'; end if;
 return null;
end $$;
revoke all on function vault_app.check_reconciliation() from public, anon, authenticated;
create trigger movements_reconciliation after insert on public.movements
 referencing new table as inserted for each statement execute function vault_app.check_reconciliation();
commit;
