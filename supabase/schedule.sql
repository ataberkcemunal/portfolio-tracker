-- 009 uygulanıp prices işlevi dağıtıldıktan sonra yönetici bağlantısıyla bir kez çalıştırılır.
-- <PROJE> yerine Supabase proje kimliği yazılır. Anahtar burada üretilir, hiçbir yerde görüntülenmez.
create extension if not exists pg_cron;
create extension if not exists pg_net;
do $$
declare secret text:=encode(extensions.gen_random_bytes(32),'hex');
begin
 perform vault.create_secret(secret,'prices_job','Fiyat görevinin çağrı anahtarı');
 insert into vault_app.price_job(secret_hash) values(sha256(convert_to(secret,'UTF8')));
end $$;
select cron.schedule('prices','*/5 * * * *',$$
 select net.http_post(
  url:='https://<PROJE>.supabase.co/functions/v1/prices',
  headers:=jsonb_build_object('Content-Type','application/json','x-job',(select decrypted_secret from vault.decrypted_secrets where name='prices_job')),
  body:=jsonb_build_object('full',extract(minute from now())<5),
  timeout_milliseconds:=60000)
$$);
