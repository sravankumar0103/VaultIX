# Audit 03: API routes, email, account lifecycle, data layer

Scope: `app/api/**`, `lib/{accountEmails,mailer,requestLocks,supabaseClient}.ts`, `app/dashboard/{account,analytics}/page.tsx`,
`components/AnalyticsChart.tsx`, `supabase/**`, `.env.example`, plus a repo-wide map of every Supabase call.
Read-only audit. Nothing was run against Supabase, no email sent, `.env.local` not read.
Status tags: **Confirmed** = proven from code in the repo. **Suspected** = depends on live Supabase/GoTrue/Postgres behaviour or deployment state.

---

## 1. How it works

### 1.1 Route table

| Route | Method | Caller | Auth | Input | DB / storage / auth-admin ops | Email | Responses |
|---|---|---|---|---|---|---|---|
| `/api/send-email` (`app/api/send-email/route.ts`) | POST | `app/dashboard/account/page.tsx:179` (fire-and-forget, result not checked) | **None** | JSON `{subject, body, userEmail, userName}` (L14), untyped, no validation | none | One mail to hard-coded `<owner-email>` (L18), `replyTo` = body `userEmail` (L19), `[VaultIX] ${subject}` | 200 `{success:true}`; any throw -> 500 `{error:"Internal server error"}` (L83) |
| `/api/auth/welcome` | POST | `app/dashboard/layout.tsx:43` (`runWelcome`, on `INITIAL_SESSION`) | `Authorization: Bearer <jwt>` verified with `supabaseAdmin.auth.getUser(token)` (L23-34) | none (identity from token) | `auth.getUser`; `auth.admin.updateUserById(user.id, {user_metadata:{...user_metadata, welcome_sent:true}})` (L128) | Welcome mail to `user.email` via its own module-level transporter (L6) | 401 `Unauthorized`/`Invalid token`; 200 `already sent` / `already in progress` / `sent`; 500 generic |
| `/api/delete-account` | POST | `app/dashboard/account/page.tsx:138` | Bearer JWT, `auth.getUser(token)` (L26-39) | none | `auth.admin.updateUserById` (app_metadata flag, L56); `bookmarks` SELECT `media_url` (L74); `storage.from("media").remove` (L91); `complaints` DELETE (L101); `bookmarks` DELETE (L116); `auth.admin.deleteUser` (L131); on failure `updateUserById` rollback (L14-22) | Farewell mail via `sendAccountDeletedEmail` after auth delete (L143), non-blocking | 401; 409 `already in progress` (L49); 500 with generic text, **except L137 `Auth deletion failed: ${deleteError.message}`**; 200 `{success:true}` |
| `/api/auth/account-deleted` | POST | **Postgres trigger** `public.notify_vaultix_account_deleted` via `pg_net` (SQL L23); no code caller | Header `x-vaultix-webhook-secret` compared with `!==` to `ACCOUNT_DELETE_WEBHOOK_SECRET` (L25) | JSON `{email, fullName?, name?, userId?}` | none | Deleted-account mail to `payload.email` | 500 if secret env missing; 401 bad secret; 400 bad JSON / no email; 200 success or "already in progress"; 500 on send failure |
| `/api/auth/account-status` | POST | `lib/authSession.ts:131` (`validateStoredReturningUser`), used by `app/page.tsx:281` and `app/auth/page.tsx:33` | **None** | JSON `{userId}` (trimmed string, L13) | `auth.admin.getUserById(userId)` (L19) | none | Always 200: `{exists:false}` on empty id / any error / no user; `{exists:true}` on success **and** on thrown exception (L28) |

All five routes sit in `app/api/`. None sets `runtime` except account-deleted (`"nodejs"`). No route has rate limiting.

### 1.2 Flows

**A. Welcome email on first sign-in**
1. Google OAuth lands on `/dashboard`. `SessionBootstrap` (`app/dashboard/layout.tsx:17`) subscribes to `onAuthStateChange`, acts only on `INITIAL_SESSION` (L125), re-validates with `auth.getUser()` (L132), calls `markReturningUser` (L151) then `runWelcome(session)` (L153).
2. `runWelcome` skips if `sessionStorage` has `vaultix_welcome_checked_<id>` or `..._pending_<id>`, or a module-level `Set` has the id (L30-36). Otherwise it gets an access token, POSTs `/api/auth/welcome`, retries once after `refreshSession` on 401, then re-runs up to 2 more times on repeated 401 (L84-104). A 2xx sets `checked` in sessionStorage (L110).
3. Server: verify JWT -> if `user.user_metadata.welcome_sent` is truthy, return "already sent" (L37) -> take in-memory lock `welcome:<id>` 60 s (L42) -> build HTML -> `sendMail` -> `updateUserById` sets `user_metadata.welcome_sent = true` (L128). A failed metadata update is only logged (L132-134) and the route still returns `success`.
4. "First" is therefore detected **only by `user_metadata.welcome_sent`**, which the signed-in user can write themselves from the browser (`supabase.auth.updateUser({data})` is already used for `theme_preference` etc., e.g. `account/page.tsx:94,115`). It is not detected by created-at or identity creation.

