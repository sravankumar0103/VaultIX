# VaultIX cleanup: owner decisions and live-schema facts

**Status:** historical record. Rulings of 25 Nov 2026; live-schema facts as exported on 26 Nov 2026 (the "Gate A export results" answer most of "Still unknown"). The cleanup was merged on 27 Nov 2026; whether any SQL file has been applied since is not confirmed. Open work is in [TODO.md](../TODO.md).
This file records what the owner decided and what the live Supabase database actually contains.
`AUDIT.md` holds the findings (V-xxx); this file holds the rulings on them.

## 1. Owner decisions (25 Nov 2026)

| # | Topic | Decision | Applies to |
|---|---|---|---|
| D1 | Secrets | Secret values must never be visible to anyone: not in the repo, not in SQL files, not in function bodies others can read, not in logs. The leaked webhook secret gets rotated, and the new one is never committed. | V-001, V-063 |
| D2 | Production domain | Live domain is **vaultix-sk.vercel.app**. The domain will change later (separate task). The webhook URL must not be hard-coded, so a domain change needs no code edit. | V-001, V-019 |
| D3 | Visible bug fixes | Yes: fix real bugs even when the fix is visible (dark mode, double audio, stuck loaders, category filter, accessibility). Design and layout stay as they are. Anything that changes look or behaviour beyond fixing a bug goes back to the owner first. | V-007, V-012, V-026, V-030, V-032, V-043 to V-046, etc. |
| D4 | Sign-in behaviour | Follow Claude's recommendation: sign-out ends only this device's session; switch to the PKCE sign-in flow (no tokens in the URL); keep auto sign-in on `/auth` but stop it looping and show errors. | V-023, V-024, V-025, V-026 |
| D5 | Packages | Approved: security upgrades (`next`, `jspdf`, `nodemailer`). Remove packages that are truly unused (`html2canvas`, `@supabase/auth-helpers-nextjs`). Keep what's used: email on login/feedback (nodemailer) and analytics PDF download (`jspdf` + `html-to-image`). | V-003, V-053 |
| D6 | Tests | Yes: add a small Vitest setup for the risky logic. | V-059 |
| D7 | Feedback recipient | Move the hard-coded owner email to an env var (`FEEDBACK_TO_EMAIL`). | V-019, V-002 |
| D8 | Resend | Keep the `resend` package. A later, separate task moves the welcome and feedback emails to Resend. Not part of this cleanup. | V-053 |

## 2. Live Supabase schema: facts from the owner (screenshots and SQL editor history, 25 Nov 2026)

Project: `vaultix` (free plan), branch `main` (PRODUCTION). Schema `public` has **2 tables**: `bookmarks` and `complaints`. There are no other tables or enums, so the brief's "duplicate tables" concern is **not present** in `public`.

### `public.bookmarks` (14 columns)
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | NOT NULL | PK |
| user_id | uuid | **NULLABLE** | **No foreign key to `auth.users`** (Schema Visualizer shows no link) |
| url | text | nullable | |
| created_at | timestamptz | **nullable** | |
| title | text | NOT NULL | |
| description | text | nullable | |
| category | text | nullable | default 'General' |
| tags | text[] | nullable | |
| domain | text | nullable | |
| visit_count | int4 | nullable | default 0. **Never read or written by the code** (grep, 25 Nov) |
| is_archived | bool | nullable | default false |
| updated_at | timestamptz | nullable | kept current by trigger `update_bookmarks_updated_at` |
| priority | int4 | nullable | default 1 (replaced the dropped `importance` text column) |
| media_url | text | nullable | public URL into the `media` bucket |

- The `importance` column was dropped, and with it the `importance_check` constraint. The code still computes `ix.importance` and maps it to `priority`.
- `bookmarks` is in the `supabase_realtime` publication.
- The SQL history ran the "add metadata columns" script twice: once with `IF NOT EXISTS`, once without. That was harmless, because the second run would have errored.

### `public.complaints` (7 columns)
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | NOT NULL | PK, `gen_random_uuid()` |
| created_at | timestamptz | NOT NULL | default `timezone('utc', now())` |
| user_id | uuid | nullable | **FK → auth.users(id) with no ON DELETE rule (= NO ACTION)** |
| user_email | text | nullable | client-supplied |
| subject | text | nullable | |
| body | text | nullable | |
| status | text | nullable | default 'pending'. **The client sends it** |

