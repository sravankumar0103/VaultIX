# Supabase setup

Everything in `supabase/migrations/` is applied **by hand** in the Supabase SQL editor (project
`vaultix`, branch `main`). Paste one file's full text, run it, read its NOTICE lines. No file
contains a secret or a real address, and none is run by the app.

## Migrations and apply order

| Order | File | What it does | Depends on |
|---|---|---|---|
| (history) | `20260101_baseline_live_schema.sql` | Documents the live schema as exported on 26 Nov 2026 (tables, policies, bucket, triggers, extensions). **Do not run it on production.** | none |
| (history) | `20260401_send_deleted_account_email.sql` | Legacy file, now reduced to `create extension if not exists pg_net` (its function body, secret and host were removed). C3 replaces the function and trigger. | none |
| C2 | `20261125_02_user_foreign_keys.sql` | `complaints.user_id` becomes `ON DELETE CASCADE`; `bookmarks.user_id` gets an FK to `auth.users` with cascade, default `auth.uid()` and `NOT NULL` (validated only when no row breaks it). | none: safe to apply now |
| C3 | `20261125_03_account_deleted_webhook_vault.sql` | Replaces `notify_vaultix_account_deleted()` and the trigger on `auth.users`: URL and secret are read from Vault, the trigger is `BEFORE DELETE`, and a failure never blocks a user deletion. | C2, **and** the two Vault secrets below must exist |
| C4 | `20261125_04_bookmarks_complaints_hardening.sql` | `bookmarks.created_at` default and `NOT NULL`, CHECK constraints, indexes, `update_updated_at` search path, complaints grants; **a storage DELETE policy** for the `media` bucket (owner-scoped, so deleting a bookmark removes its file from the browser); **removes the typo default `'nullable'`** from `bookmarks.media_url` (rows that already hold that text are only counted); rewrites the four live `bookmarks` policies to the equivalent `(select auth.uid()) = user_id`. | Apply **only after the branch is deployed** (the old client inserted into `complaints` directly and that insert is refused afterwards) |
| C5 | `20261125_05_private_media_bucket.sql` | Files in the `media` bucket belong to their owner: SELECT and INSERT policies scoped to the user's folder (`<user id>/`) or the recorded owner, which replace the general ones, and the bucket becomes **private**. Deletes no row and no file. | C4, **and** the app version that uploads to `<user id>/<random name>` and shows files through signed addresses must be deployed |

Notes on the order:

- File `20261125_01` was dropped on 26 Nov 2026: the live `bookmarks` RLS is already owner-scoped, so that migration was redundant. The numbers `_02`, `_03` and `_04` are kept as they are.
- Apply C3 right after C2. Between C2 and C3 do not delete users from the Supabase dashboard: after C2 the cascade removes the bookmark rows before the old trigger could read their media paths.
- Never apply C3 before the Vault secrets exist. Without them the trigger only logs a warning and
  no deletion mail is sent.
- Apply C4 after the deploy. Its last result set is a summary table of 25 rows: read the "actual" column against "expected" (the storage and policy rows print the real policy text).
- If C4 prints that it could not create the storage policy (the SQL editor role may lack the privilege on `storage.objects`), create it by hand: see "Creating a storage policy in the dashboard" below, policy 1. Then run the C4 summary again.
- Apply C5 last, after C4, and only when the deployed app uses signed addresses (it works with the bucket public or private, so there is no hurry between the two). See "Private media bucket (C5)" below.
- Every file is idempotent and deletes no rows. A NOTICE that says "ask the owner" means some rows
  were left as they are and need a decision.

## Vault setup (before C3)

The webhook secret and URL live only in Supabase Vault. Run these in the SQL editor, one block at a
time. Never write a value into a file, a chat or a log.

1. Check that the vault extension and helpers exist (names only). If `supabase_vault` is missing,
   enable it under Database, Extensions.
2. Create `vaultix_account_deleted_webhook_secret` with `vault.create_secret(...)` using random
   bytes generated in SQL, so the value never appears in the SQL text.
3. Create `vaultix_account_deleted_webhook_url` with `vault.create_secret(...)`:
   `https://<your-domain>/api/auth/account-deleted` (not secret, but kept in Vault so a domain
   change needs no code or SQL edit).