**B. Feedback / complaint submission** (`account/page.tsx:161-197`)
1. Client checks both fields non-empty after trim (L162). No length limit, no in-flight guard (button L365-373 has no `disabled`).
2. Browser anon client `supabase.from("complaints").insert({user_id: user?.id, user_email: email, subject, body, status:"pending"})` (L168-174). `email` is the editable input state, not the verified auth email. RLS is the only control.
3. On success, `fetch("/api/send-email")` fire-and-forget with the same fields plus `userName: displayName` (L179-188). `res.ok` is never read. The route has no auth and does not check the DB row exists.
4. Toast "Report submitted" shows regardless of email result.

**C. Account deletion from the app**
1. Client: user types `DELETE` (client-only check, L129), gets session token (L134), POSTs `/api/delete-account` (L138). On ok: `sessionStorage.clear()`, `clearReturningUser()`, `clearLocalAuthSession()`, redirect `/?deleted=true` (L150-153).
2. Server (in order): verify JWT -> take lock `delete-account:<id>` 60 s -> set `app_metadata.skip_account_deleted_email_webhook=true` (L56) -> SELECT bookmarks' `media_url` -> remove storage objects (errors non-fatal) -> DELETE complaints (failure: rollback flag, 500) -> DELETE bookmarks (failure: rollback flag, 500) -> `auth.admin.deleteUser` (failure: rollback flag, 500 with raw message) -> send farewell mail (non-blocking) -> 200.
3. The `after delete on auth.users` trigger still fires but sees the flag in `old.raw_app_meta_data` and returns without calling the webhook.

**D. Account deletion by admin in Supabase dashboard**
1. Admin deletes the auth user. `vaultix_account_deleted_email_trigger` (after delete, per row) runs `notify_vaultix_account_deleted()` (security definer). It returns early if `old.email` is null or the skip flag is `'true'`, else `pg_net` POSTs to the hard-coded Vercel URL with the hard-coded secret header and `{userId,email,fullName}` (fullName = `full_name` -> `name` -> email local part -> `'Customer'`).
2. `/api/auth/account-deleted` checks the secret, requires `email`, takes lock `account-deleted-webhook:<userId|email>` 300 s, sends the mail, returns 200 (or 500 with no retry; `pg_net` does not retry).
3. Nothing in the repo deletes that user's bookmarks, complaints or media in this path. Whether it happens depends on FK `ON DELETE CASCADE` (unknown, see 2.2).

**E. Returning-user check**
`startGoogleSignIn` flow: `markReturningUser(userId)` writes `localStorage` `vaultix-returning-user` and `vaultix-last-user-id` (`authSession.ts:93-96`). On `/` (`page.tsx:280`) and `/auth` (`auth/page.tsx:33`), `validateStoredReturningUser` POSTs the stored id to `/api/auth/account-status`. `exists:false` -> `clearReturningUser()` and treat as new user; non-OK response, network error or `exists:true` -> treat as returning and start Google sign-in.

**F. Analytics load and PDF export** (`analytics/page.tsx`)
1. Mount: `fetchAnalyticsData()` runs twice (effects at L39-41 and L179-197). It calls `auth.getUser()` then `from("bookmarks").select("*").eq("user_id", user.id)` (L87-90) and aggregates client-side: total, `priority === 3` count, an adaptive window (7/30/90/180/365 days from the oldest bookmark, L103-128), daily buckets and a category count.
2. A Realtime channel `analytics-sync` listens to `postgres_changes` on `public.bookmarks` (no filter) and re-runs the whole fetch silently on every event (L182-192).
3. "Generate Report": dynamic-imports `jspdf` and `html-to-image`, `toPng(dashboardRef)` at pixelRatio 2, adds the PNG as one A4 portrait page scaled to page width, saves `VaultIX-Insights.pdf` (L43-68). `html2canvas` is not used.

---

## 2. Database model (inferred from code; the real schema is NOT in the repo)

### 2.1 What the code references

**`public.bookmarks`** (client writes in `components/BookmarkContainer.tsx:350-362,466-471,517-523`; `types/bookmark.ts`)
`id` (string; optimistic ids use prefix `opt-`), `user_id`, `title`, `url` (nullable), `description`, `domain` (derived from url by `runIX`), `category` (written only as `"URL"`, `"Media"`, `"Media+URL"`), `media_url` (nullable, public URL), `priority` (number 1-3, nullable), `tags` (string[]), `is_archived` (bool), `created_at`, `updated_at` (in the TS type, never written by the client).

**`public.complaints`** (`account/page.tsx:168`, `delete-account/route.ts:101`)
`user_id`, `user_email`, `subject`, `body`, `status` (client sends `"pending"`). Other columns (`id`, `created_at`) are unknown. No code reads this table. The owner presumably reads it in the Supabase dashboard.

**Storage bucket `media`**: flat object names `<slug>-<4 random chars>.<ext>` (no user folder, `BookmarkContainer.tsx:337-343,505-509`). Public URL via `getPublicUrl`, so the bucket is public. Object path is recovered from the URL with the prefix `/storage/v1/object/public/media/`.

**Auth `user_metadata` keys**: `full_name`, `name`, `theme_preference`, `view_preference`, `sort_preference`, `welcome_sent`.
**Auth `app_metadata` keys**: `skip_account_deleted_email_webhook` (plus Supabase-managed `provider`/`providers`).
**`auth.users` columns used by SQL**: `id`, `email`, `raw_app_meta_data`, `raw_user_meta_data`.

