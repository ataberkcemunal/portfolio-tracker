-- 011 uygulanıp journal işlevi dağıtıldıktan sonra yönetici bağlantısıyla bir kez çalıştırılır. pg_net gerekir.
-- <PROJE> yerine Supabase proje kimliği yazılır. Anahtar burada üretilir, hiçbir yerde görüntülenmez.
do $$
declare secret text:=encode(extensions.gen_random_bytes(32),'hex');
begin
 perform vault.create_secret(secret,'journal_job','Kayıt kapısının çağrı anahtarı');
 insert into vault_app.journal_job(secret_hash,url) values(sha256(convert_to(secret,'UTF8')),'https://<PROJE>.supabase.co/functions/v1/journal');
end $$;
