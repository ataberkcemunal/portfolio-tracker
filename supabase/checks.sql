-- Beklenen: 0, 0, false, false, false. Son üç sütun kayıt sayılarıdır.
select
(select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in('public','vault_app') and c.relkind='r' and not c.relrowsecurity) as unprotected_tables,
(select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in('r','v') and (has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE') or has_table_privilege('authenticated',c.oid,'INSERT,UPDATE,DELETE'))) as overexposed_tables,
has_function_privilege('anon','public.save_journal(integer,jsonb)','EXECUTE') as anonymous_can_write,
has_function_privilege('anon','public.build_book(uuid)','EXECUTE') as anonymous_can_build,
(select public from storage.buckets where id='portfolio-statements') as public_bucket,
(select count(*) from auth.users) as users,
(select count(*) from public.portfolios) as books,
(select count(*) from public.movements) as movements;