**SQL objects**: extension `pg_net` (schema `extensions`); function `public.notify_vaultix_account_deleted()` (plpgsql, security definer, `search_path=public`); trigger `vaultix_account_deleted_email_trigger` AFTER DELETE ON `auth.users` FOR EACH ROW. This is a hand-written trigger, not a Supabase "Database Webhook".
**Realtime**: `postgres_changes` `*` on `public.bookmarks` (`BookmarkContainer.tsx:152`, `analytics/page.tsx:182`).
**Env**: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `GMAIL_USER`, `GMAIL_PASS`, `ACCOUNT_DELETE_WEBHOOK_SECRET`. All six appear in `.env.example` (no missing or extra variables).
**Browser storage keys (not DB)**: `vaultix-returning-user`, `vaultix-last-user-id`, `vaultix-account-deleted-notice`, `vaultix_welcome_checked_<id>`, `vaultix_welcome_pending_<id>`, `vaultix-default-theme`, `vaultix-session-theme`, `vaultix-view-mode`, `vaultix-sort-mode`.

### 2.2 Unknown, needs the live schema

1. RLS enabled and exact policies on `bookmarks` and `complaints` (SELECT/INSERT/UPDATE/DELETE, `with check`). Notably: can a user insert a complaint with another `user_id` or `status:"resolved"`? Can they update `user_id` on a bookmark?
2. Storage policies on `bucket media` (insert/delete/update by owner? any authenticated user? list allowed?). Object names are not user-scoped, so per-user storage RLS cannot rely on a folder.
3. FKs: `bookmarks.user_id` and `complaints.user_id` -> `auth.users(id)`, and their `ON DELETE` action. Determines whether admin-dashboard deletion (flow D) orphans data or fails.
4. Column types, defaults, NOT NULL, length limits (`complaints.subject/body`, `bookmarks.title/description`), `created_at`/`updated_at` defaults and any `updated_at` trigger, `tags` type (text[] vs jsonb), `priority` check constraint.
5. Indexes (at least `bookmarks(user_id)`, `bookmarks(user_id, created_at)`).
6. Realtime publication membership of `bookmarks` and replica identity (affects `payload.old.id` on DELETE and RLS filtering of events).
7. Whether other tables, views, functions or triggers exist (for example `profiles`, a `updated_at` trigger, other `auth.users` triggers) and whether duplicates exist.
8. The live body of `notify_vaultix_account_deleted` (see API-05) and whether the trigger exists and fires. `net._http_response` log for past calls. Whether the live function holds the same secret/URL as the repo.
9. Whether `ACCOUNT_DELETE_WEBHOOK_SECRET` in Vercel equals the secret committed in the SQL (see API-02).
10. PostgREST `max-rows` (default 1000) for the project, which affects `delete-account` and analytics.
11. GoTrue behaviour of `admin.updateUserById` for `app_metadata`/`user_metadata`: merge or replace (see API-10).

### 2.3 Schema smells visible from code

- **Redundant, stale-prone copy**: `complaints.user_email` duplicates `auth.users.email` and is taken from editable form state (`account/page.tsx:170`).
- **Derived columns stored**: `bookmarks.domain` (derived from `url`), `priority` (derived from `ix.importance` when "Auto").
- **Semantic mismatch**: `bookmarks.category` stores the media kind (`URL`/`Media`/`Media+URL`, `BookmarkContainer.tsx:315,357,459`) while `runIX` computes a real `category` (`lib/ixEngine.ts` Development/Learning/Career/Documentation/General) that is never persisted. The "Category Split" chart therefore shows at most 3 buckets (+ "Uncategorized") although `COLORS` has 4 entries.
- **Naming inconsistency**: `bookmarks.description` vs `complaints.body`; `media_url` stores a full public URL instead of a storage path, forcing URL parsing in 3 places.
- **Manual cascade**: `delete-account` hand-deletes `complaints` and `bookmarks` before `deleteUser` (L101-129), which suggests no FK cascade exists, or that the author did not rely on it. Cannot be settled without the schema.
- **`updated_at`** exists in the TS type only.
- **No schema in repo**: `README.md:46` says `supabase/` holds "Database schema & migrations" but only the one trigger migration exists, so tables, RLS and bucket policies cannot be reproduced.

---

## 3. Duplication map