4. Read the secret once from `vault.decrypted_secrets` and copy it into Vercel as
   `ACCOUNT_DELETE_WEBHOOK_SECRET` (Production, and Preview if used). Redeploy. Clear the result
   grid.
5. If a name already exists (a re-run), use `vault.update_secret(...)` instead of `create_secret`.

The route compares the `x-vaultix-webhook-secret` header with `ACCOUNT_DELETE_WEBHOOK_SECRET` in
constant time. A wrong secret returns `401`.

Supabase cannot call `http://localhost:3000`. The URL in Vault must be public, so the webhook
cannot be checked end to end on a local machine.

## Auth URL configuration (Authentication, URL Configuration)

As recorded on 25 Nov 2026:

- Site URL: `https://vaultix-sk.vercel.app`
- Redirect allow-list, four exact entries, no wildcards:
  - `https://vaultix-sk.vercel.app/dashboard`
  - `https://vaultix-sk.vercel.app/auth?profile=1`
  - `http://localhost:3000/dashboard`
  - `http://localhost:3000/auth?profile=1`

The PKCE sign-in flow redirects back to those same paths, so it needs no new entry. A new redirect
path must be added here **before** it is deployed.

## Changing the production domain

No code change is needed. Do all of these:

1. Supabase, Authentication, URL Configuration: change the Site URL to the new host.
2. Add both redirect entries for the new host (`https://<new-host>/dashboard` and
   `https://<new-host>/auth?profile=1`). Keep the localhost entries.
3. Point the webhook at the new host:
   `select vault.update_secret((select id from vault.secrets where name = 'vaultix_account_deleted_webhook_url'), 'https://<new-host>/api/auth/account-deleted');`
4. Vercel, Settings, Domains: add the new domain.
5. Then remove the old host's redirect entries.

## Private media bucket (C5)

The app uploads each file to `<user id>/<random uuid>.<ext>` and shows it through a signed address
that lasts about an hour (`lib/useMediaUrls.ts`). `bookmarks.media_url` still holds the
`/storage/v1/object/public/media/...` form: it is only the file's identifier (the cleanup code and
the C3 trigger read the path from it) and does not open once the bucket is private.

**Apply:** deploy the app, apply C4, then run the whole C5 file and read its summary table. It passed
when **row 1 is `true` and rows 6 and 8 are as expected**. If row 1 is `false`, rows 2 to 8 say why.
Tabs that still run an older version of the app must be reloaded.

**Check afterwards:**

1. Signed in, open the dashboard: existing images, PDFs and videos still show and open. Upload one
   file, open it, delete the bookmark.
2. Copy the `media_url` of a bookmark from the table editor into a private browser window: it must
   not open. A copy cached by the CDN can still answer for about an hour; add `?check=1` to skip it.