- RLS is enabled, with **one policy: INSERT `with check (auth.uid() = user_id)`**. No SELECT, UPDATE or DELETE policy (fine: users can't read complaints back).

### Functions (schema `public`)
| Function | Kind | Security | Notes |
|---|---|---|---|
| `notify_vaultix_account_deleted` | trigger | DEFINER, `search_path=public` | **Contains the webhook secret and the old host `vault-ix-ten.vercel.app` in its body.** Calls `extensions.net.http_post(...)` |
| `rls_auto_enable` | event_trigger | DEFINER | Supabase-provided, auto-enables RLS on new tables |
| `update_updated_at` | trigger | INVOKER | **No `search_path` set** (Supabase advisor warning "function_search_path_mutable") |

### Extensions (enabled)
`plpgsql`, `pg_net` 0.19.5 (schema `extensions`), `pg_stat_statements`, `pgcrypto`, `uuid-ossp`.

### Auth URL configuration (screenshot, 25 Nov 2026)
- Site URL: `https://vaultix-sk.vercel.app`.
- Redirect allow-list (4 exact entries, no wildcards): `https://vaultix-sk.vercel.app/dashboard`, `https://vaultix-sk.vercel.app/auth?profile=1`, `http://localhost:3000/dashboard`, `http://localhost:3000/auth?profile=1`.
- So any new redirect path (e.g. a PKCE callback route, V-024) must be added here before deploying, and the domain change (D2) must update both the Site URL and this list.

### Still unknown: needs `schema-export.sql` output (read-only)
- **RLS policies on `bookmarks`**: the most important gap. Without them, any signed-in user may be able to read or change others' bookmarks.
- Storage bucket `media` settings and `storage.objects` policies.
- Indexes (e.g. on `bookmarks.user_id`).
- Whether trigger `vaultix_account_deleted_email_trigger` exists on `auth.users`, and whether it has ever fired successfully (`net._http_response`).
- Row counts, auth metadata keys.

## 3. Consequences found from these facts (added to AUDIT.md by the gap review)
1. `complaints.user_id` FK has no `ON DELETE` rule, so deleting a user who has filed feedback **fails** in the Supabase dashboard unless their complaints are deleted first.
2. `bookmarks.user_id` has no FK and is nullable, so a deleted user's bookmarks are never cleaned up automatically, and rows with no owner are possible.
3. `extensions.net.http_post` is a three-part name (database.schema.function). Postgres rejects that with "cross-database references are not implemented", but only when the line runs. Result: every admin deletion of a user without the skip flag **errors and is rolled back**. In-app deletion is unaffected, because it sets the skip flag first.
4. `visit_count` is a dead column.
5. The secret sits in the DB function body, readable by anyone with dashboard or DB access. It should live in Supabase Vault (`vault.decrypted_secrets`), together with the webhook URL.

### Gate A export results (owner, 26 Nov 2026, 04:44 UTC)
- `bookmarks`: 28 rows, 0 null `user_id`, 0 orphan owners, 0 null `created_at`; categories Media 16 / URL 11 / Media+URL 1; priorities 1:6, 2:14, 3:8; `visit_count` all 0. 10 users, provider google only.
- `bookmarks` RLS is ON with four owner-scoped policies (`user_id = auth.uid()`, role public): select, insert, update, delete. So V-039 is NOT critical and migration C1 is redundant.
- `complaints`: 6 rows, all `pending`; RLS on; one INSERT policy `Users can insert their own complaints` (`auth.uid() = user_id`); FK `complaints_user_id_fkey` has no ON DELETE rule.
- `bookmarks.id` default `gen_random_uuid()`; `created_at`/`updated_at` default `now()`; `category` default `'General'`; **`media_url` default is the text `'nullable'`** (typo).
- Indexes: only the two primary keys.
- Storage bucket `media`: public, **`file_size_limit` = 10485760 (10 MB)**, no MIME restriction, 14 objects of which 5 are referenced by no bookmark. `storage.objects` has only an INSERT policy (authenticated, `true`) and a SELECT policy (authenticated, `true`): **no UPDATE or DELETE policy**, so browser-side deletes never worked.
- Live trigger `vaultix_account_deleted_email_trigger` is AFTER DELETE on `auth.users`; function `notify_vaultix_account_deleted` still has the old body; extensions include `supabase_vault 0.3.1` and `pg_net 0.19.5`.
- Realtime publication: `public.bookmarks` only. `update_updated_at()` body is `NEW.updated_at = now(); RETURN NEW;` (no search_path).