| Thing | Locations |
|---|---|
| Service-role Supabase client (`createClient(URL!, SERVICE_ROLE!, {auth:{autoRefreshToken:false,persistSession:false}})`) | `app/api/auth/account-status/route.ts:4`, `app/api/auth/welcome/route.ts:15`, `app/api/delete-account/route.ts:8` |
| Anon browser client | `lib/supabaseClient.ts:6` (only one; all pages import it) |
| Nodemailer transporter (`service:"gmail"`, `GMAIL_USER/GMAIL_PASS`) | `lib/mailer.ts:9` (shared, cached on `globalThis`), `app/api/auth/welcome/route.ts:6`, `app/api/send-email/route.ts:4`. `accountEmails.ts:75` already uses the shared one |
| `from: "VaultIX" <GMAIL_USER>` string | `welcome/route.ts:52`, `send-email/route.ts:17`, `accountEmails.ts:79` |
| Email HTML shell (same `<style>` dark-mode block, card, logo header, footer) | `welcome/route.ts:55-122`, `send-email/route.ts:21-75`, `lib/accountEmails.ts:19-68`. Brand purple differs: `#9C27B0` in `send-email/route.ts:44` vs `#8b5cf6` elsewhere |
| Signature block "Sravan Kumar / Founder" | `welcome/route.ts:85,109-110`, `accountEmails.ts:56-57` |
| Recipient-name fallback | `welcome/route.ts:47` ("there"), `delete-account/route.ts:43-44` ("Customer"), `accountEmails.ts:8-16` ("Customer"), SQL L32-36 (email local part then "Customer") |
| `full_name \|\| name` metadata read | `welcome/route.ts:47`, `delete-account/route.ts:44`, `account/page.tsx:76,93`, `auth/page.tsx` (existingName), SQL L33-34 |
| Storage public-URL prefix `/storage/v1/object/public/media/` and path slicing | `delete-account/route.ts:80-88`, `BookmarkContainer.tsx:389-393`, `BookmarkContainer.tsx:495-499` |
| Bearer-token parse + `getUser(token)` | `welcome/route.ts:23-34`, `delete-account/route.ts:26-39` (identical) |
| Lock acquire/release pattern | `welcome/route.ts:42-139`, `delete-account:48-153`, `account-deleted:45-67` (all use `lib/requestLocks.ts`; fine, but the key naming and TTLs are ad hoc) |
| Dashboard welcome guard | in-memory `Set` + two sessionStorage keys in `layout.tsx:15,27-36` duplicates what `welcome_sent` + server lock do |
| Fetch-and-aggregate | `analytics/page.tsx:87` and `BookmarkContainer.tsx:230` both load all bookmarks (different pages, no shared hook) |

Suggested consolidation targets: one `lib/supabaseAdmin.ts` (server-only), one `lib/mailer.ts` `sendMail` + `lib/emailTemplates.ts` with an `escapeHtml` helper, one `lib/mediaStorage.ts` `pathFromPublicUrl`, one `lib/requestAuth.ts` `getUserFromRequest`.

---

## 4. Findings

Counts: Critical 2, High 4, Medium 16, Low 8 (30 total, plus 3 out-of-slice observations).

### Critical

**API-01 | Critical | security (abuse, injection) | Confirmed**
`app/api/send-email/route.ts:12-14,18-20,51-58,63`
Evidence: `const { subject, body, userEmail, userName } = await req.json();` with no Authorization check; `to: '<owner-email>'`; `replyTo: userEmail`; `${userName}`, `${userEmail}`, `${subject}`, `${body}` interpolated raw into HTML (L51-58, L63 `href="mailto:${userEmail}"`).
Exploit: anyone on the internet `curl -X POST /api/send-email -d '{"subject":"x","body":"<a href=https://evil>Verify account</a>","userEmail":"\"><a href=...","userName":"Support"}'`. Result: HTML-formatted mail from the real VaultIX Gmail sender into the owner's inbox (phishing with a trusted "Reply Directly" button; attacker-controlled Reply-To). A loop of requests exhausts the shared Gmail SMTP quota (about 500/day for consumer Gmail) or gets the account throttled, which also stops welcome and deletion emails (all use the same `GMAIL_USER`). No rate limit, no size limit.
Root cause: the route was written as an after-the-fact notifier for the client form and never authenticated; no escaping.
Fix: require Bearer auth and use the verified `user.email`/name; validate types and lengths; `escapeHtml` every interpolated value; rate-limit per user (DB or Upstash, not in-memory). Better, drop the route and send the owner mail server-side after a server-side insert.

**API-02 | Critical | security (secrets) | Confirmed in repo (secret equals prod value: Suspected)**
`supabase/migrations/20260401_send_deleted_account_email.sql:24,27`; `supabase/README.md:7-8`
Evidence: `'x-vaultix-webhook-secret', '<REDACTED-SECRET>'` and `url := 'https://vault-ix-ten.vercel.app/api/auth/account-deleted'`. File is tracked (`git ls-files`), introduced in commit `31ecb86`, and the GitHub repo `sravankumar0103/vaultix` is **PUBLIC** (`gh repo view`: `"visibility":"PUBLIC"`). `supabase/README.md:7-8` tells the owner to "replace the placeholder" but the file has no placeholders, so the owner will paste real values into a committed file.
Exploit: if this equals the production `ACCOUNT_DELETE_WEBHOOK_SECRET`, anyone can `POST /api/auth/account-deleted` with that header and `{"email":"victim@x.com","fullName":"<a href=...>"}` and the VaultIX Gmail sends a "Your account has been permanently deleted" email to any address with attacker HTML (see API-03). If it differs, it is still a credential-shaped value in a public repo and in git history. I did not check whether it equals the Vercel value.
Root cause: secret and URL hard-coded in committed SQL; docs refer to placeholders that do not exist.
Fix: rotate `ACCOUNT_DELETE_WEBHOOK_SECRET` now regardless; change the SQL to `<APP_URL>`/`<WEBHOOK_SECRET>` placeholders (or read from `vault.decrypted_secrets`); history rewrite is optional once rotated.

### High