3. Check the storage policies as a user. This only reads: it acts as that user inside a transaction
   that is rolled back. Replace `<user id>` with an id from Authentication, Users, and run it for two
   users:

   ```sql
   begin;
   select set_config('request.jwt.claims',
                     json_build_object('sub', '<user id>', 'role', 'authenticated')::text, true);
   set local role authenticated;
   select count(*) as visible_files,
          count(*) filter (where (storage.foldername(name))[1] = auth.uid()::text
                              or owner_id = auth.uid()::text or owner = auth.uid()) as own_files
     from storage.objects
    where bucket_id = 'media';
   rollback;
   ```

   Both numbers must be equal. (A second account in the app does not test this: the app only ever
   asks for the files of the user's own bookmarks.)

**Summary row 9 is not 0** (files with no recorded owner that a bookmark uses): only the upload
policy was applied, because those files would stop opening. In the app, edit each such bookmark and
choose its file again: the new copy lands in the user's folder. Then run C5 again.

**The editor lacks the privilege** (a notice says NOTHING changed, row 1 is `false`): do it in the
dashboard, in this order.

1. Check that rows 9 and 10 of the summary are 0.
2. Create policies 2 and 3 of "Creating a storage policy in the dashboard" below (and policy 1 if
   row 6 says `missing`).
3. Delete the policies listed in summary row 7. If another bucket relies on one, edit it instead and
   add `and bucket_id <> 'media'` to its condition. Review the ones in row 8.
4. Storage, `media`, Edit bucket: turn "Public bucket" off.
5. Run only the summary query at the end of the C5 file. The pass test is the same as above.

**Roll back:** the current version of the app needs no rollback step: it works with the bucket
public or private. Only to return to an **older version** of the app:

1. Turn "Public bucket" on again (dashboard, or
   `update storage.buckets set public = true where id = 'media';`) so stored addresses open.
2. The older version uploads to names without a folder, which needs one more policy:

   ```sql
   -- Only while an older version of the app is deployed.
   create policy "Temporary uploads for the older app" on storage.objects
     for insert to authenticated
     with check (bucket_id = 'media');
   ```

When the current version is deployed again, run the C5 file again: it removes that policy and makes
the bucket private. No file or row is changed by going back or forth.

## Creating a storage policy in the dashboard

Only needed when the SQL editor may not create policies on `storage.objects`. Storage, Policies,
`media`, New policy, For full customization. Fill in each field; a condition goes in without a
trailing semicolon.

| Field | Policy 1 (C4) | Policy 2 (C5) | Policy 3 (C5) |
|---|---|---|---|
| Policy name | `Users can delete their own media` | `Users can view their own media` | `Users can upload to their own media folder` |
| Allowed operation | DELETE only | SELECT only | INSERT only |
| Target roles | `authenticated` | `authenticated` | `authenticated` |
| Condition | D below | S below | I below |

```sql
-- D
bucket_id = 'media' and (owner_id = (select auth.uid())::text or owner = (select auth.uid()))
-- S
bucket_id = 'media' and ((storage.foldername(name))[1] = (select auth.uid())::text or owner_id = (select auth.uid())::text or owner = (select auth.uid()))
-- I
bucket_id = 'media' and (storage.foldername(name))[1] = (select auth.uid())::text
```

- **Do not leave Target roles empty:** that means every role, and the summary then says `DIFFERENT`.
- DELETE may ask you to tick SELECT too. Untick it: policy 2 is the one for SELECT.
- **Check the saved name.** The Storage page can add a suffix to it (the live policies end in
  `1ps738_0` for that reason). If it did, edit the policy and rename it to exactly the name above;
  the summary looks for the exact name and shows `missing` otherwise.

## Media bucket: size limit and orphan files

- The `media` bucket allows files up to **10 MB** (`file_size_limit` 10485760). The app checks the
  same limit before upload (`MEDIA_MAX_BYTES` in `lib/mediaStorage.ts`), so a larger file is
  refused with a clear message instead of failing at Supabase. Change both together.
- Until C4 there was no DELETE policy on `storage.objects`, so the browser could never remove a
  file. Files of bookmarks deleted before that (5 of 14 on 26 Nov 2026) are orphans: nothing
  points at them. Supabase blocks `delete from storage.objects` in SQL, so they are removed in
  the dashboard.

Clean up the orphans by hand:

1. Run this read-only query in the SQL editor to list them:

   ```sql
   select o.name, o.created_at
     from storage.objects o
    where o.bucket_id = 'media'
      and not exists (select 1 from public.bookmarks b where b.media_url like '%/media/' || o.name)
    order by o.created_at;
   ```

2. Dashboard, Storage, `media`: select each listed file and delete it.
3. Run the query again and confirm it returns 0 rows.

In `like`, an underscore in a file name matches any character, so the query can match a file to
the wrong bookmark. That can only make the list shorter than the real one, never longer: it never
lists a file a bookmark still uses. If it shows 0 rows, no file is known to be orphaned.

## Live facts worth knowing

- `bookmarks.visit_count` is never read or written by the code. It is kept on purpose.
- `complaints.user_id` references `auth.users`; C2 gives it `ON DELETE CASCADE`.
- `bookmarks` is in the `supabase_realtime` publication.
- The media bucket is `media` (10 MB limit, no MIME restriction). It is private once C5 is applied. New files are named `<user id>/<random uuid>.<ext>`; files uploaded before that have names without a folder and stay where they are.
- `storage.objects` policies after C4 and C5: SELECT, INSERT and DELETE for `authenticated`, each limited to the user's own files. There is no UPDATE policy: the app never overwrites a file.
- PostgREST max-rows (Project Settings, API): unknown until Gate A (the owner's schema export and
  dashboard value). Bookmark lists are read in full, so a low value would truncate them.
- `bookmarks` has four owner-scoped RLS policies (select, insert, update, delete), so no migration is needed to create them; C4 only rewrites their text. Gate A export of 26 Nov 2026: `docs/superpowers/audit/DECISIONS.md`.
