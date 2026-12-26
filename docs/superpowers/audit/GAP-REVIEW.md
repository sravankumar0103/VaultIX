# VaultIX audit: gap review changelog

**Status:** historical. 25 Nov 2026, branch `codebase-cleanup`, before the cleanup. Open work is in [TODO.md](../TODO.md).

This review checked `AUDIT.md` (V-001 to V-095) against every file under `app/`, `components/`, `lib/` and `types/`, against the config and SQL files, and against the live-schema facts in `DECISIONS.md` §2.

- No source file was changed. No server was started.
- Only read-only commands were run, including a grep of the `.next/static` client bundle. It found no `SERVICE_ROLE`, `GMAIL_*` or webhook secret strings, and not the owner's address.
- The webhook secret value and the owner's personal email address appear nowhere in this file or in `AUDIT.md`.

Severity totals are now Critical 2, High 10, Medium 52, Low 40, out of 104 findings (previously 2, 10, 47 and 36, out of 95).

## New findings

| ID | Sev | Title | Why the audit missed it |
|---|---|---|---|
| V-096 | Medium | `complaints.user_id` FK has no `ON DELETE` rule, so deleting any user who filed feedback fails outside the app | The FK rule was unknown. The in-app route hides the problem because it deletes complaints first. |
| V-097 | Medium | `bookmarks.user_id` has no FK, is nullable and has no default, so there is no cascade, orphans are possible and the client sets the owner | The audit only asked "is it an FK?" (V-058). The live schema shows no FK and no NOT NULL. Combined with V-037, a loose INSERT policy would allow cross-user XSS. |
| V-098 | Medium | Webhook secret and URL sit in the trigger function body, readable by anyone with database access | V-001 covered only the git copy. Its fix would have re-embedded the rotated secret, against D1 and D2. |
| V-099 | Low | `bookmarks` column contract is loose: nullable `created_at` (analytics treats it as 1970), no `priority` CHECK, a `'General'` default the app never writes, blank titles, `timezone('utc', now())` default | Needed the column list. The edge cases sit in the analytics page and the Categories filter. |
| V-100 | Low | `bookmarks.visit_count` is a dead column | The column was not visible from code. |
| V-101 | Low | `update_updated_at` has a mutable `search_path`; `updated_at` is maintained but never read | The function was unknown. This is the Supabase advisor warning. |
| V-102 | Medium | Realtime handlers accept every payload row; with `bookmarks` in `supabase_realtime`, RLS SELECT is the only filter | V-074 noted the unfiltered channel as Low. It missed that the INSERT branch shows any row it receives, and that every user's deletes trigger refetches in every other user's analytics page. |
| V-103 | Low | Indexes unverified: the queries want `bookmarks (user_id, created_at desc)`, the complaints FK has no index, and policies should use `(select auth.uid())` | The audit deferred indexes entirely to the schema. |
| V-104 | Medium | Supabase Auth Site URL and redirect allow-list not reviewed (old host, a possible `*.vercel.app` wildcard combined with implicit flow, the D2 domain change) | Configuration lives outside the code. The audit checked `redirectTo` in code only. |

## Revised findings

| ID | What changed |
|---|---|
| V-001 | The fix and verification now follow D1 and D2: the secret and URL move to Vault, the SQL holds no literal, and the check is a boolean that never prints `prosrc`. |
| V-002 | D7 settles the recipient (`FEEDBACK_TO_EMAIL`). Added the cross-site `text/plain` POST note. |
| V-003 | No longer removes `resend` (D8). Its advisories stay open until the Resend task. |
| V-005 | The fix now depends on V-096 and V-097. "Delete the auth user first" fails with today's FKs. Added the single-transaction SQL function as an alternative. |
| V-006 | Suspected → **Confirmed**: every admin deletion errors and rolls back. Severity stays High. The fix is merged with V-098 (Vault). |
| V-018 | RLS part → **Confirmed**: the insert-only policy leaves `status` and `user_email` forgeable. Added a DB-side fix (insert trigger or column grants plus length checks). |
| V-019 | Stale host **Confirmed** (the live function posts to `vault-ix-ten.vercel.app`). The URL goes to Vault, not a placeholder (D2). Check that the old alias is still owned. |
| V-020 | Suspected → **Confirmed, latent**: admin deletion cannot orphan data today only because it always fails. Fixing V-006 alone would make this live. Ship V-006, V-096, V-097 and V-020 together. |
| V-039 | Still Suspected. Becomes **Critical** if the `bookmarks` policy check shows RLS off or unscoped. |
| V-053 | Uninstall list is now `@supabase/auth-helpers-nextjs` and `html2canvas` only. `resend` stays (D5, D8). |
| V-058 | Narrowed to the remaining unknowns (below). Added a warning that `schema-export.sql` output contains the secret until V-098 lands. |
| V-068 | Suspected → **Confirmed** against live columns: nullability, the missing `visit_count`, the dead `ImportanceLevel`. |
| V-069 | → **Confirmed**: no duplicate or overlapping tables; `complaints` is write-only by design. |
| V-074 | The cross-user Realtime part moved to V-102. Logging and optimistic matching stay Low. |
| V-093 | Verified that `priority === 3` matches the code's meaning ("High"). Caveats about legacy rows and the missing CHECK point to V-099. |