**API-03 | High | security (HTML injection) | Confirmed**
`app/api/send-email/route.ts:51-58`; `app/api/auth/welcome/route.ts:82`; `lib/accountEmails.ts:46`; `app/api/auth/account-deleted/route.ts:42`
Evidence: `<h1 ...>Hi ${userName}!</h1>`, `Hi ${name},<br><br>` with `name` from `payload.fullName`/`user_metadata.full_name`. No `escapeHtml` exists anywhere in the repo. `user_metadata.full_name` is user-editable (`account/page.tsx:94`, `auth/page.tsx:136`) with no sanitising.
Exploit: user sets display name `<img src=x>` or a link; welcome (if `welcome_sent` reset, see API-13) and deletion mails render it (self-targeted). With API-01 or API-02 the attacker controls both recipient and markup (phishing from the trusted sender). Violates `.claude/rules/api-routes.md` ("Escape all user input before putting it into email HTML").
Root cause: template literals with raw interpolation, three copies of the template.
Fix: shared `escapeHtml()` applied to every dynamic value in one `lib/emailTemplates.ts`.

**API-04 | High | data-integrity | Confirmed**
`app/api/delete-account/route.ts:74-140`
Evidence: storage objects removed (L91), then `complaints` deleted (L101), then `bookmarks` deleted (L116), and only then `auth.admin.deleteUser` (L131). On `deleteError` the code restores only the metadata flag (L134) and returns 500.
Failure scenario: Supabase Auth admin API hiccups or rate-limits at L131 -> user sees "Auth deletion failed", still signed in, but all bookmarks and media files are already gone. No rollback is possible for deleted rows/files. The storage step is non-fatal (L95-97) so files can also be deleted while the DB deletes later fail, leaving bookmarks with dead `media_url`.
Root cause: destructive steps ordered data-first, auth-last, with no transaction.
Fix: make the DB cascade do the row deletion (FK `ON DELETE CASCADE`), delete the auth user first, then best-effort storage cleanup; or run rows+auth in one Postgres function and then storage.

**API-05 | High | bug (migration SQL) | Suspected**
`supabase/migrations/20260401_send_deleted_account_email.sql:23`
Evidence: `perform extensions.net.http_post(` while the extension is created `with schema extensions` (L6).
Failure: `pg_net` installs its functions in schema `net`, and the function is normally called as `net.http_post`. `extensions.net.http_post` parses as `database.schema.function`. PostgreSQL rejects a database part that is not the current database ("cross-database references are not implemented"). If the live function is this text, every admin-dashboard user deletion errors inside the AFTER DELETE trigger and, with no exception handler (API-06), aborts the delete.
Verify: `select prosrc from pg_proc where proname='notify_vaultix_account_deleted'` and try a delete of a throwaway user; check `net._http_response`.
Fix: call `net.http_post(...)` (and verify the schema on the project).

**API-06 | High | reliability | Confirmed**
`supabase/migrations/20260401_send_deleted_account_email.sql:14-42`
Evidence: no `exception when others` block around `http_post`; trigger is `after delete ... for each row` (L45-49).
Failure: any failure in the notification (extension missing, bad function name per API-05, pg_net queue problem) raises inside the same transaction as the user delete, so an email-only concern blocks deleting a user from the dashboard. Also the call is fire-and-forget: the route returning 500 (`account-deleted/route.ts:61`) is never retried.
Fix: wrap the `perform` in `begin ... exception when others then raise warning ... end;`.

### Medium

**API-07 | Medium | security | Confirmed**
`app/api/auth/account-deleted/route.ts:25`
Evidence: `if (req.headers.get("x-vaultix-webhook-secret") !== webhookSecret)`
Failure: character-by-character `!==` is not constant-time. Rule file requires constant-time comparison. Practical exploitability over the network is low but the rule is violated.
Fix: `crypto.timingSafeEqual` on equal-length Buffers (hash both with SHA-256 first to equalise length).

**API-08 | Medium | security (enumeration, abuse) | Confirmed**
`app/api/auth/account-status/route.ts:10-25`
Evidence: unauthenticated POST; `supabaseAdmin.auth.admin.getUserById(userId)` for arbitrary string.
Failure: anyone can run unlimited service-role Auth Admin calls (shared rate budget with welcome/delete routes) and learn whether a given UUID has an account (low practical value since UUIDs are random, but the endpoint exists to answer exactly that). It trusts a body-supplied id, contrary to the route rules.
Fix: rate-limit, validate UUID format before the admin call, or replace the check with a client-side `auth.getUser()` result so no public oracle is needed.

**API-09 | Medium | bug (error handling) | Confirmed**
`app/api/auth/account-status/route.ts:21-22,28`
Evidence: `if (error || !data.user) return { exists:false }` but the outer `catch` returns `{ exists:true }`.
Failure: a transient Supabase error (5xx, rate limit) returned in `error` is reported as "account deleted", so the client runs `clearReturningUser()` (`authSession.ts:145`) and treats a real user as new. Opposite failure direction from the catch branch.
Fix: only report `exists:false` for a "user not found" error (status 404 / `user_not_found`); treat other errors as `exists:true`.

**API-10 | Medium | data-integrity | Suspected**
`app/api/delete-account/route.ts:14-22,45,56-64,108,123,134,155`
Evidence: rollback is `updateUserById(userId, { app_metadata: originalAppMetadata })` where `originalAppMetadata` never contains the skip key.
Failure: if GoTrue merges `app_metadata` (I believe it merges top-level keys; unverified here), the rollback does not remove `skip_account_deleted_email_webhook`, so after a failed self-delete the flag stays `true` and a later admin deletion of that user silently skips the email. Also, the outer `catch` at L155 (thrown exception from any step) does not roll back at all.
Verify: failed deletion test then inspect `raw_app_meta_data`.
Fix: rollback with `{[FLAG]: null}` (or `false`) explicitly, and roll back in a `finally`-style path.

