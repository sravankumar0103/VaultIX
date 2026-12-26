-- VaultIX: READ-ONLY schema export for the audit.
-- Paste into Supabase Dashboard → SQL Editor → Run. It only reads catalog tables; it changes nothing.
-- Copy the single JSON result cell and give it to Claude (save as docs/superpowers/audit/schema.json).
-- Contains no row data. The body of notify_vaultix_account_deleted (which holds a secret) is hidden.

with
sch as (
  select nspname from pg_namespace
  where nspname not in ('pg_catalog','information_schema','pg_toast')
    and nspname not like 'pg_temp%' and nspname not like 'pg_toast_temp%'
),
tables as (
  select json_agg(json_build_object(
    'schema', n.nspname, 'table', c.relname, 'kind', c.relkind,
    'rls_enabled', c.relrowsecurity, 'rls_forced', c.relforcerowsecurity,
    'est_rows', c.reltuples::bigint,
    'size', pg_size_pretty(pg_total_relation_size(c.oid)),
    'comment', obj_description(c.oid, 'pg_class')
  ) order by n.nspname, c.relname)
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind in ('r','p','v','m','f')
    and n.nspname in (select nspname from sch)
    and n.nspname not in ('auth','storage','realtime','supabase_functions','extensions','graphql','graphql_public','pgsodium','pgsodium_masks','vault','net','cron','supabase_migrations','_realtime','pgbouncer','_analytics')
),
columns as (
  select json_agg(json_build_object(
    'schema', table_schema, 'table', table_name, 'column', column_name,
    'type', data_type, 'udt', udt_name, 'nullable', is_nullable,
    'default', column_default, 'position', ordinal_position
  ) order by table_schema, table_name, ordinal_position)
  from information_schema.columns
  where table_schema = 'public'
),
constraints as (
  select json_agg(json_build_object(
    'schema', n.nspname, 'table', c.relname, 'name', con.conname,
    'type', con.contype, 'definition', pg_get_constraintdef(con.oid)
  ) order by n.nspname, c.relname, con.conname)
  from pg_constraint con
  join pg_class c on c.oid = con.conrelid
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public','storage')
    and (n.nspname = 'public' or c.relname in ('objects','buckets'))
),
indexes as (
  select json_agg(json_build_object(
    'schema', schemaname, 'table', relname, 'index', indexrelname,
    'definition', pg_get_indexdef(indexrelid),
    'scans', idx_scan, 'size', pg_size_pretty(pg_relation_size(indexrelid))
  ) order by schemaname, relname, indexrelname)
  from pg_stat_user_indexes
  where schemaname = 'public'
),
table_stats as (
  select json_agg(json_build_object(
    'table', relname, 'seq_scan', seq_scan, 'idx_scan', idx_scan,
    'live_rows', n_live_tup, 'dead_rows', n_dead_tup,
    'inserts', n_tup_ins, 'updates', n_tup_upd, 'deletes', n_tup_del
  ) order by relname)
  from pg_stat_user_tables where schemaname = 'public'
),
policies as (
  select json_agg(json_build_object(
    'schema', schemaname, 'table', tablename, 'policy', policyname,
    'permissive', permissive, 'roles', roles, 'command', cmd,
    'using', qual, 'with_check', with_check
  ) order by schemaname, tablename, policyname)
  from pg_policies
  where schemaname in ('public','storage')
),
functions as (
  select json_agg(json_build_object(
    'schema', n.nspname, 'name', p.proname,
    'args', pg_get_function_identity_arguments(p.oid),
    'returns', pg_get_function_result(p.oid),
    'security_definer', p.prosecdef,
    'search_path', p.proconfig,
    -- the webhook function body holds a secret: never export it
    'definition', case when p.proname = 'notify_vaultix_account_deleted'
                       then '<hidden: contains secret>'
                       else pg_get_functiondef(p.oid) end
  ) order by n.nspname, p.proname)
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prokind in ('f','p')
),
triggers as (
  select json_agg(json_build_object(
    'schema', n.nspname, 'table', c.relname, 'trigger', t.tgname,
    'enabled', t.tgenabled, 'definition', pg_get_triggerdef(t.oid)
  ) order by n.nspname, c.relname, t.tgname)
  from pg_trigger t
  join pg_class c on c.oid = t.tgrelid
  join pg_namespace n on n.oid = c.relnamespace
  where not t.tgisinternal and n.nspname in ('public','auth','storage')
),
views as (
  select json_agg(json_build_object(
    'schema', schemaname, 'view', viewname, 'definition', definition
  )) from pg_views where schemaname = 'public'
),
matviews as (
  select json_agg(json_build_object(
    'schema', schemaname, 'view', matviewname, 'definition', definition
  )) from pg_matviews where schemaname = 'public'
),
enums as (
  select json_agg(json_build_object(
    'schema', n.nspname, 'type', t.typname,
    'values', (select json_agg(e.enumlabel order by e.enumsortorder) from pg_enum e where e.enumtypid = t.oid)
  ))
  from pg_type t join pg_namespace n on n.oid = t.typnamespace
  where t.typtype = 'e' and n.nspname = 'public'
),
sequences as (
  select json_agg(json_build_object('schema', sequence_schema, 'sequence', sequence_name))
  from information_schema.sequences where sequence_schema = 'public'
),
extensions as (
  select json_agg(json_build_object('name', e.extname, 'version', e.extversion, 'schema', n.nspname))
  from pg_extension e join pg_namespace n on n.oid = e.extnamespace
),
schemas as (
  select json_agg(nspname order by nspname) from sch
),
buckets as (
  select json_agg(json_build_object(
    'id', id, 'public', public, 'file_size_limit', file_size_limit,
    'allowed_mime_types', allowed_mime_types
  )) from storage.buckets
),
storage_usage as (
  select json_agg(json_build_object('bucket', bucket_id, 'objects', cnt))
  from (select bucket_id, count(*) cnt from storage.objects group by bucket_id) s
),
auth_meta_keys as (
  select json_build_object(
    'user_count', (select count(*) from auth.users),
    'user_metadata_keys', (select json_agg(distinct k) from auth.users, jsonb_object_keys(coalesce(raw_user_meta_data,'{}'::jsonb)) k),
    'app_metadata_keys', (select json_agg(distinct k) from auth.users, jsonb_object_keys(coalesce(raw_app_meta_data,'{}'::jsonb)) k),
    'providers', (select json_agg(distinct provider) from auth.identities)
  )
),
data_checks as (
  -- counts only, no row content
  select json_build_object(
    'bookmarks_total', (select count(*) from public.bookmarks),
    'bookmarks_null_user', (select count(*) from public.bookmarks where user_id is null),
    'bookmarks_orphan_user', (select count(*) from public.bookmarks b where b.user_id is not null
                              and not exists (select 1 from auth.users u where u.id = b.user_id)),
    'bookmarks_null_created_at', (select count(*) from public.bookmarks where created_at is null),
    'bookmarks_by_category', (select json_object_agg(coalesce(category,'<null>'), n)
                              from (select category, count(*) n from public.bookmarks group by category) s),
    'bookmarks_by_priority', (select json_object_agg(coalesce(priority::text,'<null>'), n)
                              from (select priority, count(*) n from public.bookmarks group by priority) s),
    'bookmarks_visit_count_nonzero', (select count(*) from public.bookmarks where coalesce(visit_count,0) <> 0),
    'complaints_total', (select count(*) from public.complaints),
    'complaints_by_status', (select json_object_agg(coalesce(status,'<null>'), n)
                             from (select status, count(*) n from public.complaints group by status) s),
    'users_with_stuck_skip_flag', (select count(*) from auth.users
                                   where raw_app_meta_data ->> 'skip_account_deleted_email_webhook' = 'true'),
    'media_objects_without_bookmark', (select count(*) from storage.objects o where o.bucket_id = 'media'
                                       and not exists (select 1 from public.bookmarks b
                                                       where b.media_url like '%/media/' || o.name)),
    'realtime_tables', (select json_agg(schemaname || '.' || tablename) from pg_publication_tables
                        where pubname = 'supabase_realtime'),
    'column_defaults_bookmarks', (select json_object_agg(column_name, column_default)
                                  from information_schema.columns
                                  where table_schema = 'public' and table_name = 'bookmarks')
  )
)
select json_build_object(
  'exported_at', now(),
  'data_checks', (select * from data_checks),
  'schemas', (select * from schemas),
  'extensions', (select * from extensions),
  'tables', (select * from tables),
  'columns_public', (select * from columns),
  'constraints', (select * from constraints),
  'indexes', (select * from indexes),
  'table_stats', (select * from table_stats),
  'rls_policies', (select * from policies),
  'functions', (select * from functions),
  'triggers', (select * from triggers),
  'views', (select * from views),
  'materialized_views', (select * from matviews),
  'enums', (select * from enums),
  'sequences', (select * from sequences),
  'storage_buckets', (select * from buckets),
  'storage_usage', (select * from storage_usage),
  'auth_summary', (select * from auth_meta_keys)
) as vaultix_schema;
