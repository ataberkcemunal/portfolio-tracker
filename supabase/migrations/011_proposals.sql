-- Asistanların sohbetten kayıt eklediği kapı. Önce prepare_entries, sonra read_proposal, kullanıcı onaylayınca save_proposal.
-- Hesap kurallarını supabase/functions/journal içindeki denetim çalıştırır. Yalnız önizlenen kayıt, defter o sırada değişmediyse eklenir.
begin;
create table vault_app.proposals(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references vault_app.owner(uid),
 revision integer not null,
 request jsonb not null,
 status text not null default 'Denetleniyor' check(status in('Denetleniyor','Hazır','Reddedildi','Kaydedildi')),
 entries jsonb,
 fix jsonb,
 summary jsonb,
 problem text,
 created_at timestamptz not null default now(),
 saved_revision integer
);
create table vault_app.journal_job(one boolean primary key default true check(one),secret_hash bytea not null,url text not null);
alter table vault_app.proposals enable row level security;
alter table vault_app.journal_job enable row level security;

create function vault_app.prepare_entries(request jsonb) returns uuid language plpgsql set search_path='' as $$
declare made uuid; job vault_app.journal_job;
begin
 select * into job from vault_app.journal_job;
 if not found then raise exception 'Kayıt kapısı kurulmamış'; end if;
 if jsonb_typeof(request) is distinct from 'object' or length(request::text)>100000 then raise exception 'İstek biçimi geçersiz'; end if;
 insert into vault_app.proposals(owner_id,revision,request) select owner_id,revision,prepare_entries.request from public.portfolios returning id into made;
 if made is null then raise exception 'Defter bulunamadı'; end if;
 perform net.http_post(url:=job.url,
  headers:=jsonb_build_object('Content-Type','application/json','x-job',(select decrypted_secret from vault.decrypted_secrets where name='journal_job')),
  body:=jsonb_build_object('id',made),timeout_milliseconds:=30000);
 return made;
end $$;