**API-11 | Medium | security (error leakage) | Confirmed**
`app/api/delete-account/route.ts:137`; `app/dashboard/account/page.tsx:144-145`
Evidence: `{ error: \`Auth deletion failed: ${deleteError.message}\` }`; client shows `body.error` in a toast.
Failure: raw Supabase Auth error text reaches the UI. Rule: "Never return raw Supabase error objects to the client".
Fix: return a fixed message, log the real one.

**API-12 | Medium | data-integrity | Confirmed (cap value Suspected)**
`app/api/delete-account/route.ts:74-99`
Evidence: `const { data: userBookmarks } = await supabaseAdmin.from("bookmarks").select("media_url")` with no `error` check and no pagination; `.filter(Boolean) as string[]`.
Failure: (a) a SELECT error is ignored, so storage is silently skipped; (b) PostgREST default `max-rows` 1000 truncates results for large vaults, orphaning media in the public bucket after the account is gone; (c) storage errors are non-fatal (L95). Orphans are public URLs that remain reachable.
Fix: check `error`, page through results (or delete by listing), fail loudly or log orphans.

**API-13 | Medium | reliability / abuse | Confirmed (cross-instance race Suspected)**
`app/api/auth/welcome/route.ts:37-44,125-136`; client write path `account/page.tsx:94`
Evidence: mail is sent (L125) before the flag is set (L128); an update error is only logged and the route still returns `success:true` (L132-136); the dedupe lock is per instance.
Failure: (1) metadata update fails -> client records `checked` for the tab session -> next browser session sends another welcome mail, repeating until the update succeeds. (2) Two Vercel instances handling concurrent first requests both pass the check and both send. (3) Because `welcome_sent` lives in user-writable `user_metadata`, a signed-in user can `updateUser({data:{welcome_sent:false}})` and re-trigger mail to their own address, burning shared Gmail quota. Also `user_metadata: {...user.user_metadata, welcome_sent:true}` spreads a stale snapshot (if GoTrue replaces rather than merges, it can overwrite a concurrent `theme_preference`/`view_preference` write).
Fix: store the flag in `app_metadata` (server-only), set it **before** sending with a conditional update, or track in a DB table with a unique constraint.

**API-14 | Medium | consistency / reliability | Confirmed**
`lib/requestLocks.ts:1-23`; used at `welcome/route.ts:42`, `delete-account/route.ts:48`, `account-deleted/route.ts:45`
Evidence: `Map` on `globalThis`; documented in `.claude/GOTCHAS.md`.
Failure: on Vercel each lambda instance has its own map and instances are recycled, so the locks only dedupe same-instance retries. Two near-simultaneous delete requests can both run `bookmarks`/`auth` steps; the second gets 4xx from Supabase after the first succeeds but may have already run the flag-set and deletion steps. The 300 s webhook TTL (L45) is released in `finally` so it adds no protection. Treat as false assurance; the docs already say not to rely on them.
Fix: rely on idempotent operations or a DB-side unique/advisory lock.

**API-15 | Medium | security / bug (input validation) | Confirmed**
`app/dashboard/account/page.tsx:161-197,357-364,365-373`
Evidence: only `.trim()` emptiness check (L162); no `maxLength` on the input/textarea; `user_email: email` from editable state (L170) and `status: "pending"` set by the client (L173); button has no `disabled`/in-flight state; `res.ok` of `/api/send-email` never read (L179-188).
Failure: double-click inserts two complaint rows and sends two mails; a user can submit a complaint under a different `user_email`, or megabyte bodies; a failed mail is invisible; `status` can be forged unless RLS/column default prevent it.
Fix: add `maxLength`, an `isSubmitting` guard, send `user.email` verified server-side, enforce length/status via DB constraints or a server route.

**API-16 | Medium | bug (error handling) | Confirmed**
`app/dashboard/account/page.tsx:93-102`
Evidence: `await supabase.auth.updateUser({ data: ... })` and `await supabase.auth.updateUser({ email })` with the `{ error }` result ignored; the `try/catch` only catches thrown errors, and supabase-js returns errors.
Failure: failed update (network/validation/duplicate email) still shows "Profile updated successfully" / "Confirmation email sent to new address". The local `email` state also keeps the unconfirmed value and is later used as `user_email` in complaints.
Fix: destructure `{ error }` from each call and show the error toast; revert local state on failure.

**API-17 | Medium | performance | Confirmed**
`app/dashboard/analytics/page.tsx:39-41,87-90,179-197`
Evidence: `.select("*")` of all rows; two effects each call `fetchAnalyticsData()` on mount; Realtime handler refetches the entire table on every `INSERT/UPDATE/DELETE` with no debounce and no `user_id` filter on the subscription.
Failure: every page open runs two full-table reads, and importing N bookmarks triggers N further full reads. Only `created_at`, `priority`, `category`, `is_archived` are needed.
Fix: single effect, `select("created_at,priority,category")`, debounce the realtime callback, or count server-side with RPC/views.

**API-18 | Medium | duplicate | Confirmed**
See section 3.
Evidence: 3 service-role clients, 3 transporters (2 not using `lib/mailer.ts`), 3 email HTML shells, 3 copies of the storage-prefix parser, 2 copies of Bearer auth.
Failure: drift is already visible (logo colour `#9C27B0` vs `#8b5cf6`, fallback names "there" vs "Customer", transporter created at module load in two routes vs lazily in the shared one). Fix: consolidate per the map in section 3 (rule: "Duplicated Supabase admin clients go into one server-only module").