`AUDIT.md` §1 (counts and index), §3 (D-rulings summary and new rows), §4 (Database, RLS, Supabase Auth, Security and Performance bullets resolved with live facts) and §5 (phases 0, 1 and 8, plus ordering notes) were updated to match.

## Remaining unknowns: read-only SQL for the owner

Run each query in the Supabase SQL editor. Every query below only reads, and none of them prints the webhook secret. Do **not** run `select prosrc ...` on `notify_vaultix_account_deleted` until V-098 lands, because the output would show the secret.

**1. RLS on `bookmarks` (most important: decides V-039, V-097, V-102)**
```sql
select relrowsecurity, relforcerowsecurity from pg_class where oid = 'public.bookmarks'::regclass;
select policyname, permissive, roles, cmd, qual, with_check
from pg_policies where schemaname = 'public' and tablename = 'bookmarks' order by cmd;
```

**2. Storage bucket `media` and its policies (V-036)**
```sql
select id, public, file_size_limit, allowed_mime_types from storage.buckets where id = 'media';
select policyname, permissive, roles, cmd, qual, with_check
from pg_policies where schemaname = 'storage' and tablename = 'objects' order by cmd;
```

**3. Indexes (V-103)**
```sql
select tablename, indexname, indexdef from pg_indexes
where schemaname = 'public' and tablename in ('bookmarks', 'complaints') order by 1, 2;
```

**4. Triggers on `auth.users` and `bookmarks` (V-006, V-101)**
```sql
select tgrelid::regclass as on_table, tgname, tgenabled, tgfoid::regproc as function
from pg_trigger
where tgrelid in ('auth.users'::regclass, 'public.bookmarks'::regclass) and not tgisinternal;
```

**5. Has the deletion webhook ever fired? (V-006)** pg_net keeps responses for only about 6 hours, so an empty result proves nothing on its own.
```sql
select id, status_code, created from net._http_response order by created desc limit 20;
```

**6. Vault available for V-098**
```sql
select extname, extversion from pg_extension where extname in ('supabase_vault', 'pg_net');
select name from vault.secrets order by name;  -- names only, never decrypted values
```

**7. Column defaults, including the `created_at` default (V-099)**
```sql
select column_name, column_default, is_nullable from information_schema.columns
where table_schema = 'public' and table_name in ('bookmarks', 'complaints')
order by table_name, ordinal_position;
select conrelid::regclass, conname, pg_get_constraintdef(oid) from pg_constraint
where conrelid in ('public.bookmarks'::regclass, 'public.complaints'::regclass);
```

**8. Stored values and data drift (V-097, V-099, V-100)**
```sql
select category, count(*) from public.bookmarks group by 1 order by 2 desc;
select priority, count(*) from public.bookmarks group by 1 order by 1;
select
  count(*) filter (where created_at is null)                    as null_created,
  count(*) filter (where user_id is null)                       as null_owner,
  count(*) filter (where user_id is not null
    and not exists (select 1 from auth.users u where u.id = b.user_id)) as orphaned_owner,
  count(*) filter (where btrim(title) = '')                     as blank_title,
  count(*) filter (where coalesce(visit_count, 0) <> 0)         as nonzero_visits
from public.bookmarks b;
```

**9. Orphaned media objects (V-009, V-020)**
```sql
select count(*) from storage.objects o
where o.bucket_id = 'media'
  and not exists (select 1 from public.bookmarks b
                  where b.media_url like '%/storage/v1/object/public/media/' || o.name);
```

**10. Realtime publication and replica identity (V-102)**
```sql
select schemaname, tablename from pg_publication_tables where pubname = 'supabase_realtime';
select relreplident from pg_class where oid = 'public.bookmarks'::regclass;  -- d = default (PK only)
```

**11. Leftover skip flag from failed self-deletions (V-016)**
```sql
select count(*) from auth.users where raw_app_meta_data ? 'skip_account_deleted_email_webhook';
```

**12. Row counts and auth metadata keys (V-058)**
```sql
select (select count(*) from public.bookmarks) as bookmarks, (select count(*) from public.complaints) as complaints,
       (select count(*) from auth.users) as users;
select key, count(*) from auth.users, jsonb_object_keys(raw_user_meta_data) as key group by 1 order by 2 desc;
```

**Not answerable with SQL (dashboard only):**
- Authentication → URL Configuration: Site URL and redirect allow-list (V-104).
- Project Settings → API → max rows (V-031).
- Whether `vault-ix-ten.vercel.app` is still an alias of the owner's Vercel project (V-019).