create function vault_app.read_proposal(proposal uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('durum',case when p.status='Hazır' and p.created_at<now()-interval '30 minutes' then 'Süresi doldu'
   when p.status='Hazır' and p.revision<>(select revision from public.portfolios where owner_id=p.owner_id) then 'Defter değişti, yeniden hazırla' else p.status end,
  'sorun',p.problem,'onizleme',p.summary) from vault_app.proposals p where p.id=proposal
$$;

create function vault_app.save_proposal(proposal uuid) returns jsonb language plpgsql set search_path='' as $$
declare p vault_app.proposals; current_revision integer; book jsonb; known integer; t public.opening_trades; c public.opening_corrections;
begin
 perform pg_advisory_xact_lock(812090);
 select * into p from vault_app.proposals where id=proposal for update;
 if not found then raise exception 'Önizleme bulunamadı'; end if;
 if p.status='Kaydedildi' then raise exception 'Bu kayıt zaten eklendi'; end if;
 if p.status<>'Hazır' then raise exception 'Kayıt denetimden geçmedi'; end if;
 if p.created_at<now()-interval '30 minutes' then raise exception 'Önizlemenin süresi doldu, yeniden hazırla'; end if;
 select revision into current_revision from public.portfolios where owner_id=p.owner_id for update;
 if current_revision is distinct from p.revision then raise exception 'Defter bu arada değişti, yeniden hazırla'; end if;
 book:=public.build_book(p.owner_id);
 update public.portfolios set revision=p.revision+1,updated_at=now() where owner_id=p.owner_id;
 if p.fix is not null then
  select * into t from public.opening_trades where owner_id=p.owner_id and sequence=(p.fix->>'seq')::integer;
  if not found then raise exception 'İşlem bulunamadı'; end if;
  insert into public.opening_corrections(owner_id,revision,trade_id,traded_on,traded_at,quantity,unit_price,gross_amount,commission,withholding_tax,net_amount,deduction_status,note)
   values(p.owner_id,p.revision+1,t.id,(p.fix->>'date')::date,p.fix->>'time',(p.fix->>'qty')::numeric,(p.fix->>'price')::numeric,(p.fix->>'gross')::numeric,(p.fix->>'fee')::numeric,(p.fix->>'tax')::numeric,(p.fix->>'net')::numeric,p.fix->>'status',p.fix->>'note') returning * into c;
  if c.quantity is null or c.gross_amount is null or c.commission is null
   or c.net_amount<>c.gross_amount+(case when t.side='Alış' then 1 else -1 end)*(c.commission+c.withholding_tax) then raise exception 'amounts'; end if;
  insert into vault_app.revisions(owner_id,revision,action,movement_count,book_sha256)
   values(p.owner_id,p.revision+1,'Düzeltme',0,pg_catalog.sha256(pg_catalog.convert_to(public.build_book(p.owner_id)::text,'UTF8')));
 else
  known:=jsonb_array_length(book->'events');
  book:=jsonb_set(book,'{events}',(book->'events')||p.entries);
  perform vault_app.insert_movements(p.owner_id,book,known,p.revision+1);
  -- Tablolardan kurulan defter önizlenenle birebir aynı değilse bütün işlem geri alınır.
  if public.build_book(p.owner_id) is distinct from book then raise exception 'lossy'; end if;
  insert into vault_app.revisions(owner_id,revision,action,movement_count,book_sha256)
   values(p.owner_id,p.revision+1,'Hareket',jsonb_array_length(p.entries),pg_catalog.sha256(pg_catalog.convert_to(book::text,'UTF8')));
 end if;
 update vault_app.proposals set status='Kaydedildi',saved_revision=p.revision+1 where id=p.id;
 return jsonb_build_object('durum','Kaydedildi','surum',p.revision+1,'kayitlar',p.summary->'kayitlar');
end $$;

-- Denetim programının okuduğu ve sonucu yazdığı uçlar. Anahtar yanlışsa hiçbir şey dönmez.
create function vault_app.check_journal_job(secret text) returns void language plpgsql stable set search_path='' as $$
begin
 if length(secret)>=64 and exists(select from vault_app.journal_job j where j.secret_hash=pg_catalog.sha256(pg_catalog.convert_to(secret,'UTF8'))) then return; end if;
 raise exception 'denied';
end $$;
create function public.proposal_read(secret text,proposal uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare p vault_app.proposals;
begin
 perform vault_app.check_journal_job(secret);
 select * into p from vault_app.proposals where id=proposal and status='Denetleniyor';
 if not found then raise exception 'denied'; end if;
 return jsonb_build_object('request',p.request,'book',public.build_book(p.owner_id),'prices',vault_app.price_archive(p.owner_id,now())->'prices');
end $$;
create function public.proposal_result(secret text,proposal uuid,result jsonb) returns boolean language plpgsql security definer set search_path='' as $$
begin
 perform vault_app.check_journal_job(secret);
 update vault_app.proposals set status=case when result ? 'problem' then 'Reddedildi' else 'Hazır' end,
  problem=result->>'problem',entries=result->'entries',fix=nullif(result->'fix','null'),summary=result->'summary' where id=proposal and status='Denetleniyor';
 return found;
end $$;
revoke all on vault_app.proposals,vault_app.journal_job from public,anon,authenticated;
revoke all on function vault_app.prepare_entries(jsonb),vault_app.read_proposal(uuid),vault_app.save_proposal(uuid),vault_app.check_journal_job(text),public.proposal_read(text,uuid),public.proposal_result(text,uuid,jsonb) from public,anon,authenticated;
do $$ begin
 if exists(select from pg_roles where rolname='service_role') then
  revoke all on vault_app.proposals,vault_app.journal_job from service_role;
  revoke all on function vault_app.prepare_entries(jsonb),vault_app.read_proposal(uuid),vault_app.save_proposal(uuid),vault_app.check_journal_job(text) from service_role;
  grant execute on function public.proposal_read(text,uuid),public.proposal_result(text,uuid,jsonb) to service_role;
 end if;
end $$;
commit;