**API-19 | Medium | security / consistency (hard-coded PII and URLs) | Confirmed (stale URL Suspected)**
`app/api/send-email/route.ts:18`; SQL L24; `README.md:99,104`
Evidence: owner's personal Gmail address hard-coded in a public repo; SQL posts to `https://vault-ix-ten.vercel.app` while the README and `CLAUDE.md` give the production URL `https://vaultix-sk.vercel.app`.
Failure: owner email is a permanent spam/phishing target; if `vault-ix-ten` is an older deployment, admin-deletion webhooks may go to a stale or unowned host (the secret from API-02 would be sent to it). Needs the live SQL to confirm which host is real.
Fix: owner address from an env var (needs owner approval to add one), URL as a placeholder in SQL, confirm the live host.

**API-20 | Medium | data-integrity | Suspected**
`supabase/migrations/20260401_send_deleted_account_email.sql`, `lib/accountEmails.ts:47`
Evidence: the admin-deletion path only sends mail; the mail says "All your bookmarks, files, and personal data have been removed from our systems."
Failure: if the FKs have no `ON DELETE CASCADE` (or do not exist), an admin deletion either fails (FK violation) or leaves bookmark rows, complaints and public media files while telling the user everything is gone. Needs live schema (item 3 in 2.2).
Fix: confirm cascade; add a storage cleanup path for the admin flow (for example a trigger that removes `storage.objects` rows or a periodic orphan sweep).

**API-21 | Medium | reliability | Suspected**
`app/dashboard/layout.tsx:124-153` (caller of the welcome route, outside my slice)
Evidence: the `onAuthStateChange` callback is `async` and awaits `supabase.auth.getUser()` (L132), `getSession()`/`refreshSession()` and a fetch inside `runWelcome` (L153).
Failure: supabase-js documents that awaiting other Supabase auth calls inside this callback can deadlock because the callback runs under the auth lock. Symptoms: welcome request never sent / dashboard bootstrap hanging. Not reproduced.
Fix: defer with `setTimeout(() => ..., 0)` or move the work into a normal effect after the event.

**API-22 | Medium | reliability (error handling) | Confirmed**
`app/api/auth/account-deleted/route.ts:29-43`
Evidence: `payload = await req.json()` then `payload.email?.trim()` with no outer `try/catch` and no type check.
Failure: JSON `null` makes `payload.email` throw; `{"email": 5}` throws on `.trim()`. Both bypass the route's own error shape (unhandled exception -> framework 500). Needs a valid secret, so impact is low once API-02 is fixed. `userId` is also used unvalidated in the lock key (L43).
Fix: parse as `unknown`, validate string types/lengths, wrap in `try/catch` per the route rules.

### Low

**API-23 | Low | bug | Confirmed**
`app/dashboard/analytics/page.tsx:131-133`
Evidence: `windowStart = new Date(); windowStart.setDate(windowStart.getDate() - (windowDays - 1))` keeps the current time-of-day.
Failure: bookmarks created on the first bucket day earlier than "now" in the day are excluded from `recent` and from the chart although the bucket exists, so the first bar and the Growth stat are slightly low.
Fix: `windowStart.setHours(0,0,0,0)`.

**API-24 | Low | bug | Suspected**
`app/dashboard/analytics/page.tsx:43-68`
Evidence: the captured dashboard is placed as a single image on one A4 page scaled to full page width; the exported node also contains the "Generate Report" button; failures only `console.error`.
Failure: on narrow viewports (tall, narrow layout) image height exceeds 297 mm and the PDF clips; user gets no feedback on error.
Fix: paginate or fit-to-page, hide the button during capture (`filter` option), show an error toast.

**API-25 | Low | dead-code | Confirmed**
`app/dashboard/analytics/page.tsx:7-16`
Evidence: `Globe`, `ShieldCheck`, `Search` imported and unused; L296 comment `footer removed for space consolidation into header`.
Fix: remove unused imports and the stale comment.

**API-26 | Low | type-safety | Confirmed**
`any`: `analytics/page.tsx:28,105,136,160`; `AnalyticsChart.tsx:19,38,83`; `send-email/route.ts:81` (`catch (err: any)`). Non-null `!` on env/user: `account-status/route.ts:5-6`, `welcome/route.ts:16-17,48`, `delete-account/route.ts:9-10,42`, `supabaseClient.ts:3-4`. Cast `as Record<string, unknown>` `delete-account/route.ts:45`, `as string[]` L88. `req.json()` is destructured untyped in `send-email/route.ts:14`.
Failure: module-level `createClient(undefined!, ...)` in the three routes throws at import when an env var is missing (the failure shows at build or cold start, not as a clear 500). `user.email!` is undefined for phone or anonymous users and produces `to: undefined`.
Fix: a shared env helper that throws a clear message; replace `any` with `Bookmark`/chart types; narrow `catch` as `unknown`.

**API-27 | Low | dependency | Confirmed**
`package.json`: `resend` (^6.9.3), `@supabase/auth-helpers-nextjs` (^0.15.0, deprecated), `html2canvas` (^1.4.1) have **zero imports** in `*.ts/tsx/mjs` (grep). `html-to-image` is what the PDF export uses (`analytics/page.tsx:49`). `@types/nodemailer ^7` vs `nodemailer ^8`. `README.md:33` still advertises html2canvas. (jsPDF can optionally use html2canvas only via `.html()`, which is not called.)
Fix: remove the three unused packages (owner approval required), align the types major, fix the README line.

**API-28 | Low | consistency | Confirmed**
`supabase/README.md:5-9` vs the SQL: README tells the owner to replace placeholders that do not exist; it omits enabling `pg_net`, RLS, bucket policies, FKs. `README.md:46` claims a schema exists in `supabase/`. Also the migration name `20260401_send_deleted_account_email.sql` is fine, but the repo has no baseline migration.
Fix: add the baseline schema export (tables, RLS, bucket policy) and correct the README steps.

**API-29 | Low | security | Confirmed**
`app/api/delete-account/route.ts:26-39,129`
Evidence: any valid JWT can delete the account; the "type DELETE" check exists only in the browser (`account/page.tsx:129`).
Failure: a stolen or leaked access token (1 h life) permanently deletes an account without re-authentication. Standard trade-off, but irreversible.
Fix: optionally require a recent re-auth or a server-checked confirmation token.

**API-30 | Low | consistency | Confirmed**
`app/dashboard/analytics/page.tsx:101,233-235` and chart code: `priority === 3` magic number; "Total Assets" includes archived bookmarks (`is_archived` is never considered); `COLORS` has 4 entries for categories that are only `URL`/`Media`/`Media+URL`/`Uncategorized` (see 2.3). `account/page.tsx:58` `setTimeout` toast timer is never cleared (rule: clean up timers).
Fix: use a shared constant, decide whether archived counts, clean the timer in an effect.

### Observed outside my slice (for the owner of the BookmarkContainer slice)

- **OOS-01** `components/BookmarkContainer.tsx:393` `supabase.storage.from("media").remove([filePath])` is not awaited and its error ignored, and runs before the DB delete (L397). If the DB delete fails the row is restored (L400-402) pointing at a deleted file. On update (L495-500) the old object is removed before the new upload and DB update succeed.
- **OOS-02** Upload names are flat, with an extension taken from the user filename (`BookmarkContainer.tsx:337-343,505-509`), in a public bucket; no type/size validation was seen in the lines I read (rule requires it).
- **OOS-03** `BookmarkContainer.tsx:161,194` leave `console.log` debug output of Realtime payloads in production (contains user rows).

---

## 5. Full data-layer map (every Supabase call)

| Call | Where |
|---|---|
| `supabase.auth.getUser()` | `account/page.tsx:63`, `analytics/page.tsx:72`, `layout.tsx:132`, `BookmarkContainer.tsx:106`, `app/auth/page.tsx:69`, `app/page.tsx:166` |
| `auth.getSession()` / `refreshSession()` | `account/page.tsx:134`, `layout.tsx:51,64`, `auth/page.tsx:53,147`, `app/page.tsx:151` |
| `auth.onAuthStateChange` | `layout.tsx:124`, `auth/page.tsx:97`, `app/page.tsx:185` |
| `auth.updateUser({data})` | `account/page.tsx:94,115`, `auth/page.tsx:136`, `BookmarkContainer.tsx:217,273` |
| `auth.updateUser({email})` | `account/page.tsx:97` |
| `auth.signOut` | `lib/authSession.ts:52,76` |
| `auth.signInWithOAuth` (google) | `lib/authSession.ts:157` |
| Admin `auth.getUser(token)` | `welcome/route.ts:31`, `delete-account/route.ts:35` |
| Admin `auth.getUserById` | `account-status/route.ts:19` |
| Admin `auth.updateUserById` | `welcome/route.ts:128`, `delete-account/route.ts:15,56` |
| Admin `auth.deleteUser` | `delete-account/route.ts:131` |
| `from("bookmarks")` select | `BookmarkContainer.tsx:230` (no user filter, relies on RLS), `analytics/page.tsx:88` (with `eq("user_id")`), admin `delete-account/route.ts:75` |
| `from("bookmarks")` insert | `BookmarkContainer.tsx:350` |
| `from("bookmarks")` update | `BookmarkContainer.tsx:426,442,517` (filter by `id` only, RLS must enforce ownership) |
| `from("bookmarks")` delete | `BookmarkContainer.tsx:397` (by `id`), admin `delete-account/route.ts:116` |
| `from("complaints")` insert | `account/page.tsx:168` |
| `from("complaints")` delete | admin `delete-account/route.ts:101` |
| Storage `media` upload / getPublicUrl / remove | `BookmarkContainer.tsx:343,346,393,499,509,512`; admin remove `delete-account/route.ts:91` |
| Realtime `postgres_changes` on `bookmarks` | `BookmarkContainer.tsx:152`, `analytics/page.tsx:182` |
| SQL trigger -> `/api/auth/account-deleted` | `supabase/migrations/20260401_send_deleted_account_email.sql:23-39` |
| API fetches | `/api/delete-account` (`account/page.tsx:138`), `/api/send-email` (`account/page.tsx:179`), `/api/auth/welcome` (`layout.tsx:43`), `/api/auth/account-status` (`authSession.ts:131`), `/api/auth/account-deleted` (SQL only) |

No `.rpc(` calls exist. No other tables, buckets or API routes are referenced.
