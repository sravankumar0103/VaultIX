# VaultIX codebase cleanup: security, data integrity, bugs, dead code, types and lint

**Status:** written 25 Nov 2026 against `177433b` (branch `codebase-cleanup`). One file by the owner's choice: decisions, audit and work together. Self-reviewed (see the end). **Executed** on 26 Nov 2026 (Task 29 dropped as redundant; see the [Run log](#run-log)), merged into `main` in PR #1 on 27 Nov 2026 and deployed. Browser checks, the final whole-branch review, the security-auditor pass and the simplify pass were skipped. The step checkboxes below were not ticked as the work was done; open work is in [../TODO.md](../TODO.md).

> **For agentic workers:** REQUIRED SUB-SKILL: use `superpowers:subagent-driven-development` (via `/run-plan docs/superpowers/plans/2026-11-25-codebase-cleanup.md`). The main session only orchestrates: it dispatches each task to the agent named in "Task dispatch" with an explicit `subagent_type`, `model` **and `effort`** (agent frontmatter is not trusted), runs the task's checks itself, then dispatches the named reviewer. Tasks in one wave run **in parallel** in one checkout, one lane each, **but never more than 5 agents at the same time** (owner's laptop limit; see "Concurrency cap"); waves run in order. Steps use checkbox (`- [ ]`) syntax.

**Goal:** improve the existing app's engineering quality (security, data integrity, bugs, dead code, duplication, performance, types and lint) with **no new features and no lost functionality**. Existing features keep working, and may get better.

**Architecture:** shared server modules (`lib/server/*`, `lib/email/*`) replace per-route copies; pure logic moves into small `lib/*` helpers pinned by Vitest tests written first; the two hot UI files are split early so later waves can own their parts; database changes are additive SQL files the owner applies by hand behind stop-gates.

**Tech stack:** Next.js 16 App Router, React 19, TypeScript strict, Tailwind 4, Framer Motion, Supabase (Google OAuth, Postgres, Storage bucket `media`, Realtime), Nodemailer over Gmail, Vitest (new, dev only).

**Spec:** `docs/superpowers/audit/AUDIT.md` (V-001 to V-104; an entry marked "Revised 25 Nov 2026" wins over its original text) and `docs/superpowers/audit/DECISIONS.md` (D1 to D8, live-schema facts, Auth URL configuration). Both are binding; this plan carries what each task needs, so an executor needs nothing else. Link to a V-ID only for extra evidence.

**Branch:** `codebase-cleanup` (exists, checked out). **Base:** `main` @ `177433b`. **Review base:** `git diff 177433b...HEAD`. At the start the only changes are `.gitignore` (the owner's edit) and the untracked `docs/superpowers/` (audit, decisions, overview, this plan). Task 0 commits `.gitignore` only; `docs/superpowers/` stays uncommitted until the owner says so.

**How we got here:** a read-only audit (25 Nov 2026) produced 95 findings from four area reports; a gap review against the live-schema facts the owner supplied added V-096 to V-104 and revised several entries; the owner ruled on D1 to D8 the same day. Nothing has been implemented.

## Contents

1. [Decisions (do not reopen)](#decisions-do-not-reopen)
2. [Decision and finding coverage](#decision-and-finding-coverage)
3. [Owner actions and stop-gates](#owner-actions-and-stop-gates)
4. [Not in this plan](#not-in-this-plan)
5. [How this run behaves](#how-this-run-behaves)
6. [Review Focus](#review-focus)
7. [Global Constraints](#global-constraints)
8. [Visible changes (exact before and after)](#visible-changes-exact-before-and-after)
9. [How tests run](#how-tests-run)
10. [Task dispatch](#task-dispatch)
11. [Waves and file ownership](#waves-and-file-ownership)
12. [Browser checks](#browser-checks)
13. [API responses, user-facing copy and migrations](#api-responses-user-facing-copy-and-migrations)
14. [Commits](#commits)
15. Tasks: [Wave 0](#wave-0) (0-1) · [Wave 1](#wave-1) (2-14) · [Wave 2](#wave-2) (15-25) · [Wave 3](#wave-3) (26-28) · [Wave 4](#wave-4) (29-32, behind Gate A) · [Wave 5](#wave-5) (33-34) · [Wave 6](#wave-6) (35)
16. [Done when](#done-when) · [Corrections found while planning](#corrections-found-while-planning) · [Self-review](#self-review) · [Run log](#run-log)

---

## Decisions (do not reopen)

**Owner rulings (25 Nov 2026, DECISIONS.md §1):**

| # | Decision | Tasks |
|---|---|---|
| D1 | Secret values are never visible to anyone: not in the repo, not in SQL files, not in function bodies others can read, not in logs. The leaked webhook secret is rotated and the new value is never committed (nor written in chat or any file). It lives in Supabase Vault and in Vercel only. | Gate 0, 3, 31 |
| D2 | The live domain is `vaultix-sk.vercel.app`. A later, separate task changes it. The webhook URL is not hard-coded anywhere: it lives in Vault, so a domain change needs no code or SQL edit. | Gate 0, 31, 34 |
| D3 | Fix real bugs even when the fix is visible (dark mode, double audio, stuck loaders, category filter, accessibility). Design and layout stay as they are. Anything that changes look or behaviour beyond fixing a bug goes back to the owner first (here: listed under "Not in this plan"). | all UI tasks; see "Visible changes" |
| D4 | Sign-out ends only this device's session; sign-in switches to the PKCE flow (no tokens in the URL); auto sign-in on `/auth` stays but stops looping and shows errors. | 4, 15, 16, 17 |
| D5 | Packages: upgrade `next`, `jspdf`, `nodemailer` to patched versions; remove the truly unused `html2canvas` and `@supabase/auth-helpers-nextjs`; keep `nodemailer`, `jspdf`, `html-to-image`. | 2 |
| D6 | Add a small Vitest setup for the risky logic. | 1, and every TDD task |
| D7 | The feedback recipient moves from a hard-coded address to the env var `FEEDBACK_TO_EMAIL`. | 18, Gate D |
| D8 | Keep the `resend` package (a later, separate task moves welcome and feedback mail to it). Its `svix`/`uuid` advisories stay open. | 2 |

**Planning decisions (made here; the run treats them like D-rulings):**

| # | Decision | Reason | Task |
|---|---|---|---|
| P1 | PKCE keeps today's two redirect targets (`/dashboard` and `/auth?profile=1`); no new callback route. supabase-js exchanges the `?code=` itself (`detectSessionInUrl`, default on). | Both targets are already in the exact-URL allow-list on both hosts, so sign-in cannot break on a missing entry; fewest moving parts. Gate B still confirms. | 15 |
| P2 | `delete-account` order that works with or without the FK migration: collect media paths (error = stop) → delete complaints → delete the auth user → delete bookmarks by `user_id` → remove storage objects → email. | A failed auth delete then loses no bookmark or file (V-005), and the code can ship before Gate C. Complaints are deleted first because today's `NO ACTION` FK blocks the auth delete otherwise. | 19 |
| P3 | Admin deletion cleans media: the trigger becomes `BEFORE DELETE`, collects the user's media object paths from `bookmarks`, and sends them as `mediaPaths`; the webhook route removes them with the service role. | An `AFTER DELETE` trigger fires after the FK cascade (Postgres runs same-timing triggers in name order, and `RI_ConstraintTrigger_*` sorts before `vaultix_*`), so the rows linking files to the user are gone. No sweep job (new infra) is needed. | 31 |
| P4 | `complaints.user_id` becomes `ON DELETE CASCADE` (not `SET NULL`). | Matches the deletion email ("all your … personal data have been removed") and what in-app deletion already does. | 30 |
| P5 | New FKs and CHECKs are added `NOT VALID` and validated in the same file only when no row breaks them; `SET NOT NULL` only when no null exists. No row is deleted. The only data write is filling a null `created_at` from `updated_at` (or `now()`). | DB safety rules: never lose data, never truncate. | 30, 32 |
| P6 | `bookmarks.visit_count` is kept and documented as unused (`comment on column`). Never dropped. | Owner brief: never drop columns. | 32 |
| P7 | The feedback flow moves server-side: `POST /api/send-email` (path kept) verifies the Bearer token, validates `subject` 1-200 and `body` 1-5000 characters, refuses more than 5 reports per user per rolling hour (429), inserts the complaint with the service role (`user_id` and `user_email` from the verified user, `status` from the column default), then mails `FEEDBACK_TO_EMAIL`. | Closes V-002 and V-018 with no new table, package or store; the counting uses rows that already exist. | 18 |
| P8 | Uploads accept exactly what the file input already advertises (`image/*`, `video/*`, `application/pdf`) up to 50 MB (the Supabase free-plan upload limit, so nothing that uploads today is refused). File name: today's slug + `-` + 8 random hex characters + an extension taken from the MIME type. | V-035 without an owner ruling on limits: no working upload is refused. | 9, 21 |
| P9 | No `sandbox` on the media iframe. Safety comes from an http(s) allow-list at save and at render. | Chrome does not render PDFs inside a sandboxed iframe, so `sandbox` would break the PDF theatre (V-037's own risk note). | 8, 23 |
| P10 | Email HTML stays byte-identical for plain names: the feedback mail keeps its `#9C27B0` accent, the welcome mail keeps the fallback name "there", the deletion mail keeps "Customer". | Unifying them is a visible choice (V-021) the owner did not make. | 5 |
| P11 | Categories page buttons: **All**, **URL**, **Media**. `URL` shows `URL` and `Media+URL` rows; `Media` shows `Media` and `Media+URL` rows; legacy categories (`General`, …) show under All. | D3 names the category filter; this adds one button and loses no row. | 9, 22 |
| P12 | `ThemeProvider` marks itself hydrated with `useSyncExternalStore` (server snapshot `false`, client `true`) instead of a `requestAnimationFrame`. | Removes the extra loader frame (V-090) without `setState` in an effect (a lint error under the React compiler rules). | 11 |
| P13 | `BookmarkContainer.tsx` is split in Wave 1 (toolbar, sub-filters, form modal, delete modal). The add/edit form keeps its own field and file state and unmounts on close. | Makes the hottest file ownable one lane per wave, and fixes V-008 at the root. Consequence (visible): an unsaved add-draft is no longer kept after closing the modal. | 6 |
| P14 | Migration names fix the apply order: `supabase/migrations/20261125_01_bookmarks_rls.sql`, `_02_user_foreign_keys.sql`, `_03_account_deleted_webhook_vault.sql`, `_04_bookmarks_complaints_hardening.sql`; the documentation baseline is `20260101_baseline_live_schema.sql`. | `YYYYMMDD_<description>.sql` per `.claude/rules/supabase-data.md`; the `0N` prefix gives a stable order on one date. | 29-32, 34 |
| P15 | Tests are colocated `*.test.ts` files beside the code they test; Vitest runs in the `node` environment with the `@` alias set in `vitest.config.mts`; the only new package is `vitest`. Browser storage is stubbed with `vi.stubGlobal`. | CLAUDE.md: no new top-level folder; D6: Vitest-related dev deps only. | 1 |
| P16 | Client code checks public env vars with `requireValue(process.env.NEXT_PUBLIC_SUPABASE_URL, "NEXT_PUBLIC_SUPABASE_URL")`; server code uses `requireEnv(name)`. | Next inlines only literal `process.env.NEXT_PUBLIC_*` reads; a dynamic `process.env[name]` is `undefined` in the browser bundle. | 5, 15 |
| P17 | Analytics "Total Assets" keeps counting archived bookmarks; only `priority === 3` becomes the named constant `HIGH_PRIORITY`. | Counting archived is a product decision (V-093) the owner did not make. | 24 |
| P18 | YouTube/Vimeo thumbnails: the category gate is removed, so a plain YouTube or Vimeo link shows its thumbnail; clicking still opens the link in a new tab. | The code's evident intent (it is unreachable today, V-010); D3 bug fix. Listed under "Visible changes". | 23 |
| P19 | Greeting fallback for a user with no name: the email's local part, else "there" (never the owner's name). | V-073. | 22 |
| P20 | Supabase Auth merges `app_metadata`/`user_metadata` keys on admin update, and a `null` value removes a key. Rollbacks set the key to `null`. | V-016; checked after the run by the read-only SQL in Gate C. | 19, 20 |
| P21 | Security headers without a Content-Security-Policy. | A CSP can break the inline theme script, the video and the Google favicons (V-088); it needs its own design. | 14 |
| P22 | Welcome-email flag moves to `app_metadata.welcome_sent` (server-only), set **before** sending and set back to `null` if the send fails; an existing `user_metadata.welcome_sent === true` still counts as sent. | V-015 without sending existing users a second welcome. | 20 |
| P23 | Storage object names stay flat (no `user_id/` prefix). | A prefix changes `media_url` for every consumer and needs Storage policy work (V-036); not a bug fix. | 9 |
| P24 | Browser checks that create, edit or delete run only in the owner's **test** account, on rows titled `[ui-check] …` that the check created itself. | localhost talks to the production Supabase project; real users' data is never touched. | Gate S, all B-checks |
| P25 | The `.gitignore` commit uses scope `deps` (repo tooling; CLAUDE.md lists no closer scope). | CLAUDE.md commit format. | 0 |

---

## Decision and finding coverage

**D-rulings:** D1 → Gate 0, Tasks 3, 31 · D2 → Gate 0, Tasks 31, 34 · D3 → "Visible changes" table, every UI task · D4 → Tasks 4, 15, 16, 17 · D5 → Task 2 · D6 → Task 1 · D7 → Task 18, Gate D · D8 → Task 2 (keeps `resend`). **8/8.**

**Findings.** "Not in plan" items are listed with reasons in [Not in this plan](#not-in-this-plan); "Owner" items are in [Owner actions and stop-gates](#owner-actions-and-stop-gates). Where one entry has parts, each part is named.

| V | Sev | Handled by |
|---|---|---|
| V-001 | Critical | Gate 0 (rotate via Vault); Task 3 (repo file); Task 31 (live function reads Vault) |
| V-002 | Critical | Task 18; Gate D |
| V-003 | High | Task 2 |
| V-004 | High | Task 5 |
| V-005 | High | Task 19 (P2) |
| V-006 | High | Task 31; Gate C |
| V-007 | High | Task 11 |
| V-008 | High | Task 6 (P13) |
| V-009 | High | Task 21 |
| V-010 | High | Task 8 (helper); Task 23 |
| V-011 | High | Task 7 |
| V-012 | High | Task 26 (one video, unmute the visible one); re-encoded video and poster: Not in plan |
| V-013 | Medium | Task 20 (UUID check); Task 4 (client timeout); rate limit: Not in plan |
| V-014 | Medium | Task 20 |
| V-015 | Medium | Task 20 (P22) |
| V-016 | Medium | Task 19; Gate C optional SQL |
| V-017 | Medium | Task 5 (documented as best effort); DB lock: Not in plan |
| V-018 | Medium | Task 18 (code); Task 32 (DB) |
| V-019 | Medium | Task 18 (recipient env var); Task 31 (URL in Vault); Gate 0 (old alias check) |
| V-020 | Medium | Task 30 (cascade); Task 31 (media cleanup, P3) |
| V-021 | Medium | Task 5 |
| V-022 | Medium | Task 17 |
| V-023 | Medium | Task 4; Task 17 |
| V-024 | Medium | Task 15; Gate B |
| V-025 | Medium | Task 16 |
| V-026 | Medium | Task 4; Task 16 |
| V-027 | Medium | Task 4 (helper); Tasks 16, 17 |
| V-028 | Medium | Task 18 |
| V-029 | Medium | Task 11 |
| V-030 | Medium | Task 21 |
| V-031 | Medium | Task 21 (column list); pagination: Not in plan; Owner reads `max-rows` (Gate A) |
| V-032 | Medium | Task 9 (filter rule); Task 22 (All button) |
| V-033 | Medium | Task 23 (prop); Task 28 (wiring) |
| V-034 | Medium | Task 9; Task 21 |
| V-035 | Medium | Task 9; Task 21 (P8) |
| V-036 | Medium | Task 32 (owner-scoped Storage policies only if Gate A shows them loose); per-user paths and signed URLs: Not in plan |
| V-037 | Medium | Task 8; Task 21 (save); Task 23 (render) |
| V-038 | Medium | Task 8; Task 23 |
| V-039 | Medium (Critical if RLS loose) | Task 21 (defence in depth); Task 29 (conditional); Gate A |
| V-040 | Medium | Task 21 |
| V-041 | Medium | Task 23 (lazy images); Task 27 (one listener); image transforms and favicon proxy: Not in plan |
| V-042 | Medium | Task 24 |
| V-043 | Medium | Task 22 |
| V-044 | Medium | Task 27 |
| V-045 | Medium | Task 13 (loader); Task 16 (auth form); Task 26 (landing h1, toast, reduced motion); mute button: Not in plan |
| V-046 | Medium | Task 13 (labels, contrast); dead links: Not in plan |
| V-047 | Medium | Task 16 |
| V-048 | Medium | Task 11 (404 SVG entry, duplicate icon); resized images: Not in plan |
| V-049 | Medium | Task 12 |
| V-050 | Medium | Task 25; Task 26 (memoised callback, lazy section); smaller blur radii: Not in plan |
| V-051 | Medium | Task 33 (every task keeps its own files lint-clean) |
| V-052 | Medium | Tasks 9, 21, 23, 24, 25, 26, 33 |
| V-053 | Medium | Task 2 (`resend` kept, D8) |
| V-054 | Medium | Task 10; Tasks 18, 21, 24 (callers) |
| V-055 | Medium | Task 17 |
| V-056 | Medium | Task 9; Tasks 19, 21 (callers) |
| V-057 | Medium | Task 11 (inline script); Task 17 (user context); Task 21 (container stops writing theme keys); Task 28 (callers read the context) |
| V-058 | Medium | Gate A; Task 34 (baseline) |
| V-059 | Medium | Task 1 |
| V-060 | Low | Task 12 |
| V-061 | Low | Task 6 (container); Task 7 (card); Task 24 (analytics) |
| V-062 | Low | Tasks 4, 11, 13, 25, 33 |
| V-063 | Low | Task 5 (`secretsMatch`); Task 31 |
| V-064 | Low | Not in plan |
| V-065 | Low | Task 34 |
| V-066 | Low | Task 5 |
| V-067 | Low | Tasks 5, 15, 19, 25, 26 |
| V-068 | Low | Task 33 |
| V-069 | Low | Not in plan (schema redesign); recorded in Task 34 |
| V-070 | Low | Task 8 |
| V-071 | Low | Task 21 (memoised); searching description and url: Not in plan |
| V-072 | Low | Task 22 |
| V-073 | Low | Task 22 (P19) |
| V-074 | Low | Task 21 (logs gone, filter); the title+url optimistic match is kept as is |
| V-075 | Low | Task 6; Task 21 |
| V-076 | Low | Task 23 |
| V-077 | Low | Task 21 |
| V-078 | Low | Task 21 |
| V-079 | Low | Task 22 |
| V-080 | Low | Task 33 (`mode` union, route pages); keeping state across tabs: Not in plan |
| V-081 | Low | Task 26 |
| V-082 | Low | Task 13 |
| V-083 | Low | Not in plan |
| V-084 | Low | Task 26 |
| V-085 | Low | Not in plan |
| V-086 | Low | Task 16 |
| V-087 | Low | Tasks 7, 13, 16, 26, 33; formatter and `ThemeContext` move: Not in plan |
| V-088 | Low | Task 14 (headers, P21); Task 2 (`engines`); CSP, hashed cache headers, self-hosted demo favicons: Not in plan |
| V-089 | Low | Task 4 |
| V-090 | Low | Task 11 (P12) |
| V-091 | Low | Task 24 |
| V-092 | Low | Task 24 |
| V-093 | Low | Task 24 (constant, P17); Task 18 (account toast timer) |
| V-094 | Low | Task 9; Tasks 23, 24 |
| V-095 | Low | Task 24 (charts); Task 26 (features section) |
| V-096 | Medium | Task 30 (P4) |
| V-097 | Medium | Task 30 (P5) |
| V-098 | Medium | Gate 0; Task 31 |
| V-099 | Low | Task 9 (sort); Task 24 (analytics skips null dates); Task 32 (DB) |
| V-100 | Low | Task 32 (documented, kept: P6) |
| V-101 | Low | Task 32 |
| V-102 | Medium | Task 21; Task 24; Task 29 if needed |
| V-103 | Low | Task 32 |
| V-104 | Low | Gate B (allow-list); Task 34 (recorded) |

**104/104 V-IDs mapped. 8/8 D-rulings mapped.**

---

## Owner actions and stop-gates

Only the owner does these. The run **stops** at each gate until the owner answers; agents never run SQL, never touch Vercel or the Supabase dashboard, never start a server, never send an email and never push. No secret value is ever written into a file, a commit, a report or the chat.

### Gate S: start of the run (before Task 0's browser baseline)

1. In a terminal: `npm run dev` in `d:\Project\VaultIX`. Leave it running for the whole run.
2. In the Chrome window that the chrome-devtools MCP controls, open `http://localhost:3000/auth` and sign in with Google using a **test account** (not your real vault; localhost talks to the production Supabase project).
3. Tell the orchestrator: "dev server up, signed in as the test account; ui-check may create, edit, archive and delete `[ui-check]` bookmarks in this account." Without that sentence every mutating browser step is skipped and logged.

### Gate 0: rotate the leaked webhook secret into Vault (V-001, V-098, D1, D2). Do this first, today.

Admin deletion fails today anyway (V-006), so rotating now loses nothing: after step 4 the old secret (public in git history) is dead. The live function keeps posting the dead value until Task 31's migration is applied (Gate C).

In Supabase → SQL Editor, run one block at a time:

```sql
-- 1. Vault and helpers present? (names only, never values)
select extname, extversion from pg_extension where extname in ('supabase_vault', 'pg_net', 'pgcrypto');
select name from vault.secrets where name like 'vaultix_%';
```
If `supabase_vault` is missing: Database → Extensions → search "vault" → enable `supabase_vault`, then re-run.

```sql
-- 2. Create the secret from random bytes, so the value never appears in any SQL text or history.
select vault.create_secret(
  encode(extensions.gen_random_bytes(32), 'hex'),
  'vaultix_account_deleted_webhook_secret',
  'Header x-vaultix-webhook-secret for /api/auth/account-deleted'
);
-- 3. The webhook URL (not secret; in Vault so the domain change, D2, needs no code or SQL edit).
select vault.create_secret(
  'https://vaultix-sk.vercel.app/api/auth/account-deleted',
  'vaultix_account_deleted_webhook_url',
  'Account-deleted webhook endpoint'
);
```
If step 1 listed either name already (a re-run), use `select vault.update_secret((select id from vault.secrets where name = '<name>'), <new value expression>);` instead. If `extensions.gen_random_bytes` is not found, use `gen_random_bytes` without the schema.

```sql
-- 4. Show the secret ONCE to copy it into Vercel. Do not paste it anywhere else.
select decrypted_secret from vault.decrypted_secrets where name = 'vaultix_account_deleted_webhook_secret';
```
5. Vercel → project → Settings → Environment Variables → `ACCOUNT_DELETE_WEBHOOK_SECRET` → Edit → paste → save for Production (and Preview if previews are used). Then Deployments → the latest Production deployment → ⋯ → **Redeploy**. Clear the SQL result grid.
6. Check (from your own PowerShell; `curl.exe`, not the `curl` alias): `curl.exe -s -o NUL -w "%{http_code}" -X POST https://vaultix-sk.vercel.app/api/auth/account-deleted -H "x-vaultix-webhook-secret: wrong" -H "Content-Type: application/json" -d "{}"` prints `401`. Optionally repeat with the old value from your local git history: `401` proves it is dead.
7. V-019: Vercel → project → Settings → Domains: is `vault-ix-ten.vercel.app` still listed as this project's domain? Tell the orchestrator yes or no (if no, the old host belongs to someone else; nothing more is sent there after step 5 and Gate C).
8. Optional, your call: rewriting git history to drop the dead value. Not part of this plan.

### Gate A: schema export (before any Wave 4 task; V-039, V-058, V-102)

1. SQL Editor → paste all of `docs/superpowers/audit/schema-export.sql` → Run. It only reads; the body of `notify_vaultix_account_deleted` is excluded by the file itself.
2. Copy the single JSON cell and give it to the orchestrator, who saves it as `docs/superpowers/audit/schema.json` (gitignored).
3. Also run, from `docs/superpowers/audit/GAP-REVIEW.md`, query 4 (triggers on `auth.users`) and query 11 (stuck skip flags), and paste both results.
4. Dashboard only: Project Settings → API → "Max rows" value (V-031). Tell the orchestrator the number.

**The plan branches on the result:**
- If `bookmarks` RLS is off, or any of SELECT, INSERT, UPDATE, DELETE lacks a policy limited to `auth.uid() = user_id` (or `(select auth.uid()) = user_id`), or a permissive policy for one of them is looser: **V-039 and V-102 become Critical**. Task 29 runs at the very next wave boundary, as its own lane, ahead of everything else, and the run stops at Gate C1 for the owner to apply it.
- Otherwise Task 29 is skipped and logged.
- If `storage.objects` has a `media` UPDATE or DELETE policy without an owner check, Task 32 adds owner-scoped policies (V-036); otherwise it adds none.
- If the bucket's `file_size_limit` is below 50 MB, Task 21 uses that value for `MEDIA_MAX_BYTES` (logged).
- Orphan and null counts decide whether Task 30 and Task 32 validate their constraints in the same file (P5).

### Gate B: PKCE redirect allow-list (V-024, V-104), before the branch is deployed

1. Supabase → Authentication → URL Configuration. Confirm the redirect allow-list contains every redirect target listed in Task 15's report. With P1 these are exactly today's four: `https://vaultix-sk.vercel.app/dashboard`, `https://vaultix-sk.vercel.app/auth?profile=1`, `http://localhost:3000/dashboard`, `http://localhost:3000/auth?profile=1`. If Task 15's report names any other URL, add it here **before** merging.
2. After Wave 2, on localhost: sign out from the dashboard, then sign in again with the test account through "Open Your Vault". Tell the orchestrator it worked; the B2 check then confirms a `grant_type=pkce` token request and no `#access_token` in the URL.

### Gate C: apply the migrations, in this order (after Wave 4 is reviewed)

Each file is in `supabase/migrations/`. Paste each file's full text into the SQL Editor, Run, then run its verification query and paste the result to the orchestrator. Never run a file twice by accident; each is idempotent, but read its notices.

| Order | File | When | Verify (read-only, never prints a secret) |
|---|---|---|---|
| C1 | `20261125_01_bookmarks_rls.sql` (only if Task 29 ran) | at once, even mid-run | `select policyname, cmd, qual, with_check from pg_policies where schemaname='public' and tablename='bookmarks' order by cmd;` shows four `(select auth.uid()) = user_id` policies; `select relrowsecurity from pg_class where oid='public.bookmarks'::regclass;` is `true` |
| C2 | `20261125_02_user_foreign_keys.sql` | after Wave 4 review | `select conrelid::regclass, conname, convalidated, pg_get_constraintdef(oid) from pg_constraint where conname in ('bookmarks_user_id_fkey','complaints_user_id_fkey');` shows `ON DELETE CASCADE` for both |
| C3 | `20261125_03_account_deleted_webhook_vault.sql` | after C2 (never before: P3, V-020) and after Gate 0 | `select prosrc like '%vault.decrypted_secrets%' as reads_vault, prosrc like '%vercel.app%' as has_literal_host from pg_proc where proname='notify_vaultix_account_deleted';` returns `true, false`; `select tgname, tgtype & 2 = 2 as is_before from pg_trigger where tgname='vaultix_account_deleted_email_trigger';` returns `true` |
| C4 | `20261125_04_bookmarks_complaints_hardening.sql` | **after the branch is deployed** (its complaints grants refuse the old client's insert) | `select conname, convalidated from pg_constraint where conrelid in ('public.bookmarks'::regclass,'public.complaints'::regclass) order by 1;` and `select indexname from pg_indexes where tablename in ('bookmarks','complaints');` and `select proconfig from pg_proc where proname='update_updated_at';` shows `search_path=""` |
| C5 (optional) | only if Gate A query 11 counted users > 0 | any time | Run `update auth.users set raw_app_meta_data = raw_app_meta_data - 'skip_account_deleted_email_webhook' where raw_app_meta_data ? 'skip_account_deleted_email_webhook';` only for users who are still meant to exist (V-016). Then re-run query 11: `0`. |

### Gate D: `FEEDBACK_TO_EMAIL` (D7), before the branch is deployed

1. Vercel → Settings → Environment Variables → Add `FEEDBACK_TO_EMAIL` = the inbox that should get feedback → Production (and Preview). It takes effect on the next deployment (the merge).
2. For local testing, add the same line to your own `.env.local` (agents never open it) and restart `npm run dev`.

### Gate E: real emails and deletions (after Gate C and the deploy, or on localhost after Gate D)

Agents never send mail or delete accounts. The owner, with throwaway Google accounts:
1. Sign in with a never-used account: one welcome mail arrives. Sign out and in again: no second mail. (An account that already had a welcome before this branch gets none: P22.)
2. Account → Report a Bug / Feedback: submit once: one row in `complaints` (status `pending`, your verified email), one mail at `FEEDBACK_TO_EMAIL`. A double click still yields one row.
3. Account → Danger Zone → type DELETE on a throwaway account that has one bookmark with a file and one feedback row: farewell mail arrives; then `select count(*) from public.bookmarks where user_id='<id>';` and `… from public.complaints …` are `0`, and the file is gone from Storage → `media`.
4. Dashboard → Authentication → Users → delete a second throwaway account (one bookmark with a file): the delete succeeds; `select status_code from net._http_response order by created desc limit 5;` shows `200`; the deletion mail arrives; rows and file are gone.

### Gate F: review and merge

The orchestrator never pushes. The owner reviews `git diff 177433b...HEAD`, pushes `codebase-cleanup`, opens the PR with the text from Task 35 (title `v1.9: …`), and merges after Gates B and D are done. Apply C4 after the deploy.

---

## Not in this plan

Each needs a feature, a new asset, new infrastructure or an owner design ruling (D3):

- **Moving email to Resend** (D8, a later task) and **the domain change** (D2, a later task; Task 34 lists what it must touch).
- **New features of any kind**; a **design refresh**; a **test suite beyond the risky logic** (no component or end-to-end tests).
- **V-012:** a re-encoded hero video and a poster image (new assets).
- **V-013:** rate limiting `account-status` (needs a durable store). **V-017:** a database lock table.
- **V-031:** pagination or infinite scroll (visible loading pattern). The owner's `max-rows` value from Gate A is recorded instead.
- **V-036:** per-user storage paths and signed URLs (changes every `media_url`; existing objects would need moving).
- **V-041:** thumbnails or Storage image transforms (plan feature), and proxying the Google favicon service.
- **V-045:** a mute/unmute button on the landing hero (new UI element).
- **V-046:** removing or replacing the footer's 16 `href="#"` links (content decision).
- **V-048:** resized favicon and robot images (new binary assets).
- **V-050:** smaller blur radii on the landing orbs (look changes).
- **V-064:** re-authentication before account deletion (new step).
- **V-069:** schema redesign (storing paths instead of URLs, a `media_type` column, renames). **V-099:** remapping legacy `category` values and changing the `category` default.
- **V-071:** searching `description` and `url` (changes what search finds).
- **V-074:** replacing the title+url optimistic-row match (kept as it is; logs and filter are fixed).
- **V-080:** keeping search and sort state across dashboard tabs.
- **V-083:** showing scrollbars (hidden on purpose by the current design).
- **V-085:** OG images, robots, sitemap and per-route metadata.
- **V-087:** a formatter (Prettier is a new dependency), a repo-wide semicolon/quote/indent pass, and moving `ThemeContext.tsx` out of `app/`.
- **V-088:** a Content-Security-Policy, content-hashed asset names with long cache headers, and self-hosted demo favicons.
- **Rewriting git history** to remove the dead secret (owner's call, Gate 0 step 8).

---

## How this run behaves

- **A failing test, lint, type or build error, a failed browser step or a review finding goes back to that task's implementer** (same agent, same model). A task that fails twice, or any finding the reviewer marks as design-level, is re-dispatched to `vaultix-implementer` / `opus`, effort `medium`.
- **The run continues wave by wave and stops only at:** the owner stop-gates (S, 0, A before Wave 4, B, C, D, E, F), and **hard safety stops**: any step that would write to production data (SQL, Storage, Auth users) beyond P24's test rows, send a real email, deploy, push, or read or edit `.env.local`. On a hard stop the orchestrator reports and waits.
- **A decision this plan does not settle:** take the safest option (the one that changes least and refuses rather than allows), write it in the [Run log](#run-log) with the reason, and continue. The final report lists every entry.
- **Commit per task**, by the lane, after its own checks pass, on `codebase-cleanup`. Review fixes are new commits (`fix(<scope>): review fixes for task N`). No push, no PR: the owner does Gate F.
- **A file that has changed since this plan was written** (lane checklist step 1 finds a consumed function missing or renamed): stop that lane and report; do not improvise.
- **Concurrency cap (owner, 25 Nov 2026): at most 5 agents run at the same time**, counting builders, reviewers, fixers, the security auditor and `vaultix-ui-check` together. A wave with more than 5 tasks runs as a pool: start 5 lanes; when one finishes, start the next, until the wave is done. Reviews follow the same pool (at most 5 reviewers at once, started as slots free up). The orchestrator runs heavy commands (`npm run build`, the full Vitest run) only when no lane is mid-build, and never more than one at a time. Wave 1 (13 tasks) and Wave 2 (11 tasks) therefore run in pools of 5; file ownership is unchanged, because no two tasks in one wave share a file whatever order they start in.
- **Gotchas:** a mistake that cost time is added to `.claude/GOTCHAS.md` (local, never committed) by the orchestrator, with evidence and a check.

### Model and effort policy (owner's rule)

- **Builders:** `sonnet` effort `high` is the maximum for normal tasks; `sonnet` effort `medium` (or `haiku` effort `medium`) for small or mechanical ones. **`opus` effort `medium` builds only these, each for the reason given:** Task 15 (PKCE: one wrong flag breaks sign-in for every user), Task 19 (account-deletion ordering: irreversible data loss if wrong), Tasks 29, 30, 32 (DB/RLS migrations run by hand on production: idempotency, `NOT VALID` logic, policy semantics), Task 31 (the Vault trigger function: a security-definer trigger on `auth.users` that can block every user delete).
- **Task reviewers:** `sonnet` effort `high` by default (`sonnet` effort `medium` for trivial tasks); **`opus` effort `medium`** for the risky tasks (auth, email, deletion, data writes, migrations), as marked in "Task dispatch".
- **Final whole-branch review:** `code-reviewer` / `opus`, effort `medium`. Fixes by `vaultix-implementer` / `sonnet`, effort `high`. Re-review by `code-reviewer` / `opus`, effort `medium`. **Loop until clean, at most 3 rounds**, then stop and report what is left.
- **No Opus `high`, `xhigh` or `max` anywhere.**
- **Every dispatch names `subagent_type`, `model` and `effort`.** Agents: `vaultix-implementer` (builder), `code-reviewer` (task and final review), `security-auditor` (security pass), `vaultix-ui-check` (browser, always `haiku` effort `medium`), `cleanup-scout` (only if a task needs a fresh read-only scouting step; `sonnet` effort `medium`). This table overrides the model hints in `.claude/commands/run-plan.md`.

---

## Review Focus

The ways this branch could hurt a real user, each pinned to a named test or check in the task that owns the code.

1. **Losing a user's bookmarks or media.** Task 21 `lib/bookmarkMutations.test.ts`: `uploads the new file and updates the row before removing the old file`, `keeps the old file and removes the new one when the row update fails`, `deletes the row before the file and reports a storage failure`, `removes the uploaded file when the insert fails`. Task 19 `app/api/delete-account/route.test.ts`: `leaves bookmarks and media untouched when the auth user delete fails`. Task 9 `lib/mediaStorage.test.ts`: `extracts the object path from a public media URL and returns null for anything else`. Browser B2 edit-replace and delete flows.
2. **One user seeing or changing another's data.** Gate A and Task 29. Task 21 `lib/bookmarkMutations.test.ts`: `scopes update and delete by id and user id and fails on zero affected rows`; `lib/realtimeBookmarks.test.ts`: `ignores inserted and updated rows owned by another user`. Task 18 `app/api/send-email/route.test.ts`: `stores the complaint under the verified user, never a body field`. Task 31 `app/api/auth/account-deleted/route.test.ts`: `refuses media paths that are not plain object names`.
3. **Breaking sign-in or sign-out.** Task 4 `lib/authSession.test.ts`: `signs out with local scope and clears the returning-user flags`, `returns the error when Google sign-in cannot start`, `recognises a deleted account by error code as well as by message`. Task 15 `lib/supabaseClient.test.ts`: `creates the client with the pkce flow`. Gate B step 2 and B2 (PKCE request seen, no `#access_token`; `/auth?error=…` shows the message and does not restart OAuth; a signed-out `/dashboard` never shows the shell).
4. **Breaking account deletion (in-app and admin).** Task 19 tests (above, plus `returns a generic message and clears the skip flag when the auth delete fails`). Task 31 tests (`deletes the listed media and sends the deletion email after a valid secret`) and the C3 verification. Gate E steps 3 and 4.
5. **Emails no longer sending (welcome, feedback, deletion).** Task 5 `lib/email/templates.test.ts`: `renders each email exactly as before for a plain name`, `escapes markup in names, subjects and bodies`. Task 18: `sends to FEEDBACK_TO_EMAIL with the verified email as reply-to`, `still succeeds when the email fails after the complaint is stored`. Task 20 `app/api/auth/welcome/route.test.ts`: `sets the server-side flag before sending and sends once`, `treats the old user_metadata flag as already sent`. Gate E steps 1 to 4.
6. **PDF export or analytics breaking.** Task 24 `lib/analyticsWindow.test.ts` (window, buckets, null dates, totals). B1 after Task 2's upgrades and B2 after Task 24: "Generate Report" downloads a PDF at 1440 px and 390 px, both themes.
7. **Dark/light theme regressions.** Task 11 build check: compiled CSS has no `dark:` utility inside `prefers-color-scheme`. B1 theme matrix (app theme × OS theme) and every B-check in both themes against the Wave 0 screenshots.
8. **Mobile layout regressions.** Every B-check at 390×844 against the Wave 0 screenshots; B3 at 820 px for tablet card actions.

---

## Global Constraints

- **No new features.** Every change traces to a V-ID or a D-ruling in "Decision and finding coverage".
- **No UI or design change except bug fixes (D3).** Every visible change is in the "Visible changes" table with its exact before and after; anything else visible is a review blocker.
- **Preserve all functionality:** every flow in the Wave 0 baseline still passes at the end.
- **Git (CLAUDE.md):** commit on `codebase-cleanup` only; stage by file name; `git commit -m "<message>" -- <paths>`; then `git show --stat HEAD`; never `git add -A`/`.`, `--amend`, `git stash`, `--no-verify`, force-push or push; one line `type(scope): what`, imperative, lowercase after the colon, no full stop; **no `Co-Authored-By`, no AI attribution, no "Generated with"**.
- **Never commit the gitignored rule files** (`CLAUDE.md`, `.claude/`), never force-add them. `docs/superpowers/` is visible to git (not ignored, except `plans/ui-baseline/` and `audit/schema.json`) but **no task commits anything under `docs/superpowers/` until the owner says so** (owner, 25 Nov 2026). Lanes may edit those files (the plan's Run log, the overview) but never stage them.
- **Secrets never in files (D1):** no secret value in code, SQL, tests, fixtures, reports or commit messages; migrations hold no real URL, secret or email; tests use obvious fakes (`test-secret`, `user@example.com`).
- **DB safety:** migrations are new files, additive and idempotent; never drop a table, schema or column; never truncate; never delete rows; never remove a function or trigger without checking what depends on it (a same-transaction replace is allowed and named); never weaken RLS; agents never run SQL (the owner does, Gate C).
- **Packages:** only Task 1 (`vitest`) and Task 2 (D5 upgrades and removals, `npm audit fix` without `--force`) run `npm install`/`uninstall`. `resend` stays (D8). No other dependency.
- **Env vars:** only `FEEDBACK_TO_EMAIL` is new (D7); it goes into `.env.example` with a placeholder. Never read `.env.local`.
- **Code style:** match the file you edit (quotes, semicolons, indent); `@/` imports for `lib/`, `types/`, `components/`; no drive-by reformatting.
- **Types:** no new `any`; no new `as` casts or `!` assertions without a one-line reason in the code.
- **Server-only:** `SUPABASE_SERVICE_ROLE_KEY`, `GMAIL_*`, `ACCOUNT_DELETE_WEBHOOK_SECRET`, `FEEDBACK_TO_EMAIL` are read only under `app/api/**` and `lib/server/**`, `lib/mailer.ts`, `lib/accountEmails.ts`.
- **Every UI change** works at 390 px and in light and dark themes (`.claude/rules/ui-components.md`).
- **Docs** are Task 34's; a task that makes a doc line false names it in its report.

---

## Visible changes (exact before and after)

Everything a user can notice. Anything visible not listed here is a review blocker (D3).

| Task | Where | Before | After |
|---|---|---|---|
| 11 | Auth page, sidebar, analytics, any `dark:` class | Follows the OS theme | Follows the in-app theme |
| 7 | Closing the full-screen media viewer | Disappears at once | Plays its existing exit animation |
| 10 | A toast while a modal is open | Hidden behind the modal | Shown above the modal |
| 6 | Add-bookmark modal | A file or text typed, then closed, is still there (and the stray file is uploaded with the next link-only bookmark) | Closing clears the form and the file |
| 13 | Full-screen loader | Letters pulse once, then rest dim | Letters keep pulsing while loading |
| 13 | Footer link text | `text-white/20` and `/30` (contrast about 1.7:1 and 2.5:1) | `text-white/60` (about 4.5:1 or more); same hover colour |
| 16 | `/auth` after a cancelled or failed Google sign-in | Loader forever, or OAuth restarts at once | Message "Google sign-in didn't complete. Please try again." and the sign-in button; no automatic restart in that tab |
| 16 | Landing "Open Your Vault" / auth button when Google cannot start | Loader forever | Loader closes; message "Couldn't start Google sign-in. Please try again." |
| 16 | Landing CTA while checking a returning user | Button looks dead, extra clicks start more sign-ins | Loader at once; further clicks ignored |
| 16 | First paint of `/auth` (now static, V-047) | Sign-in card | The loader for a moment, then the same card |
| 16 | Display-name field on the profile step | No limit; Enter does nothing | Max 80 characters; Enter submits |
| 16 | After finishing the profile step, browser Back | Returns to `/auth?profile=1` | Leaves the app's sign-in step (uses `replace`) |
| 4, 17 | Sign out | Signs out every device; next "Open Your Vault" jumps straight to Google | Signs out this device only; next "Open Your Vault" goes to `/auth` |
| 17 | Signed-out visit to `/dashboard` | Dashboard shell flashes, then `/` | Loader, then `/` |
| 17 | Signed out in another tab | This tab stays on the dashboard | This tab goes to `/` |
| 18 | Feedback form | No limits; double click sends twice; "Report submitted" even if nothing was sent | Subject max 200, message max 5000 characters; button disabled while sending; error toast on failure; more than 5 reports in an hour gets "Too many reports in the last hour. Please try again later." |
| 18 | Profile save fails | "Profile updated successfully" | "Update failed" and the fields return to the saved values |
| 19 | Account deletion fails at the auth step | "Auth deletion failed: <raw Supabase text>" | "Account deletion failed. Please try again." |
| 21 | Bookmarks fail to load | Loader forever | "Couldn't load your bookmarks." and a **Try again** button |
| 21 | Archive, unarchive or delete fails | Whole list replaced by the loader, then reloaded | Only that card returns to its previous state; error toast |
| 21 | Save a bookmark with a blank title, a non-http link (`javascript:…`, `ftp:…`), an unsupported file or one over 50 MB | Saved (or upload fails with a generic toast) | Refused with the matching message from "User-facing copy"; the form stays open |
| 21 | Link typed without a scheme (`github.com/x`) | Stored as typed | Stored as `https://github.com/x` (the card already opened that address) |
| 21 | After replacing a bookmark's file | Old thumbnail until reload | New thumbnail at once |
| 22 | Categories page | Two buttons (URL, Media); no way back; `Media+URL` rows never shown | Three buttons (All, URL, Media); `Media+URL` rows show under both (P11) |
| 22 | Sort and View menus | Both can be open | Opening one closes the other |
| 22 | Edit modal heading | "New Bookmark" | "Edit Bookmark" |
| 22 | Modals | Esc does nothing; Enter does nothing | Esc closes; Enter submits the form |
| 22 | Greeting for a user with no name | The owner's name | Email local part, else "there" (P19) |
| 23 | Uploaded PDF or video whose title has no "pdf"/"video"/"book" | Broken image, then placeholder | Real PDF or video preview; the theatre opens the uploaded file |
| 23 | Bookmark with both a link and a file: "View Media" | Opens the link | Opens the uploaded file; the card link still opens the URL |
| 23 | Plain YouTube or Vimeo link | Favicon only | Video thumbnail (P18); click still opens the link |
| 23 | Moodboard card on hover | Two sets of action buttons | One set |
| 23 | Card actions right after creating a bookmark | Clickable (and fail) | Disabled until the save finishes (wired in Task 28) |
| 24 | Analytics first bar and "Growth" | Slightly low | Counts the whole first day |
| 24 | Analytics with a bookmark that has no date | Window jumps to "Last 12 months" | That row is ignored for the window |
| 24 | "Generate Report" | One page, clipped on phones, includes the button, fails silently | Multiple pages when needed, no button in the image, error toast on failure |
| 24 | Analytics charts | Render with the page | A short placeholder until the chart code loads |
| 26 | Landing hero | Both hidden and visible videos download; tap unmutes both (echo) | One video downloads; tap unmutes only the visible one |
| 26 | Feature sections below the hero | Load with the page | May appear a moment after the hero (separate code chunk), in the same reserved space |
| 26 | Landing with OS "reduce motion" on | All loops and autoplay run | Framer loops are reduced (video keeps its current behaviour) |
| 27 | Card actions on tablets (768-1024 px touch) and keyboard focus | Invisible until hover | Visible on focus and on devices without hover |

---

## How tests run

- **Unit tests (Vitest, from Task 1):** per lane, only its own files: `npx vitest run <file> [<file> …]`. The whole suite (`npm test`, which is `vitest run`) runs in each wave check and in Task 35. TDD: write the failing test, run it and **see it fail for the stated reason**, implement, see it pass.
- **Lint and types per lane:** `npx eslint <your files>` must print nothing new for your files; `npx tsc --noEmit` is whole-project, so an error in a file another lane owns this wave is reported, not fixed.
- **Wave check (orchestrator, after every lane in the wave reports):** `npm run lint`, `npx tsc --noEmit`, `npm test`, `npm run build` (one at a time; build only here, never in a lane, because lanes share `.next`). Record each result line in the Run log.
- **Browser checks:** see [Browser checks](#browser-checks); only `vaultix-ui-check` / `haiku`, one at a time, after the wave check passes.
- **Not checkable by agents:** real email, Google sign-in itself, the webhook end to end, any SQL. Those are Gates B, C, E; reports say so plainly.

---

## Task dispatch

`impl` = `vaultix-implementer`; `rev` = `code-reviewer`. Every cell is `subagent_type` / `model` / `effort`.

| Task | Wave | Implementer | Reviewer | Reviewer looks hardest at |
|---|---|---|---|---|
| 0 Baseline (orchestrator) | 0 | orchestrator; browser `vaultix-ui-check` / `haiku` / `medium` | n/a | n/a |
| 1 Vitest setup | 0 | impl / `sonnet` / `medium` | rev / `sonnet` / `medium` | only `vitest` added; alias works; scripts |
| 2 Dependencies | 1 | impl / `sonnet` / `medium` | rev / `sonnet` / `high` | exact versions; `resend` kept; lockfile only from npm; audit counts |
| 3 Secret out of the committed migration | 1 | impl / `sonnet` / `medium` | rev / `sonnet` / `high` | no secret or host left in the file; nothing printed in the report |
| 4 Auth helpers | 1 | impl / `sonnet` / `high` | rev / `opus` / `medium` | local sign-out clears flags; `resolveValidatedSession` keeps every old recovery path; error returned, never thrown away |
| 5 Server modules and escaped emails | 1 | impl / `sonnet` / `high` | rev / `opus` / `medium` | byte-identical HTML for plain names; every dynamic value escaped; no service key outside server files; route behaviour unchanged |
| 6 Container split | 1 | impl / `sonnet` / `high` | rev / `sonnet` / `high` | behaviour preserved but V-008; every prop wired; nothing dropped from JSX |
| 7 Card hoist | 1 | impl / `sonnet` / `high` | rev / `sonnet` / `high` | 0 `static-components` errors; identical markup; overlay exit works |
| 8 URL, ix engine, media type helpers | 1 | impl / `sonnet` / `medium` | rev / `sonnet` / `high` | test values; `runIX` shape still fits the container |
| 9 Media, input, filter, preference, date helpers | 1 | impl / `sonnet` / `medium` | rev / `sonnet` / `high` | filter semantics equal today's except P11; P8 limits |
| 10 Toast and media-query hooks | 1 | impl / `sonnet` / `medium` | rev / `sonnet` / `medium` | one timer; cleared on unmount; SSR-safe hook |
| 11 Theme wiring | 1 | impl / `sonnet` / `high` | rev / `sonnet` / `high` | Review Focus 7; inline script still runs before paint; no hydration warning |
| 12 Dead code | 1 | impl / `sonnet` / `medium` | rev / `sonnet` / `medium` | grep evidence for every deletion |
| 13 Loader and footer | 1 | impl / `sonnet` / `medium` | rev / `sonnet` / `medium` | pulse loops; roles; contrast values |
| 14 Security headers | 1 | impl / `sonnet` / `medium` | rev / `sonnet` / `medium` | headers do not block the video, iframes or Supabase |
| 15 PKCE | 2 | impl / `opus` / `medium` | rev / `opus` / `medium` | Review Focus 3; code exchange on both redirect targets; no new redirect URL |
| 16 Auth pages | 2 | impl / `sonnet` / `high` | rev / `opus` / `medium` | loop guard; error states; deleted-account toast kept; Suspense for `useSearchParams` |
| 17 Dashboard guard and nav | 2 | impl / `sonnet` / `high` | rev / `opus` / `medium` | no children before a verified user; `SIGNED_OUT`; no awaited Supabase call inside the callback; welcome still sent |
| 18 Account page and feedback route | 2 | impl / `sonnet` / `high` | rev / `opus` / `medium` | Review Focus 2, 5; 401/400/429 paths; verified email only |
| 19 Delete-account route | 2 | impl / `opus` / `medium` | rev / `opus` / `medium` | Review Focus 1, 4; P2 order; generic errors; paging |
| 20 Account-status and welcome routes | 2 | impl / `sonnet` / `high` | rev / `opus` / `medium` | not-found vs other errors; flag before send; no second mail for old users |
| 21 Bookmark data layer | 2 | impl / `sonnet` / `high` | rev / `opus` / `medium` | Review Focus 1, 2; every Supabase `error` read; rollback from a saved copy |
| 22 Modals and toolbar | 2 | impl / `sonnet` / `high` | rev / `sonnet` / `high` | focus return; Esc; labels; props unchanged |
| 23 Card media resolution | 2 | impl / `sonnet` / `high` | rev / `sonnet` / `high` | media from `media_url`; safe URLs only in `src`/`href`; one thumbnail component |
| 24 Analytics | 2 | impl / `sonnet` / `high` | rev / `sonnet` / `high` | Review Focus 6; one request; debounce; channel filter |
| 25 LandingFeatures purity | 2 | impl / `sonnet` / `medium` | rev / `sonnet` / `medium` | random values stable; 0 purity errors |
| 26 Landing hero | 3 | impl / `sonnet` / `high` | rev / `sonnet` / `high` | one `<video>` source; cleanup of every listener, timer, context |
| 27 Card a11y and perf | 3 | impl / `sonnet` / `high` | rev / `sonnet` / `high` | Review Focus 8; no per-card listener; focus visible |
| 28 Context consumers and pending cards | 3 | impl / `sonnet` / `high` | rev / `sonnet` / `high` | one `getUser` per load; pending wiring |
| 29 Bookmarks RLS (conditional) | 4 | impl / `opus` / `medium` | rev / `opus` / `medium` | four scoped policies; only loose policies Gate A named are replaced |
| 30 Foreign keys | 4 | impl / `opus` / `medium` | rev / `opus` / `medium` | P4, P5; no row deleted; idempotent |
| 31 Vault trigger and webhook route | 4 | impl / `opus` / `medium` | rev / `opus` / `medium` | D1, D2, P3; exception handler; no literal; path validation |
| 32 Constraints, indexes, hardening | 4 | impl / `opus` / `medium` | rev / `opus` / `medium` | P5, P6; grants tighten only; conditional storage policies |
| 33 Types and lint to zero | 5 | impl / `sonnet` / `high` | rev / `sonnet` / `high` | types match the post-migration schema; no behaviour change |
| 34 Docs | 5 | impl / `sonnet` / `medium` | rev / `sonnet` / `high` | claims match the code; no secret, no personal email |
| 35 Final (orchestrator) | 6 | orchestrator; security `security-auditor` / `opus` / `medium`; final review rev / `opus` / `medium`; fixer impl / `sonnet` / `high`; re-review rev / `opus` / `medium` | n/a | Review Focus, whole branch |

**Reviews run in parallel:** when every lane of a wave has reported, the orchestrator runs the wave check, then dispatches the tasks' reviewers **in batches of at most 5** (concurrency cap; the next reviewer starts when a slot frees) (each gets the task text, `git show <commit>` for that task, and its "looks hardest at"). Findings go back to the task's implementer; each fix round ends with a scoped re-review (a copy- or type-only fix may skip it: the orchestrator reads the diff and re-runs the checks). A wave closes when every task is approved and its browser check has passed or been logged as skipped.

---

## Waves and file ownership

Every lane shares one checkout: **no two tasks in one wave touch the same file, source or test.** `package.json` and `package-lock.json` belong to one task per wave (Task 1 in Wave 0, Task 2 in Wave 1, nobody later).

| Wave | Tasks | Depends on | Why this order |
|---|---|---|---|
| **0** | 0 (orchestrator), 1 | Gate S | Baseline before any change; Vitest before any TDD task |
| **1** | 2-14 | 0, 1 | Shared helpers, server modules and the two file splits come first; V-007 lands before other visual work; every lane owns separate files |
| **2** | 15-25 | 1 | Callers move onto Wave 1's helpers; hot files get their behaviour fixes one lane each |
| **3** | 26-28 | 2 | Second pass on `app/page.tsx`, the card and the container, after Wave 2's owners |
| **4** | 29-32 | **Gate A** | Migrations need the live facts; Task 29 jumps to the first wave boundary after Gate A if RLS is loose |
| **5** | 33, 34 | 4 | Types follow the schema the migrations produce; docs commit last |
| **6** | 35 | all | Verify, browser, security, simplify, final review |

**File-ownership matrix** (a file not listed is edited by nobody; tests sit beside their source, `*.test.ts`):

| File | W0 | W1 | W2 | W3 | W4 | W5 |
|---|---|---|---|---|---|---|
| `.gitignore` | 0 | | | | | |
| `package.json`, `package-lock.json`, `vitest.config.mts` (new), `lib/requestLocks.test.ts` (new) | 1 | 2 (not the config or test) | | | | |
| `README.md` | | 2 (line 33 only) | | | | 34 |
| `supabase/migrations/20260401_send_deleted_account_email.sql` | | 3 | | | | |
| `lib/authSession.ts` (+ test) | | 4 | | | | |
| `lib/env.ts`, `lib/server/supabaseAdmin.ts`, `lib/server/auth.ts`, `lib/server/http.ts`, `lib/email/escapeHtml.ts`, `lib/email/templates.ts`, `lib/email/__fixtures__/*` (all new, + tests), `lib/accountEmails.ts`, `lib/mailer.ts`, `lib/requestLocks.ts` | | 5 | | | | |
| `app/api/send-email/route.ts` (+ test) | | 5 | 18 | | | |
| `app/api/delete-account/route.ts` (+ test) | | 5 | 19 | | | |
| `app/api/auth/account-status/route.ts`, `app/api/auth/welcome/route.ts` (+ tests) | | 5 | 20 | | | |
| `app/api/auth/account-deleted/route.ts` (+ test) | | 5 | | | 31 | |
| `components/BookmarkContainer.tsx` | | 6 | 21 | 28 | | 33 (lint only, if needed) |
| `components/bookmarks/BookmarkToolbar.tsx`, `BookmarkSubFilters.tsx`, `BookmarkFormModal.tsx`, `DeleteConfirmModal.tsx` (new) | | 6 | 22 | | | |
| `components/BookmarkCard.tsx`, `components/bookmark-card/*` (new) | | 7 | 23 | 27 | | |
| `lib/url.ts`, `lib/ixEngine.ts`, `lib/mediaType.ts` (+ tests) | | 8 | | | | |
| `lib/mediaStorage.ts`, `lib/bookmarkInput.ts`, `lib/filterBookmarks.ts`, `lib/viewPreferences.ts`, `lib/formatDate.ts` (new, + tests) | | 9 | | | | |
| `lib/useToast.ts`, `lib/useDialog.ts`, `lib/useMediaQuery.ts` (new), `components/Toast.tsx` | | 10 | | | | |
| `app/globals.css`, `tailwind.config.ts` (delete), `app/ThemeContext.tsx`, `lib/themePreferences.ts`, `app/icon.png` (delete) | | 11 | | | | |
| `app/layout.tsx` | | 11 | 16 | | | |
| `components/CategoryFilter.tsx`, `SearchBar.tsx`, `ChromaKeyVideo.tsx`, `ImportanceBadge.tsx` (all deleted) | | 12 | | | | |
| `components/LandingFeatures.tsx` | | 12 | 25 | | | |
| `components/LoadingLogo.tsx`, `components/Footer.tsx` | | 13 | | | | |
| `next.config.ts` | | 14 | | | | |
| `lib/supabaseClient.ts` (+ test) | | | 15 | | | |
| `app/auth/page.tsx` | | | 16 | | | |
| `app/page.tsx` | | | 16 | 26 | | |
| `app/dashboard/layout.tsx`, `components/DashboardUserContext.tsx` (new), `components/Sidebar.tsx`, `components/MobileSidebar.tsx`, `components/MobileHeader.tsx`, `lib/navItems.ts` (new), `lib/useLogout.ts` (new) | | | 17 | | | |
| `app/dashboard/account/page.tsx` | | | 18 | 28 | | |
| `.env.example` | | | 18 | | | |
| `lib/useBookmarks.ts`, `lib/bookmarkMutations.ts`, `lib/realtimeBookmarks.ts` (new, + tests) | | | 21 | 28 (`useBookmarks.ts` only) | | |
| `app/dashboard/analytics/page.tsx` | | | 24 | 28 | | |
| `components/AnalyticsChart.tsx`, `lib/analyticsWindow.ts` (new, + test) | | | 24 | | | |
| `supabase/migrations/20261125_01_bookmarks_rls.sql` (new) | | | | | 29 | |
| `supabase/migrations/20261125_02_user_foreign_keys.sql` (new) | | | | | 30 | |
| `supabase/migrations/20261125_03_account_deleted_webhook_vault.sql` (new) | | | | | 31 | |
| `supabase/migrations/20261125_04_bookmarks_complaints_hardening.sql` (new) | | | | | 32 | |
| `types/bookmark.ts`, `app/dashboard/page.tsx`, `archived/page.tsx`, `categories/page.tsx`, `priority/page.tsx`, `tsconfig.json`, any file still failing lint | | | | | | 33 |
| `supabase/README.md`, `supabase/migrations/20260101_baseline_live_schema.sql` (new); `docs/superpowers/PROJECT_OVERVIEW.md`, `docs/superpowers/audit/*.md` (status lines); local only, never committed: `CLAUDE.md`, `.claude/GOTCHAS.md` | | | | | | 34 |

**Lane checklist** (every implementer, before and after the first edit):
1. `git log --oneline 177433b..HEAD -- <your files>` and re-read each file you own; if a function your task consumes is missing or has another signature, stop and report.
2. Edit **only your own files** (the matrix row for your task). A needed change elsewhere goes in your report.
3. Read `CLAUDE.md`, `.claude/GOTCHAS.md` and the `.claude/rules/*.md` that match your files.
4. Never `npm install`/`uninstall` unless your task says so (Tasks 1, 2); never `npm run build` or `npm run dev`; never read `.env.local`; never run SQL; never print a secret.
5. Never `git stash`, `git add -A`/`git add .`, `--amend`, `--no-verify`, push, or a worktree.
6. Run your task's command(s) and `npx eslint <your files>` and `npx tsc --noEmit`.
7. Commit: `git add <new or deleted files by name>` (use `git rm` for deletions), then `git commit -m "<message from Commits>" -- <every path you changed>`, then `git show --stat HEAD` and confirm only your paths are listed. If git reports `index.lock`, retry once; if it fails again, report it and stop (never delete the lock).
8. Report: files changed; **every command you ran with its result line**; each test you saw fail first and why; every grep before a deletion; what you could not check; any doc line your change made false.

---

## Browser checks

`vaultix-ui-check` / `haiku` / `medium`, one at a time, after the wave check. App at `http://localhost:3000` (Gate S). Widths: 1440×900 and 390×844 via `emulate` (confirm `innerWidth`). Themes: app light and dark (toggle), and for B1 also OS light and dark (`emulate` color scheme). Screenshots go to `docs/superpowers/plans/ui-baseline/<check>/<page>-<width>-<theme>.png` (gitignored). Every check also reports console errors and 4xx/5xx requests, and compares against B0. Mutations only per P24. A step the data cannot support is logged as skipped. Test files: `public/robot-user.png` (image), `public/ex2.mp4` (video), and a one-page PDF the orchestrator writes to the scratchpad with a short Node script before B0.

- **B0 (Task 0, baseline):** every page (`/`, `/auth`, `/dashboard`, `/dashboard/archived`, `/dashboard/categories`, `/dashboard/priority`, `/dashboard/analytics`, `/dashboard/account`) at both widths in both app themes; flows: four view types, Sort and View menus, search, create `[ui-check] link` (URL only), create `[ui-check] pdf`, `[ui-check] image`, `[ui-check] video` (file only), edit one (title), replace one file, archive and unarchive, delete each `[ui-check]` row, Categories URL and Media buttons, Priority stars, analytics "Generate Report" (file downloads), theme toggle then reload, account page shown (no save, no feedback submit, no deletion).
- **B1 (after Wave 1):** B0 again, plus the theme matrix on `/auth`, sidebar and analytics (app dark/light × OS dark/light) (Task 11); the modals and toolbar after the split (Task 6) including "pick a file, close, add link-only: no media" (V-008); cards in all four views (Task 7); loader pulse on a slow load (Task 13); footer at both widths (Task 13); landing screenshots unchanged after Task 12; "Generate Report" after Task 2; response headers on `/` (Task 14).
- **B2 (after Wave 2):** Gate B step 2 first (owner re-signs in); then: network shows a `grant_type=pkce` token request and `location.hash` is empty (Task 15); `/auth?error=access_denied&error_description=test` shows the message and does not leave the page (Task 16); sign out → `/`, then "Open Your Vault" goes to `/auth` (Tasks 4, 17); open `/dashboard` in a second tab, sign out there, first tab moves to `/` (Task 17); account page: profile save with the network offline shows "Update failed" (Task 18), feedback fields enforce 200/5000 (no submit); bookmark flows of B0 plus: edit-replace a file (new thumbnail at once), delete with a file, a `Media+URL` row under All/URL/Media, Esc and Enter in modals, Sort then View, `javascript:alert(1)` refused, an unsupported file refused (Tasks 21-23); uploaded PDF titled "Q3 Report" shows a PDF preview (Task 23); a YouTube link shows a thumbnail (Task 23); analytics: one bookmarks request on open, report at both widths (Task 24); landing scroll at both widths (Task 25).
- **B3 (after Wave 3):** landing: one request for `/ex2.mp4` at 1440 and at 390; after a click only the visible `<video>` has `muted === false` (`evaluate_script`); CTA appears (Task 26); keyboard Tab through cards shows actions; at 820×1180 card actions visible (Task 27); create then archive at once: archive is disabled until saved; one `auth/v1/user` request per dashboard load (Task 28).
- **Final (Task 35):** B0 in full, compared screen by screen with the Wave 0 screenshots; every difference must be in "Visible changes".

---

## API responses, user-facing copy and migrations

**API routes** (all `POST`, `export const runtime = "nodejs"`, errors as `{ "error": "<message>" }` via `jsonError`; raw Supabase errors are logged, never returned):

| Route | Auth | Success | Errors (status: message) |
|---|---|---|---|
| `/api/send-email` | Bearer | 200 `{ "success": true }` (also when only the email failed) | 401 `Unauthorized`; 400 `Invalid request body.`, `Subject must be 1 to 200 characters.`, `Message must be 1 to 5000 characters.`; 429 `Too many reports in the last hour. Please try again later.`; 500 `Internal server error` |
| `/api/delete-account` | Bearer | 200 `{ "success": true }` | 401 `Unauthorized`; 409 `Account deletion already in progress`; 500 `Failed to prepare account deletion`, `Account deletion failed. Please try again.`, `Internal server error` |
| `/api/auth/welcome` | Bearer | 200 `{ "success": true, "message": "Welcome email sent" \| "Welcome email already sent" \| "Welcome email already in progress" \| "Welcome email skipped" }` (skipped = account has no email) | 401 `Unauthorized`; 500 `Internal server error` |
| `/api/auth/account-status` | none (by design: signed-out flow) | 200 `{ "exists": boolean }` | always 200 |
| `/api/auth/account-deleted` | header secret, constant-time | 200 `{ "success": true }` | 401 `Unauthorized`; 400 `Invalid request body.`; 500 `Account delete webhook is not configured`, `Failed to send deletion email` |

**User-facing copy (exact):**
- OAuth start failure (landing, `/auth`): `Couldn't start Google sign-in. Please try again.`
- OAuth error return on `/auth`: `Google sign-in didn't complete. Please try again.`
- Bookmark validation: `Add a title.` · `Add a link or upload a file.` · `Enter a web address that starts with http:// or https://.` · `Only images, videos and PDFs can be uploaded.` · `Files must be 50 MB or smaller.` · `This file is empty.`
- Load failure: `Couldn't load your bookmarks.` with a button `Try again`.
- Zero rows changed: `That bookmark could not be changed. Refresh and try again.`
- PDF export failure: `Couldn't create the report. Please try again.`
- Edit modal heading `Edit Bookmark` (add stays `New Bookmark`); the edit-mode line under it: `Update the details of this bookmark.`
- Existing copy everywhere else is unchanged.

**Migrations** (written by Wave 4 and Task 34; applied only by the owner at Gate C; header comment in each: purpose, V-IDs, "apply by hand in the SQL editor; idempotent; never destructive"):

| File | Task | What |
|---|---|---|
| `20261125_01_bookmarks_rls.sql` | 29 (conditional) | Enable RLS; four policies `(select auth.uid()) = user_id`; replace only the loose policies Gate A named |
| `20261125_02_user_foreign_keys.sql` | 30 | `complaints.user_id` FK → `ON DELETE CASCADE`; `bookmarks.user_id` FK `ON DELETE CASCADE` (`NOT VALID`, validated if no orphans), `default auth.uid()`, `NOT NULL` if no nulls |
| `20261125_03_account_deleted_webhook_vault.sql` | 31 | `notify_vaultix_account_deleted()` reads URL and secret from Vault, `net.http_post`, exception handler, media paths; trigger `BEFORE DELETE` |
| `20261125_04_bookmarks_complaints_hardening.sql` | 32 | `created_at` default and backfill; CHECKs on `priority`, `title`, complaint lengths; complaints column grants; `created_at default now()` on complaints; `update_updated_at` `search_path`; two indexes; policy `(select auth.uid())` form; `visit_count` comment; owner-scoped Storage policies only if Gate A requires |
| `20260101_baseline_live_schema.sql` | 34 | Documentation of the live schema from `schema.json`: `create … if not exists` only, a no-op on the live project; no secret |

---

## Commits

One line each, no body, no attribution. In wave order; Task 34 (docs) is **last**. Commit messages use the scopes from CLAUDE.md.

0. `chore(deps): ignore local claude rule files`
1. `test(deps): add vitest with test and typecheck scripts`
2. `security(deps): upgrade next, jspdf and nodemailer and remove unused packages`
3. `security(supabase): remove the webhook secret and host from the committed migration`
4. `fix(auth): sign out this device only and return sign-in errors to callers`
5. `security(email): escape user text in emails through shared server modules`
6. `refactor(bookmarks): split the container into toolbar, filters and modals`
7. `refactor(bookmarks): hoist card sub-components out of the render`
8. `fix(bookmarks): parse hosts and links safely in the ix engine`
9. `refactor(media): shared media, input, filter, preference and date helpers`
10. `refactor(dashboard): one toast timer and a shared media-query hook`
11. `fix(theme): make dark utilities follow the app theme`
12. `refactor(landing): delete unused components and dead visualizers`
13. `fix(landing): keep the loader pulsing and label the footer links`
14. `security(api): send baseline security headers`
15. `security(auth): switch google sign-in to pkce`
16. `fix(auth): stop the sign-in loop and stuck loaders on landing and auth`
17. `fix(dashboard): render only after a verified session and share nav and logout`
18. `security(account): authenticate and validate feedback and check profile update errors`
19. `fix(account): delete the auth user before bookmarks and media`
20. `security(api): validate account status and keep the welcome flag server-side`
21. `fix(bookmarks): order and verify storage and row writes and scope realtime to the user`
22. `fix(bookmarks): accessible modals, menus that close each other and an all category`
23. `fix(media): detect media from the stored file and allow only web links`
24. `fix(analytics): one fetch, midnight window, paged pdf and lazy charts`
25. `perf(landing): compute random motion values once and memoise the features section`
26. `perf(landing): one hero video, cleaned-up effects and a lazy features section`
27. `fix(bookmarks): card actions reachable by keyboard and touch with one resize listener`
28. `refactor(dashboard): read the verified user from the layout and lock pending cards`
29. `security(supabase): scope bookmarks rls to the owner`
30. `fix(supabase): cascade user deletes to bookmarks and complaints`
31. `security(supabase): read the webhook secret and url from vault and fix admin deletion`
32. `fix(supabase): constraints, indexes and search path for bookmarks and complaints`
33. `refactor(types): align bookmark types with the schema and clear lint`
34. `docs(supabase): setup steps, auth urls and a baseline schema` (**last**)

Only if needed: `fix(<scope>): review fixes for task N`; Task 35's `refactor(<scope>): simplify <what>`.

---

# Wave 0

## Task 0: Baseline (orchestrator)

**Dispatch:** orchestrator; browser `vaultix-ui-check` / `haiku` / `medium`.
**Carries:** the before/after comparison the owner asked for; the pending `.gitignore` change.
**Files:** `.gitignore` (commit only; the owner already edited it), and the audit and plan docs under `docs/superpowers/` (tracked by the owner's decision, 25 Nov 2026).

- [ ] **Step 1:** Confirm Gate S. `git status --short` shows only ` M .gitignore` and `?? docs/`; `git branch --show-current` is `codebase-cleanup`; `git log --oneline -1` is `177433b`. Before staging, `grep -rlE "webhook_secret_[A-Za-z0-9]{4,}|[A-Za-z0-9._-]+@gmail\.com" docs/superpowers --exclude=2026-11-25-codebase-cleanup.md` must print nothing: no secret value and no personal email may be committed. The audit reports were redacted on 25 Nov 2026 and use `<REDACTED-SECRET>` / `<owner-email>`.
- [ ] **Step 2:** `git commit -m "chore(deps): ignore local claude rule files" -- .gitignore`, then `git show --stat HEAD` (one file). `git ls-files CLAUDE.md .claude` prints nothing.
- [ ] **Step 2b:** **Do not commit `docs/superpowers/`.** The owner decides when (25 Nov 2026). Leave it untracked; confirm `git show --stat HEAD` lists only `.gitignore`. The secret/email scan in Step 1 still runs, so the docs are safe whenever the owner commits them.
- [ ] **Step 3:** Record in the Run log, with result lines: `npm run lint` (expect exit 1, 111 problems: 58 errors, 53 warnings), `npx tsc --noEmit` (exit 0), `npm run build` (exit 0; copy the route table: every page dynamic, only `/icon.png` static), `npm audit --omit=dev` (expect 14: 2 critical, 6 high, 6 moderate), `npm audit` (all), `npm outdated`.
- [ ] **Step 4:** Write a one-page test PDF to the scratchpad with a short Node script; note its absolute path for the browser checks.
- [ ] **Step 5:** Browser check **B0**. Screenshots under `docs/superpowers/plans/ui-baseline/B0/`. Every console error and failed request is recorded as baseline, not regression.

## Task 1: Vitest setup

**Dispatch:** builder `vaultix-implementer` / `sonnet` / `medium`; reviewer `code-reviewer` / `sonnet` / `medium`.
**Carries:** D6, V-059, P15.
**Files:** Modify `package.json`, `package-lock.json`. Create `vitest.config.mts`, `lib/requestLocks.test.ts`.

**Interfaces:** produces `npm test` (= `vitest run`) and `npm run typecheck` (= `tsc --noEmit`). Test files are `**/*.test.ts` beside their source, import `describe`, `it`, `expect`, `vi` from `"vitest"` explicitly (no globals), and may import with `@/…`.

- [ ] **Step 1:** `npm install --save-dev vitest` (the only package). Add scripts `"test": "vitest run"` and `"typecheck": "tsc --noEmit"`; leave the others.
- [ ] **Step 2:** `vitest.config.mts`: `defineConfig` from `vitest/config`; `resolve.alias` maps `@/` to the repo root (`fileURLToPath(new URL("./", import.meta.url))`); `test.environment: "node"`, `test.include: ["**/*.test.ts"]`, `test.exclude: ["node_modules/**", ".next/**"]`.
- [ ] **Step 3: First test, pinning today's behaviour** (`lib/requestLocks.test.ts`, imports `@/lib/requestLocks`): `it("refuses a second lock on the same key until it is released")` (acquire `"k"` 1000 ms → true, again → false, after `releaseRequestLock("k")` → true); `it("allows the key again once the time limit has passed")` (`vi.useFakeTimers()`, acquire 1000 ms, advance 1001 ms, acquire → true).
- [ ] **Step 4:** `npx vitest run lib/requestLocks.test.ts` → 2 passed; `npx tsc --noEmit` → exit 0; `npx eslint vitest.config.mts lib/requestLocks.test.ts` → no output.
- [ ] **Step 5:** Commit 1. The orchestrator then updates `.claude/GOTCHAS.md` (local) where it says there is no test or typecheck script.

**Wave 0 check:** `npm test` (2 passed), `npm run lint` (count unchanged), `npx tsc --noEmit`.

---

# Wave 1

## Task 2: Dependencies

**Dispatch:** builder `vaultix-implementer` / `sonnet` / `medium`; reviewer `code-reviewer` / `sonnet` / `high`.
**Carries:** D5, D8, V-003, V-053, V-088 (`engines`).
**Files:** Modify `package.json`, `package-lock.json`, `README.md` (line 33 only). Local, never committed: the `CLAUDE.md` "Stack" line (drop `html2canvas`).

- [ ] **Step 1:** `npm view next@16 version`; take the newest 16.x; `npm install --save-exact next@<that> eslint-config-next@<same>` (they move together; never 17).
- [ ] **Step 2:** `npm install jspdf@^4.2.1`. Nodemailer: `npm install nodemailer@^8.0.11`, then `npm audit --omit=dev`; if a nodemailer advisory remains, `npm install nodemailer@^10`. Align `@types/nodemailer` to the installed major if that release exists (`npm view @types/nodemailer versions`), otherwise keep it and say so.
- [ ] **Step 3:** `npm uninstall @supabase/auth-helpers-nextjs html2canvas`. **Do not remove `resend`** (D8).
- [ ] **Step 4:** `npm audit fix` (never `--force`). Add `"engines": { "node": ">=20.9.0" }`.
- [ ] **Step 5:** `README.md:33`: name `html-to-image` instead of `html2canvas`.
- [ ] **Step 6:** Result lines in the report: `git grep -n "auth-helpers-nextjs\|html2canvas" -- app components lib` (nothing); `npm ls html2canvas` (only under `jspdf`, optional); `npm audit --omit=dev` (counts; `resend`'s `svix`/`uuid` moderates may remain, D8); `npx tsc --noEmit`; `npm run lint` (new rules from the upgrade are listed, not fixed). Commit 2.

## Task 3: Remove the secret and host from the committed migration

**Dispatch:** builder `vaultix-implementer` / `sonnet` / `medium`; reviewer `code-reviewer` / `sonnet` / `high`.
**Carries:** V-001 (repo copy), D1. Rotation is Gate 0; the live function is Task 31.
**Files:** Modify `supabase/migrations/20260401_send_deleted_account_email.sql`.

- [ ] **Step 1:** Replace the content with: a header comment (what the file did on 1 Apr 2026; its function body held a secret and a hard-coded host and was removed on purpose; `20261125_03_account_deleted_webhook_vault.sql` replaces the function and trigger; "never paste a secret into any SQL file"), then only `create extension if not exists pg_net with schema extensions;`. No function, no trigger, no URL, no header value, no placeholder.
- [ ] **Step 2:** Never print the old content (no `cat` of the old file, no `git diff` hunks in the report). `git grep -n "vercel.app" -- supabase` (nothing); `git grep -c "http_post" -- supabase/migrations/20260401_send_deleted_account_email.sql` (0). Commit 3.
- **Reviewer:** read the new file with Read and `git show --stat HEAD`; never print the removed lines.

## Task 4: Auth helpers

**Dispatch:** builder `vaultix-implementer` / `sonnet` / `high`; reviewer `code-reviewer` / `opus` / `medium`.
**Carries:** D4, V-023, V-026, V-027 (helper), V-089, V-013 (client timeout), V-062 (`markDeletedAccountNotice`, `getLastReturningUserId` no longer exported).
**Files:** Modify `lib/authSession.ts`. Create `lib/authSession.test.ts`.

**Interfaces (Tasks 16, 17, 18 consume; every other existing export keeps its behaviour):**
```ts
export type ValidatedSession =
  | { status: "signed-in"; session: Session; user: User }
  | { status: "signed-out" }
  | { status: "deleted" }
export async function resolveValidatedSession(): Promise<ValidatedSession>
export function isDeletedAccountError(message?: string, code?: string): boolean
export async function recoverFromAuthError(message?: string, code?: string): Promise<boolean>
export async function signOutGracefully(): Promise<void>
export async function startGoogleSignIn(redirectTo: string): Promise<{ error: AuthError | null }>
export async function validateStoredReturningUser(timeoutMs?: number): Promise<boolean> // default 5000
export function readOAuthError(search: string, hash: string): string | null
export function hasAttemptedAutoSignIn(): boolean
export function markAutoSignInAttempt(): void
export function clearAutoSignInAttempt(): void
```

- [ ] **Step 1: Failing tests** (`vi.mock("@/lib/supabaseClient")` with a fake `supabase.auth`; `vi.stubGlobal` for `window`, `localStorage`, `sessionStorage`, `fetch`):
  `it("signs out with local scope and clears the returning-user flags")` (`signOut` called with `{ scope: "local" }`; `vaultix-returning-user`, `vaultix-last-user-id` and the auto-sign-in key removed);
  `it("returns the error when Google sign-in cannot start")` (`signInWithOAuth` resolves `{ error: { message: "x" } }` → `error.message === "x"`);
  `it("recognises a deleted account by error code as well as by message")` (`(undefined, "user_not_found")` → true; `("User from sub claim in JWT does not exist")` → true; `("network error")` → false);
  `it("reports signed-out without calling getUser when there is no session")`;
  `it("resolves a signed-in user and marks the returning flag")`;
  `it("reports deleted and clears local state when getUser says the user no longer exists")`;
  `it("treats an account-status check that times out as a returning user")` (fetch never settles; fake timers +5000 ms → `true`; the request was aborted);
  `it("reads error_description from the query or the hash")` (`("?error=access_denied&error_description=Denied", "")` → `"Denied"`; `("", "#error_description=x")` → `"x"`; `("", "")` → `null`).
- [ ] **Step 2:** `npx vitest run lib/authSession.test.ts` → the new cases fail for the stated reason.
- [ ] **Step 3: Implement.** `signOutGracefully`: `signOut({ scope: "local" })`, then always `clearReturningUser()` and `clearAutoSignInAttempt()`. `isDeletedAccountError`: `code === "user_not_found"`, or the message contains `sub claim`, `jwt` and `does not exist` (the redundant first clause goes). `resolveValidatedSession`: the ladder copied today in `app/page.tsx`, `app/auth/page.tsx` and `app/dashboard/layout.tsx` (getSession, recover on error; no session → signed-out; getUser; on failure `recoverFromAuthError(message, code)`, `clearLocalAuthSession()` if not recovered, `clearReturningUser()`, then `deleted` when `isDeletedAccountError`, else `signed-out`; success → `markReturningUser(user.id)`). Callers keep their own side effects. Auto-sign-in key `sessionStorage["vaultix-auto-signin-attempted"]`, guarded by `typeof window`. `validateStoredReturningUser` aborts with `AbortController` after `timeoutMs` and still fails open (`true`).
- [ ] **Step 4:** Tests pass. Break the `scope: "local"` argument, see the first test fail, restore. `git grep -n "markDeletedAccountNotice\|getLastReturningUserId" -- app components lib` only in `lib/authSession.ts`. Commit 4. Doc line made false: PROJECT_OVERVIEW §7.3 (Task 34).

## Task 5: Server modules and escaped emails

**Dispatch:** builder `vaultix-implementer` / `sonnet` / `high`; reviewer `code-reviewer` / `opus` / `medium`.
**Carries:** V-004, V-021, V-066, V-067 (server), V-017 (documented best effort), V-063 (constant-time compare), P10, P16.
**Files:** Create `lib/env.ts`, `lib/server/supabaseAdmin.ts`, `lib/server/auth.ts`, `lib/server/http.ts`, `lib/email/escapeHtml.ts`, `lib/email/templates.ts`, `lib/email/__fixtures__/welcome-asha.html`, `feedback-asha.html`, `account-deleted-asha.html`; tests `lib/env.test.ts`, `lib/server/auth.test.ts`, `lib/server/http.test.ts`, `lib/email/escapeHtml.test.ts`, `lib/email/templates.test.ts`. Modify `lib/accountEmails.ts`, `lib/mailer.ts`, `lib/requestLocks.ts` (doc comment) and all five routes: `app/api/send-email/route.ts`, `app/api/delete-account/route.ts`, `app/api/auth/account-status/route.ts`, `app/api/auth/welcome/route.ts`, `app/api/auth/account-deleted/route.ts`.

**Interfaces (Tasks 15, 18, 19, 20, 31 consume):**
```ts
// lib/env.ts (client-safe)
export function requireValue(value: string | undefined, name: string): string // throws Error(`Missing environment variable ${name}`)
export function requireEnv(name: string): string // server only: requireValue(process.env[name], name)
// lib/server/supabaseAdmin.ts
export function getSupabaseAdmin(): SupabaseClient // lazy singleton; { auth: { autoRefreshToken: false, persistSession: false } }
// lib/server/auth.ts
export async function getUserFromBearer(req: Request): Promise<User | null> // "Authorization: Bearer <jwt>" → admin.auth.getUser(token)
export function secretsMatch(provided: string | null, expected: string): boolean // sha256 both, crypto.timingSafeEqual
// lib/server/http.ts
export function jsonError(status: number, message: string): NextResponse // body { error: message }
export async function readJsonObject(req: Request): Promise<Record<string, unknown> | null> // null for bad JSON or a non-object
export function isUuid(value: unknown): value is string
// lib/email/escapeHtml.ts
export function escapeHtml(value: string): string // & < > " ' → &amp; &lt; &gt; &quot; &#39;
export function stripLineBreaks(value: string): string // each run of CR/LF → one space
// lib/email/templates.ts
export type EmailContent = { subject: string; html: string }
export function buildWelcomeEmail(name: string): EmailContent
export function buildFeedbackEmail(input: { userName: string; userEmail: string; subject: string; body: string }): EmailContent
export function buildAccountDeletedEmail(name: string): EmailContent
// lib/accountEmails.ts (sendAccountDeletedEmail keeps its signature)
export async function sendAccountDeletedEmail(input: { email: string; name?: string | null }): Promise<void>
export async function sendWelcomeEmail(input: { email: string; name: string }): Promise<void>
export async function sendFeedbackEmail(input: { to: string; replyTo: string; userName: string; userEmail: string; subject: string; body: string }): Promise<void>
```

- [ ] **Step 1: Fixtures from the old code.** From `git show 177433b:<path>` of the welcome route, the send-email route and `lib/accountEmails.ts`, write each email's HTML with sample values (name `Asha`, email `asha@example.com`, subject `Login bug`, body `It fails`) into the three fixture files, byte for byte.
- [ ] **Step 2: Failing tests.** `escapeHtml.test.ts`: `it("escapes & < > \" and '")` (`` `<b>x</b> & "y" 'z'` `` → `&lt;b&gt;x&lt;/b&gt; &amp; &quot;y&quot; &#39;z&#39;`); `it("turns line breaks into one space")` (`"a\r\nb\nc"` → `"a b c"`). `templates.test.ts`: `it("renders each email exactly as before for a plain name")` (the three fixtures; subjects `Welcome to VaultIX, Asha!`, `[VaultIX] Login bug`, `Account Permanently Deleted - VaultIX`); `it("escapes markup in names, subjects and bodies")` (`<b>x</b>` never appears raw, `&lt;b&gt;x&lt;/b&gt;` does, also inside `href="mailto:…"`); `it("strips line breaks from subjects")`. `env.test.ts`: `it("names the missing variable")`. `server/auth.test.ts`: `it("matches equal secrets and rejects different or missing ones")`; `it("returns null without a Bearer header and the user for a valid token")` (mock `getSupabaseAdmin`). `server/http.test.ts`: `it("returns null for bad JSON, arrays and null")`; `it("accepts only canonical UUIDs")`.
- [ ] **Step 3:** Run: they fail (modules missing).
- [ ] **Step 4: Implement.** Move each template literal **verbatim** into `templates.ts`; each `${…}` becomes `${escapeHtml(…)}`; subjects use `stripLineBreaks`. Keep each email's accent and fallback name (P10). `getMailTransporter()` reads `GMAIL_USER`/`GMAIL_PASS` through `requireEnv`; senders use `` from: `"VaultIX" <${requireEnv("GMAIL_USER")}>` ``. `lib/requestLocks.ts`: doc comment that locks are per instance and best effort only (V-017).
- [ ] **Step 5: Routes onto the shared modules, behaviour unchanged.** Every route: `export const runtime = "nodejs"`; `getSupabaseAdmin()` instead of its own `createClient`; `getUserFromBearer` in `welcome` and `delete-account`; `jsonError` for error bodies; mail only through the `send*` helpers. `send-email` keeps today's recipient and its lack of auth here (Task 18 changes both) but now escapes. `account-deleted` compares with `secretsMatch` (the rest is Task 31). `catch (err: any)` → `unknown`. Status codes and messages stay as today.
- [ ] **Step 6:** `npx vitest run lib/env.test.ts lib/server lib/email` → pass. Break one `escapeHtml(...)` in the feedback template, see the escape test fail, restore. `git grep -n "createClient(" -- app/api` (nothing); `git grep -n "createTransport" -- app lib` (only `lib/mailer.ts`); `git grep -n "SERVICE_ROLE" -- app components lib` (only `lib/server/supabaseAdmin.ts`). Commit 5.

## Task 6: Split BookmarkContainer

**Dispatch:** builder `vaultix-implementer` / `sonnet` / `high`; reviewer `code-reviewer` / `sonnet` / `high`.
**Carries:** V-075 (split), V-008 (form state lives in the modal, P13), V-061 (container: unused imports, the duplicate `next/navigation` import, unreachable `case "analytics"`, the dead `cat === "Media" ? "Media" : "All"` branch, the stale "footer removed" comment).
**Files:** Modify `components/BookmarkContainer.tsx`. Create `components/bookmarks/BookmarkToolbar.tsx`, `BookmarkSubFilters.tsx`, `BookmarkFormModal.tsx`, `DeleteConfirmModal.tsx`.

**Interfaces (Tasks 21, 22 keep these props; unions are inline here, Task 22 switches them to `lib/viewPreferences.ts` types of the same shape):**
```ts
// BookmarkToolbar (owns isSortOpen / isViewOpen and their refs)
{ headerTitle: string; user: User | null; search: string; onSearchChange(v: string): void;
  sortBy: "date-desc" | "date-asc" | "name-asc" | "name-desc"; onSortChange(v: <same union>): void;
  viewMode: "cards" | "list" | "headlines" | "moodboard"; onViewModeChange(v: <same union>): void;
  theme: Theme; onToggleTheme(): void; onNewBookmark(): void }
// BookmarkSubFilters
{ mode: string; priorityFilter: "All" | 1 | 2 | 3; onPriorityChange(v: "All" | 1 | 2 | 3): void; categoryFilter: string; onCategoryChange(v: string): void }
// BookmarkFormModal (rendered only while open; owns title, url, description, priority and the File)
export type BookmarkFormValues = { title: string; url: string; description: string; priority: "Auto" | 1 | 2 | 3 }
{ mode: "add" | "edit"; initial: BookmarkFormValues; onSubmit(values: BookmarkFormValues, file: File | null): void; onClose(): void }
// DeleteConfirmModal
{ title: string; onConfirm(): void; onCancel(): void }
```

- [ ] **Step 1:** Move the header/search/sort/view/theme/new-button JSX into `BookmarkToolbar`, the priority-star and category buttons into `BookmarkSubFilters`, the add/edit modal into `BookmarkFormModal`, the delete modal into `DeleteConfirmModal`. Class names, copy, order and motion props stay byte-identical.
- [ ] **Step 2:** The container keeps data, filtering, sorting and mutations. `addBookmark` and `updateBookmark` take `(values, file)` instead of reading container state; add still closes at once with the optimistic row. Edit's initial priority: `bookmark.priority ?? "Auto"`. The container no longer has `mediaFile` or the add/edit field states.
- [ ] **Step 3:** Remove the V-061 items in "Carries" (grep each name first; paste the greps).
- [ ] **Step 4:** `npx eslint components/BookmarkContainer.tsx components/bookmarks` (no new problems); `npx tsc --noEmit`. Report the container's line count before and after. Commit 6. B1 checks every bookmark flow and the V-008 path.

## Task 7: Hoist BookmarkCard sub-components

**Dispatch:** builder `vaultix-implementer` / `sonnet` / `high`; reviewer `code-reviewer` / `sonnet` / `high`.
**Carries:** V-011, V-061 (card: unused `mediaLink`), V-087 (missing `"use client"`).
**Files:** Modify `components/BookmarkCard.tsx`. Create `components/bookmark-card/PriorityStars.tsx`, `CategoryBadge.tsx`, `ActionButtons.tsx`, `ActionFooter.tsx`, `MediaPlaceholder.tsx`, `VideoPreview.tsx`, `PdfPreview.tsx`, `MediaTheatreOverlay.tsx`.

**Interfaces:** each new file default-exports one component whose former closure values are typed props. `BookmarkCard` keeps its `Props` and is exported as `export default memo(BookmarkCard)`. Tasks 23 and 27 own these files next.

- [ ] **Step 1:** Add `"use client"`. Move the eight inner components out; pass what they read from the closure (bookmark fields, `mediaType`, `isMobile`, handlers, `viewType`) as props. Markup and classes identical.
- [ ] **Step 2:** `MediaTheatreOverlay`: `AnimatePresence` wraps the conditional content so the exit animation runs (it never ran: the component returned `null` first). Escape-to-close still works.
- [ ] **Step 3:** `npm run lint 2>&1 | grep -c "static-components"` → `0`; `npx eslint components/BookmarkCard.tsx components/bookmark-card` → no errors; `npx tsc --noEmit`. Commit 7.

## Task 8: URL, ix engine and media-type helpers

**Dispatch:** builder `vaultix-implementer` / `sonnet` / `medium`; reviewer `code-reviewer` / `sonnet` / `high`.
**Carries:** V-038, V-070, V-037 (helpers), V-010 (helper), P9, P18.
**Files:** Create `lib/url.ts`, `lib/mediaType.ts`, `lib/url.test.ts`, `lib/mediaType.test.ts`, `lib/ixEngine.test.ts`. Modify `lib/ixEngine.ts`.

**Interfaces (Tasks 9, 21, 23 consume):**
```ts
// lib/url.ts
export function normaliseHttpUrl(input: string): string | null // trims; adds "https://" when no scheme; null unless http(s) with a host
export function safeHttpUrl(value: string | null | undefined): string | null // the value itself only if it parses as http(s)
export function getHostname(input: string): string // "" when unparsable; strips a leading "www." only
export function hostMatches(host: string, domain: string): boolean // host === domain || host.endsWith("." + domain)
// lib/ixEngine.ts (the container's use of domain, importance and tags keeps compiling)
export function runIX(url: string, title: string): { domain: string; importance: "High" | "Medium"; tags: string[] }
export function priorityFromImportance(importance: "High" | "Medium"): 1 | 2 | 3 // High → 3, Medium → 2
// lib/mediaType.ts
export type MediaKind = "image" | "video" | "pdf" | "other"
export function getMediaKind(mediaUrl: string | null | undefined): MediaKind | null // by the path's extension; query ignored
export function isDirectVideoUrl(url: string | null | undefined): boolean // .mp4 .webm .mov .ogg .m4v
export function getVideoThumbnailUrl(url: string | null | undefined, useFallback: boolean): string | null // YouTube/Vimeo; no category gate
```

- [ ] **Step 1: Failing tests.** `ixEngine.test.ts`: `it("derives the domain from a link without a scheme")` (`runIX("github.com/foo", "x")` → domain `github.com`, importance `High`); `it("strips only a leading www.")` (`getHostname("https://awww.example.com")` → `awww.example.com`); `it("does not treat look-alike hosts as known sites")` (`https://notgithub.io`, `https://github-phish.com` → `Medium`, no `GitHub` tag); `it("matches subdomains of a known host")` (`https://gist.github.com` → `High`); `it("keeps only real words in tags")` (`runIX("", "  The   -  React ").tags` → `["The", "React"]`); `it("maps High to 3 and Medium to 2")`. Known hosts `github.com`, `youtube.com`, `linkedin.com`, `docs.google.com` (exact or subdomain) with today's tags and importance. `url.test.ts`: `normaliseHttpUrl("github.com/x")` → `"https://github.com/x"`; `("HTTP://Example.com")` → a URL with protocol `http:`; `("javascript:alert(1)")`, `("ftp://x")`, `("httpfoo")`, `("")` → `null`; `safeHttpUrl("javascript:alert(1)")` → `null`. `mediaType.test.ts`: `…/media/q3-report-ab12cd34.pdf` → `pdf`; `….mp4?t=1` → `video`; `….PNG` → `image`; `file.bin` → `other`; `null` → `null`; `getVideoThumbnailUrl("https://youtu.be/dQw4w9WgXcQ", false)` → `https://img.youtube.com/vi/dQw4w9WgXcQ/maxresdefault.jpg` (`true` → `…/hqdefault.jpg`); `https://vimeo.com/76979871` → `https://vumbnail.com/76979871.jpg`; `https://example.com` → `null`.
- [ ] **Step 2:** Run: they fail. **Step 3:** Implement. Tags: split on whitespace, trim leading and trailing characters that are not letters or digits, drop empties, keep the first three, de-duplicate case-insensitively. `runIX` no longer returns the unused `category` (grep that no caller reads `ix.category`).
- [ ] **Step 4:** `npx vitest run lib/url.test.ts lib/mediaType.test.ts lib/ixEngine.test.ts` → pass. Change `hostMatches` to `includes`, see the look-alike test fail, restore. Commit 8.

## Task 9: Media, input, filter, preference and date helpers

**Dispatch:** builder `vaultix-implementer` / `sonnet` / `medium`; reviewer `code-reviewer` / `sonnet` / `high`.
**Carries:** V-056, V-035, V-034, V-032 (rule), V-052 (guards), V-094, V-099 (null dates in sort), P8, P11, P23.
**Files:** Create `lib/mediaStorage.ts`, `lib/bookmarkInput.ts`, `lib/filterBookmarks.ts`, `lib/viewPreferences.ts`, `lib/formatDate.ts`, and a `*.test.ts` beside each.

**Interfaces (Tasks 19, 21, 22, 23, 24, 33 consume):**
```ts
// lib/mediaStorage.ts
export const MEDIA_BUCKET = "media"
export const MEDIA_PUBLIC_PREFIX = "/storage/v1/object/public/media/"
export const MEDIA_MAX_BYTES = 50 * 1024 * 1024 // lower only if Gate A shows a lower bucket limit (Run log)
export type FileLike = { name: string; type: string; size: number }
export function getMediaPathFromUrl(url: string | null | undefined): string | null
export function validateMediaFile(file: FileLike): { ok: true; ext: string } | { ok: false; message: string }
export function buildMediaFileName(title: string, ext: string, randomId?: string): string // `${slug || "file"}-${randomId}.${ext}`; default randomId = 8 hex chars of crypto.randomUUID()
// lib/bookmarkInput.ts
export type BookmarkFormValues = { title: string; url: string; description: string; priority: "Auto" | 1 | 2 | 3 } // same shape as Task 6
export type ValidBookmarkInput = { title: string; url: string | null; description: string; priority: "Auto" | 1 | 2 | 3 }
export function categoryFor(hasMedia: boolean, hasUrl: boolean): "URL" | "Media" | "Media+URL"
export function validateBookmarkSubmission(values: BookmarkFormValues, file: FileLike | null, opts: { existingMedia: boolean }):
  { ok: true; value: ValidBookmarkInput; ext: string | null } | { ok: false; message: string }
// lib/filterBookmarks.ts
export type BookmarkMode = "all" | "archived" | "categories" | "priority"
export type CategoryFilter = "All" | "URL" | "Media"
export function filterBookmarks(list: Bookmark[], f: { mode: BookmarkMode; search: string; priority: "All" | 1 | 2 | 3; category: CategoryFilter }): Bookmark[]
export function sortBookmarks(list: Bookmark[], sortBy: SortMode): Bookmark[]
// lib/viewPreferences.ts
export type ViewMode = "cards" | "list" | "headlines" | "moodboard"
export type SortMode = "date-desc" | "date-asc" | "name-asc" | "name-desc"
export function isViewMode(v: unknown): v is ViewMode
export function isSortMode(v: unknown): v is SortMode
export function parseStoredViewMode(v: unknown): ViewMode | null // legacy "grid" → "cards"
// lib/formatDate.ts
export function formatShortDate(value: string | Date): string // "Nov 25, 2026" (card)
export function formatDayLabel(value: Date): string // "Nov 25" (analytics buckets)
```

- [ ] **Step 1: Failing tests.** `mediaStorage.test.ts`: `it("extracts the object path from a public media URL and returns null for anything else")`; `buildMediaFileName("Q3 Report!", "pdf", "ab12cd34")` → `q3-report-ab12cd34.pdf`; `("!!!", "png", "ab12cd34")` → `file-ab12cd34.png`; `validateMediaFile`: `application/pdf` 1 MB → `pdf`; `video/quicktime` → `mov`; `image/jpeg` → `jpg`; `video/x-matroska` named `clip.MKV` → `mkv`; an image with no usable name extension and an unmapped subtype → `bin`; `application/x-msdownload` → `Only images, videos and PDFs can be uploaded.`; `MEDIA_MAX_BYTES + 1` → `Files must be 50 MB or smaller.`; size 0 → `This file is empty.`. `bookmarkInput.test.ts`: `it("refuses a blank title")` (`"   "` → `Add a title.`); `it("turns an empty link into null")`; `it("adds https:// to a link without a scheme")`; `it("refuses javascript: and ftp: links")` (→ `Enter a web address that starts with http:// or https://.`); `it("needs a link or a file")` (→ `Add a link or upload a file.`; passes with `existingMedia: true`); `it("refuses an unsupported file before anything is saved")`. `filterBookmarks.test.ts`: `it("hides archived rows outside the archive")`; `it("shows Media+URL rows under URL and under Media")`; `it("shows legacy categories only under All")`; `it("searches title, domain, category and tags only")` (pins today's fields); `it("filters the priority page by exact stars and hides archived")`; `it("sorts rows without a date last when newest first")`. `viewPreferences.test.ts`: `isViewMode("grid2")` → false; `parseStoredViewMode("grid")` → `"cards"`. `formatDate.test.ts`: `formatShortDate("2026-11-25T12:00:00Z")` → `"Nov 25, 2026"`; `formatDayLabel(new Date(2026, 10, 25))` → `"Nov 25"`.
- [ ] **Step 2:** Run: they fail. **Step 3:** Implement. Today's filter rules (copy from `filteredBookmarks` in `BookmarkContainer.tsx`) stay, except P11's category rule. Allowed MIME families exactly `image/*`, `video/*`, `application/pdf` (P8). Extension from the map `image/jpeg→jpg`, `image/png→png`, `image/gif→gif`, `image/webp→webp`, `image/avif→avif`, `image/svg+xml→svg`, `video/mp4→mp4`, `video/webm→webm`, `video/quicktime→mov`, `application/pdf→pdf`; else the file name's extension if it is 1-5 letters or digits (lowercased); else `bin`.
- [ ] **Step 4:** `npx vitest run lib/mediaStorage.test.ts lib/bookmarkInput.test.ts lib/filterBookmarks.test.ts lib/viewPreferences.test.ts lib/formatDate.test.ts` → pass. Break the Media+URL rule, see its test fail, restore. Commit 9.

## Task 10: Toast, dialog and media-query hooks

**Dispatch:** builder `vaultix-implementer` / `sonnet` / `medium`; reviewer `code-reviewer` / `sonnet` / `medium`.
**Carries:** V-054 (hook and component), V-043 and V-055 (shared dialog behaviour), V-041 (shared media query).
**Files:** Create `lib/useToast.ts`, `lib/useDialog.ts`, `lib/useMediaQuery.ts`. Modify `components/Toast.tsx`.

**Interfaces (Tasks 17, 18, 21, 22, 24, 26, 27 consume):**
```ts
export type ToastState = { message: string; type: "success" | "error" }
export function useToast(durationMs?: number): { toast: ToastState | null; showToast(message: string, type: ToastState["type"]): void; hideToast(): void } // default 3000; one timer, cleared on replace and unmount; stable callbacks
export function useDialog(open: boolean, onClose: () => void): { dialogRef: React.RefObject<HTMLDivElement | null> } // Esc calls onClose; focus moves to the first focusable inside on open and back to the opener on close
export function useMediaQuery(query: string): boolean // useSyncExternalStore over matchMedia; false on the server
```
`Toast` keeps its props (`message`, `type`, `onClose`) and its look; it loses its own timer (callers time it through `useToast`), gains `role="status"`, `aria-live="polite"`, `aria-label="Dismiss"` on the ✕, and `z-[130]` (above the `z-[100]`/`z-[120]` modals).

- [ ] **Step 1:** Implement the three hooks (no unit test: React hooks, and Vitest runs in `node`; B1/B2 cover them).
- [ ] **Step 2:** Edit `Toast.tsx` as above. Its only caller (`BookmarkContainer`) keeps dismissing through its own timer until Task 21.
- [ ] **Step 3:** `npx eslint lib/useToast.ts lib/useDialog.ts lib/useMediaQuery.ts components/Toast.tsx`; `npx tsc --noEmit`. Commit 10.

## Task 11: Theme wiring

**Dispatch:** builder `vaultix-implementer` / `sonnet` / `high`; reviewer `code-reviewer` / `sonnet` / `high`.
**Carries:** V-007, V-029, V-090 (P12), V-057 (inline script from shared constants), V-062 (dead CSS, `tailwind.config.ts`, `resetThemeToDefault`), V-048 (404 SVG icon entry, duplicate icon).
**Files:** Modify `app/globals.css`, `app/ThemeContext.tsx`, `lib/themePreferences.ts`, `app/layout.tsx`. Delete `tailwind.config.ts`, `app/icon.png`.

**Interfaces:** `useTheme()` returns `{ theme, isHydrated, setTheme, toggleTheme, setDefaultTheme, syncThemeFromAccount }` with **stable** function identities and a memoised value (`resetThemeToDefault` removed: no caller). `lib/themePreferences.ts` exports `DEFAULT_THEME_KEY`, `SESSION_THEME_KEY`, `LEGACY_THEME_KEY`.

- [ ] **Step 1:** `app/globals.css`: after `@import "tailwindcss";` add `@custom-variant dark (&:where(.dark, .dark *));`. Remove `@keyframes pulse-slow`, `.animate-pulse-slow`, `--accent`, `--accent-secondary`, `--color-themeAccent` after `git grep -n "pulse-slow\|themeAccent\|--accent" -- app components` shows no user. Scrollbar rules stay (V-083 is not in this plan).
- [ ] **Step 2:** `git grep -n "tailwind.config" -- .` (docs only), then `git rm tailwind.config.ts`. `git grep -n "icon.png" -- app components lib README.md` (only `vaultix-icon.png` users), then `git rm app/icon.png`; `app/layout.tsx` metadata keeps `{ url: "/vaultix-icon.png", type: "image/png" }` and `apple`, and drops the `/vaultix-icon.svg` entry.
- [ ] **Step 3:** `ThemeContext.tsx`: `useCallback` every function, `useMemo` the value; `isHydrated` from `useSyncExternalStore(subscribeNoop, () => true, () => false)` (P12); still apply the theme to the document once hydrated.
- [ ] **Step 4:** `app/layout.tsx` inline script: same logic; the three key names are interpolated from the `lib/themePreferences.ts` constants, so the script the browser runs is unchanged.
- [ ] **Step 5:** `npx eslint app/ThemeContext.tsx app/layout.tsx lib/themePreferences.ts`; `npx tsc --noEmit`. Commit 11. **Wave 1 check adds:** after `npm run build`, `grep -rl "prefers-color-scheme" .next/static` prints nothing.

## Task 12: Dead code

**Dispatch:** builder `vaultix-implementer` / `sonnet` / `medium`; reviewer `code-reviewer` / `sonnet` / `medium`.
**Carries:** V-060, V-049.
**Files:** Delete `components/CategoryFilter.tsx`, `components/SearchBar.tsx`, `components/ChromaKeyVideo.tsx`, `components/ImportanceBadge.tsx`. Modify `components/LandingFeatures.tsx` (removals only).

- [ ] **Step 1:** For each file: `git grep -n "<ComponentName>\|components/<File>" -- app components lib types`, paste the output, then `git rm`.
- [ ] **Step 2:** In `LandingFeatures.tsx` delete the twelve never-rendered components (`AtmosphericOrbVisualizer`, `AtmosphericVisualizer`, `MultiDeviceSyncVisualizer`, `SyncGridVisualizer`, `RadarSearchVisualizer`, `BrainVisualizer`, `SyncVisualizer`, `SearchVisualizer`, `UniversalStoreVisual`, `RefinedCardVisualizer`, `FindFasterVisual`, `FileCascade`), the unused imports (`useState`, `Lock`, `Zap`, `ChevronRight`, `Users`, `Send`, `Fingerprint`, `Activity`, `Key`), the unused `icon` prop and the `icon={…}` arguments. Grep each name first: it must appear only at its definition.
- [ ] **Step 3:** `npx eslint components/LandingFeatures.tsx` (record the warning count before and after: about 21 fewer); `npx tsc --noEmit`; line count before and after. Commit 12. B1 compares landing screenshots (no difference allowed).

## Task 13: Loader and footer

**Dispatch:** builder `vaultix-implementer` / `sonnet` / `medium`; reviewer `code-reviewer` / `sonnet` / `medium`.
**Carries:** V-082, V-062 (`animate-in` that never ran), V-045 (loader semantics), V-046 (labels, contrast), V-087 (`Footer` needs no `"use client"`).
**Files:** Modify `components/LoadingLogo.tsx`, `components/Footer.tsx`.

- [ ] **Step 1: LoadingLogo.** `repeat: Infinity` moves into the letters' (child) transition; `ease` typed `as const` (no `as any`); variants and the letters array at module scope; no synchronous `setState` in the effect (keep the `delayMs` timer; the overlay hides at once when `loading` turns false); `animate-in fade-in` becomes a Framer fade (`initial={{ opacity: 0 }} animate={{ opacity: 1 }}`, 200 ms); the overlay gets `role="status"`, `aria-live="polite"` and `sr-only` text "Loading".
- [ ] **Step 2: Footer.** Remove `"use client"` if `grep -n "useState\|useEffect\|onClick" components/Footer.tsx` is empty. Each icon-only social link gets an `aria-label` naming its network (read the icon used). `text-white/20` and `text-white/30` → `text-white/60`; hover unchanged. The `href="#"` links stay.
- [ ] **Step 3:** `npx eslint components/LoadingLogo.tsx components/Footer.tsx` (no `set-state-in-effect`); `npx tsc --noEmit`. Commit 13.

## Task 14: Security headers

**Dispatch:** builder `vaultix-implementer` / `sonnet` / `medium`; reviewer `code-reviewer` / `sonnet` / `medium`.
**Carries:** V-088 (P21).
**Files:** Modify `next.config.ts`.

- [ ] **Step 1:** `async headers()` for `source: "/(.*)"`: `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`. No CSP.
- [ ] **Step 2:** `npx tsc --noEmit`; `npx eslint next.config.ts`. Commit 14. B1 reads the four headers on `GET /` and confirms the video, Supabase calls and the PDF iframe still load.

**Wave 1 check:** the wave commands; Task 11's `grep`; `npm audit --omit=dev`; then **B1**.

---

# Wave 2

## Task 15: Switch sign-in to PKCE

**Dispatch:** builder `vaultix-implementer` / `opus` / `medium` (one wrong option breaks sign-in for every user); reviewer `code-reviewer` / `opus` / `medium`.
**Carries:** D4, V-024, V-067 (client env), P1, P16. Gate B.
**Files:** Modify `lib/supabaseClient.ts`. Create `lib/supabaseClient.test.ts`.

**Interfaces:** `export const supabase` unchanged in name and type. Consumes `requireValue` (Task 5).

- [ ] **Step 1: Failing tests** (`vi.mock("@supabase/supabase-js", () => ({ createClient: vi.fn(() => ({})) }))`, `vi.stubEnv` for the two public vars, then a dynamic `import("@/lib/supabaseClient")` after `vi.resetModules()`): `it("creates the client with the pkce flow")` (`createClient` called with the URL, the key and `expect.objectContaining({ auth: expect.objectContaining({ flowType: "pkce" }) })`); `it("names the missing variable when the URL is not set")`.
- [ ] **Step 2:** Run: fails. **Step 3:** `createClient(requireValue(process.env.NEXT_PUBLIC_SUPABASE_URL, "NEXT_PUBLIC_SUPABASE_URL"), requireValue(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, "NEXT_PUBLIC_SUPABASE_ANON_KEY"), { auth: { flowType: "pkce" } })`. Keep `detectSessionInUrl` and `persistSession` at their defaults (true).
- [ ] **Step 4: Trace and report (for Gate B).** `git grep -n "startGoogleSignIn(\|redirectTo" -- app components lib` and list every redirect target (expected: `${origin}/dashboard` and `${origin}/auth?profile=1`, P1). In the installed `@supabase/auth-js`, confirm (file and line) that client initialisation exchanges a `?code=` query when `flowType` is `pkce` and that `getSession()` and `INITIAL_SESSION` wait for it. Name any page that reads the session before that could race.
- [ ] **Step 5:** `npx vitest run lib/supabaseClient.test.ts` → pass; remove `flowType`, see the test fail, restore. Commit 15. B2 after Gate B step 2.

## Task 16: Auth pages: no loop, no stuck loader

**Dispatch:** builder `vaultix-implementer` / `sonnet` / `high`; reviewer `code-reviewer` / `opus` / `medium`.
**Carries:** D4, V-025, V-026, V-027 (landing and `/auth`), V-086, V-047, V-045 (auth form), V-087 (`router.replace` after the profile step).
**Files:** Modify `app/auth/page.tsx`, `app/page.tsx` (only the session effect, the auth listener, `handleOpenVault`, the notice state and `pageshow`), `app/layout.tsx` (remove `export const dynamic = "force-dynamic"`).

**Interfaces:** consumes Task 4's `resolveValidatedSession`, `startGoogleSignIn`, `readOAuthError`, `hasAttemptedAutoSignIn`, `markAutoSignInAttempt`, `clearAutoSignInAttempt`, `validateStoredReturningUser`.

- [ ] **Step 1: `/auth`.** Split the page into an inner component that calls `useSearchParams()` and a default export that wraps it in `<Suspense fallback={<LoadingLogo loading delayMs={0} />}>` (needed once `force-dynamic` goes). Session check through `resolveValidatedSession()`: `deleted` → `router.replace("/")` (as today); `signed-in` → `clearAutoSignInAttempt()`, profile step or `router.replace("/dashboard")` as today; `signed-out` → auto sign-in **only** when `isReturningUser()`, `readOAuthError(location.search, location.hash)` is `null` and `!hasAttemptedAutoSignIn()`; call `markAutoSignInAttempt()` before `startGoogleSignIn`. An OAuth error in the URL shows `Google sign-in didn't complete. Please try again.` above the sign-in button (same style as the existing `profileError` text; the raw description is only `console.warn`ed). The listener only reacts to `SIGNED_IN` (no awaited Supabase call inside it). `startGoogleSignIn` returning an `error`, or a `pageshow` event with `persisted`, resets `isAuthTransitioning`; the error shows `Couldn't start Google sign-in. Please try again.`. Profile step: real `<form onSubmit>`, `<label htmlFor>`/`id`, `name="displayName"`, `autoComplete="name"`, `maxLength={80}`; finishing uses `router.replace("/dashboard")`.
- [ ] **Step 2: Landing.** Session check through `resolveValidatedSession()` (`deleted` → show the deleted-account notice; `signed-in` → `router.replace("/dashboard")`). The listener only reacts to `SIGNED_IN` (redirect) and `SIGNED_OUT` (clear session); it no longer redirects on any non-null session before validation. `handleOpenVault`: if `isAuthStarting`, return; set `isAuthStarting(true)` **first**, then validate the returning user, then `startGoogleSignIn`; on `error` reset it and show `Couldn't start Google sign-in. Please try again.` in the existing notice toast (generalise `showDeletedAccountNotice: boolean` to `notice: string | null`, same markup and 4.2 s). Reset on `pageshow` with `persisted`.
- [ ] **Step 3:** Remove `export const dynamic = "force-dynamic"` from `app/layout.tsx`.
- [ ] **Step 4:** `npx eslint app/auth/page.tsx app/page.tsx app/layout.tsx`; `npx tsc --noEmit`. Commit 16. **Wave 2 check adds:** the build route table shows `/` and `/auth` as static (`○`); B2 runs the `/auth?error=…` and sign-out paths.

## Task 17: Dashboard guard, user context, shared nav and logout

**Dispatch:** builder `vaultix-implementer` / `sonnet` / `high`; reviewer `code-reviewer` / `opus` / `medium`.
**Carries:** D4, V-022, V-027 (dashboard), V-055, V-023 (wiring), V-057 (user context), V-045/V-043 (drawer dialog).
**Files:** Modify `app/dashboard/layout.tsx`, `components/Sidebar.tsx`, `components/MobileSidebar.tsx`, `components/MobileHeader.tsx`. Create `components/DashboardUserContext.tsx`, `lib/navItems.ts`, `lib/navItems.test.ts`, `lib/useLogout.ts`.

**Interfaces (Task 28 consumes):**
```ts
// components/DashboardUserContext.tsx
export function DashboardUserProvider(props: { user: User; children: React.ReactNode }): JSX.Element
export function useDashboardUser(): User // throws outside the provider
// lib/navItems.ts
export type NavItem = { name: string; href: string; icon: LucideIcon }
export const NAV_ITEMS: readonly NavItem[] // today's five, same names, hrefs, icons, order
export function isActivePath(pathname: string, href: string): boolean // today's rule from Sidebar.tsx
// lib/useLogout.ts
export function useLogout(): { logout(): Promise<void>; isLoggingOut: boolean } // signOutGracefully(), clearSessionThemeOverride(), window.location.href = "/"
```

- [ ] **Step 1: Failing test** `lib/navItems.test.ts`: `it("marks All Bookmarks active only on /dashboard itself")` (`isActivePath("/dashboard/priority", "/dashboard")` false, `("/dashboard", "/dashboard")` true); `it("marks a section active on its page and its sub-pages")` (`("/dashboard/analytics", "/dashboard/analytics")` true, `("/dashboard/analytics/x", "/dashboard/analytics")` true, `("/dashboard/analyticsx", "/dashboard/analytics")` false). Run: fails. Implement by moving today's array and rule out of `Sidebar.tsx`. Pass.
- [ ] **Step 2: Layout.** State `{ status: "checking" } | { status: "ready"; user: User }`. On mount (not inside the auth callback): `resolveValidatedSession()`; `signed-in` → `clearAutoSignInAttempt()`, `syncThemeFromAccount(<validated theme_preference or DEFAULT_THEME>)`, set ready, then start the existing `runWelcome(session)` unchanged in a `setTimeout(…, 0)`; `deleted`/`signed-out` → `router.replace("/")`. Subscribe `onAuthStateChange` with a **synchronous** callback: `SIGNED_OUT` → `router.replace("/")`; `USER_UPDATED`/`TOKEN_REFRESHED` with a session → update the user in state. Render `LoadingLogo` until `isHydrated` and ready; then the shell with `<DashboardUserProvider user={…}>{children}</DashboardUserProvider>`. Children never mount before a verified user.
- [ ] **Step 3: Nav.** `Sidebar` and `MobileSidebar` map `NAV_ITEMS`, use `isActivePath` and `useLogout()` (keeping each one's current loader during logout). Add `aria-current="page"` on the active link; `aria-label` = the item name on links in the collapsed sidebar; `aria-label` on the collapse button (`Collapse sidebar` / `Expand sidebar`), the drawer close (`Close menu`) and `MobileHeader`'s menu button (`Open menu`). The drawer gets `role="dialog"`, `aria-modal="true"` and `useDialog(isOpen, onClose)` (Task 10). Markup and classes otherwise unchanged.
- [ ] **Step 4:** `npx vitest run lib/navItems.test.ts`; `npx eslint app/dashboard/layout.tsx components/Sidebar.tsx components/MobileSidebar.tsx components/MobileHeader.tsx components/DashboardUserContext.tsx lib/navItems.ts lib/useLogout.ts`; `npx tsc --noEmit`. Commit 17. B2: signed-out `/dashboard`, sign out in a second tab, logout on desktop and the 390 px drawer, Esc closes the drawer.

## Task 18: Account page and feedback route

**Dispatch:** builder `vaultix-implementer` / `sonnet` / `high`; reviewer `code-reviewer` / `opus` / `medium`.
**Carries:** D7, V-002, V-018 (code), V-019 (recipient), V-028, V-054 (account toast), V-093 (account timer), P7.
**Files:** Modify `app/api/send-email/route.ts`, `app/dashboard/account/page.tsx`, `.env.example`. Create `app/api/send-email/route.test.ts`.

**Interfaces:** `POST /api/send-email` with `Authorization: Bearer <access token>` and JSON `{ subject: string, body: string }`; responses in "API responses". Consumes `getUserFromBearer`, `getSupabaseAdmin`, `readJsonObject`, `jsonError`, `requireEnv`, `sendFeedbackEmail` (Task 5), `useToast` (Task 10).

- [ ] **Step 1: Failing tests** (`vi.mock` `@/lib/server/auth`, `@/lib/server/supabaseAdmin` (a fake recording `from("complaints")` calls), `@/lib/accountEmails`; `vi.stubEnv("FEEDBACK_TO_EMAIL", "feedback@example.com")`):
  `it("returns 401 without a bearer token")` (no insert, no mail);
  `it("refuses an empty or too long subject or message with 400")` (201 and 5001 characters; whitespace-only);
  `it("stores the complaint under the verified user, never a body field")` (body also sends `user_id: "other"`, `userEmail: "x@evil.test"`, `status: "resolved"` → the inserted row has the verified `user_id` and `user_email`, the trimmed subject and body, and no `status` key);
  `it("refuses a sixth report within an hour with 429")` (the head count returns 5);
  `it("sends to FEEDBACK_TO_EMAIL with the verified email as reply-to")`;
  `it("still succeeds when the email fails after the complaint is stored")`;
  `it("stores the complaint and skips the email when FEEDBACK_TO_EMAIL is missing")` (logged).
- [ ] **Step 2:** Run: fails. **Step 3: Route.** Order: `getUserFromBearer` (401) → `readJsonObject` (400 `Invalid request body.`) → trim and check lengths (subject 1-200, body 1-5000) → count the user's complaints with `created_at` in the last 60 minutes (`select("id", { count: "exact", head: true })`), ≥ 5 → 429 → insert `{ user_id, user_email: user.email ?? null, subject, body }` with the service role (error → log, 500) → `sendFeedbackEmail({ to: FEEDBACK_TO_EMAIL, replyTo: user.email, userName: full_name || name || email local part, userEmail: user.email, subject, body })` in its own `try` (failure or missing env → log, still 200). The hard-coded owner address is gone: `git grep -n "@gmail.com" -- app lib components` prints nothing.
- [ ] **Step 4: Account page.** Feedback: an `isSubmitting` guard and a disabled button while sending; `maxLength={200}` / `maxLength={5000}`; get the access token from `supabase.auth.getSession()`, POST `{ subject, body }` with the Bearer header, no browser insert into `complaints`; read `res.ok`; success → clear the fields and today's success toast; failure → `body.error` or `Failed to send report. Please try again.`. Profile save: read `{ error }` from each `updateUser`; on error show `Update failed` and restore `displayName`/`email` from `user`. Toast: `useToast(3500)` keeps today's 3.5 s and inline markup, with `role="status"`.
- [ ] **Step 5:** `.env.example`: under the email block add `FEEDBACK_TO_EMAIL=feedback_inbox@example.com` with a one-line comment (D7).
- [ ] **Step 6:** `npx vitest run app/api/send-email/route.test.ts` → pass; drop the `user_id` override, see "stores the complaint under the verified user" fail, restore. `npx eslint` on the three files; `npx tsc --noEmit`. Commit 18. Real mail: Gate E step 2.

## Task 19: Delete-account route: auth user before data

**Dispatch:** builder `vaultix-implementer` / `opus` / `medium` (irreversible data loss if the order is wrong); reviewer `code-reviewer` / `opus` / `medium`.
**Carries:** V-005, V-016, V-056 (third caller), V-067 (`user.email!`), P2, P20.
**Files:** Modify `app/api/delete-account/route.ts`. Create `app/api/delete-account/route.test.ts`.

**Interfaces:** request and success response unchanged; error copy per "API responses". Consumes `getUserFromBearer`, `getSupabaseAdmin`, `jsonError` (Task 5), `getMediaPathFromUrl`, `MEDIA_BUCKET` (Task 9), `sendAccountDeletedEmail`.

- [ ] **Step 1: Failing tests** (fake admin client that records every call in order):
  `it("deletes complaints, then the auth user, then bookmarks, then media, then sends the email")`;
  `it("leaves bookmarks and media untouched when the auth user delete fails")`;
  `it("returns a generic message and clears the skip flag when the auth delete fails")` (`error === "Account deletion failed. Please try again."`; `updateUserById` with `app_metadata: { skip_account_deleted_email_webhook: null }`);
  `it("stops before deleting anything when the media list cannot be read")` (500 `Failed to prepare account deletion`, flag cleared);
  `it("reads media paths page by page beyond 1000 rows")` (fake pages of 1000 and 3 → 1003 paths, removed in chunks of at most 100);
  `it("skips the farewell email for a user without an email address")`;
  `it("returns 401 without a bearer token")`.
- [ ] **Step 2:** Run: fails. **Step 3: Implement P2.** Verify → lock (as today, 409) → set the skip flag (`{ ...app_metadata, skip_…: true }`; error → 500 `Failed to prepare account deletion`) → read the user's `media_url` values with `.range()` pages of 1000 until a short page (error → clear the flag, 500 `Failed to prepare account deletion`) → delete complaints by `user_id` (error → clear flag, 500 `Account deletion failed. Please try again.`) → `auth.admin.deleteUser` (error → log the real error, clear flag, the same generic 500) → delete bookmarks by `user_id` (error → log only; the FK cascade from Task 30 makes this a no-op later) → remove the storage paths (`getMediaPathFromUrl`, chunks of 100, errors logged) → `sendAccountDeletedEmail` only if `user.email` (non-blocking). Clearing the flag uses `{ skip_account_deleted_email_webhook: null }` (P20). The outer `catch` also tries to clear the flag. No raw Supabase message reaches the client.
- [ ] **Step 4:** Tests pass; swap the auth-delete and bookmarks-delete steps, see the second test fail, restore. `npx eslint app/api/delete-account`; `npx tsc --noEmit`. Commit 19. Real run: Gate E step 3.

## Task 20: Account-status and welcome routes

**Dispatch:** builder `vaultix-implementer` / `sonnet` / `high`; reviewer `code-reviewer` / `opus` / `medium`.
**Carries:** V-013 (UUID check), V-014, V-015, P20, P22.
**Files:** Modify `app/api/auth/account-status/route.ts`, `app/api/auth/welcome/route.ts`. Create `app/api/auth/account-status/route.test.ts`, `app/api/auth/welcome/route.test.ts`.

**Interfaces:** responses per "API responses" (welcome adds the 200 message `Welcome email skipped` for an account without an email). Consumes Task 5's modules and `sendWelcomeEmail`.

- [ ] **Step 1: Failing tests.** account-status: `it("answers false for a malformed id without calling Supabase")`; `it("answers false only when Supabase says the user does not exist")` (error with `status: 404` or `code: "user_not_found"`); `it("answers true when the lookup fails for another reason")` (`status: 500` → `true`, logged). Welcome: `it("sets the server-side flag before sending and sends once")` (`updateUserById(id, { app_metadata: { welcome_sent: true } })` recorded before `sendWelcomeEmail`); `it("treats the old user_metadata flag as already sent")`; `it("treats the app_metadata flag as already sent")`; `it("clears the flag again when the email fails")` (`app_metadata: { welcome_sent: null }`, 500); `it("does not send when the flag cannot be saved")` (500); `it("skips an account without an email address")` (200 `Welcome email skipped`, no send).
- [ ] **Step 2:** Run: fails. **Step 3:** Implement as the tests say. Welcome no longer writes `user_metadata` (no stale spread). The in-memory lock stays (best effort, V-017).
- [ ] **Step 4:** `npx vitest run app/api/auth/account-status app/api/auth/welcome` → pass; move the flag write after the send, see the first welcome test fail, restore. `npx eslint app/api/auth/account-status app/api/auth/welcome`; `npx tsc --noEmit`. Commit 20. Real mail: Gate E step 1.

## Task 21: Bookmark data layer

**Dispatch:** builder `vaultix-implementer` / `sonnet` / `high`; reviewer `code-reviewer` / `opus` / `medium`.
**Carries:** V-009, V-030, V-031 (column list), V-034, V-035, V-037 (save), V-039 (defence in depth), V-040, V-056 (callers), V-057 (no theme writes in the container), V-071 (memo), V-074, V-075 (data out of the container), V-077, V-078, V-102 (container channel), V-052 (container `any`), V-054 (container toast), V-070 (priority mapping), P8, P13.
**Files:** Modify `components/BookmarkContainer.tsx`. Create `lib/useBookmarks.ts`, `lib/bookmarkMutations.ts`, `lib/realtimeBookmarks.ts`, `lib/bookmarkMutations.test.ts`, `lib/realtimeBookmarks.test.ts`.

**Interfaces (Task 28 consumes `useBookmarks`; Task 33 may tighten its types):**
```ts
// lib/bookmarkMutations.ts
export type DbClient = Pick<SupabaseClient, "from" | "storage">
export type NewBookmarkRow = { title: string; url: string | null; description: string; user_id: string; domain: string;
  category: "URL" | "Media" | "Media+URL"; priority: 1 | 2 | 3; tags: string[] }
export type BookmarkPatch = Omit<NewBookmarkRow, "user_id">
export class BookmarkNotChangedError extends Error {}
export async function createBookmarkRecord(client: DbClient, a: { row: NewBookmarkRow; file: File | null; ext: string | null }): Promise<Bookmark>
export async function updateBookmarkRecord(client: DbClient, a: { id: string; userId: string; patch: BookmarkPatch; oldMediaUrl: string | null; file: File | null; ext: string | null }): Promise<{ mediaUrl: string | null }>
export async function deleteBookmarkRecord(client: DbClient, a: { id: string; userId: string; mediaUrl: string | null }): Promise<{ storageError: unknown | null }>
export async function setBookmarkArchived(client: DbClient, a: { id: string; userId: string; archived: boolean }): Promise<void>
// lib/realtimeBookmarks.ts
export type RealtimeBookmarkChange = { eventType: "INSERT" | "UPDATE" | "DELETE"; new: Partial<Bookmark>; old: Partial<Bookmark> }
export function applyRealtimeChange(prev: Bookmark[], change: RealtimeBookmarkChange, userId: string): Bookmark[]
// lib/useBookmarks.ts
export type MutationResult = { ok: true; message: string } | { ok: false; message: string }
export function useBookmarks(user: User | null): {
  bookmarks: Bookmark[]; isLoading: boolean; loadError: boolean; reload(): Promise<void>
  addBookmark(values: ValidBookmarkInput, file: File | null, ext: string | null): Promise<MutationResult>
  updateBookmark(original: Bookmark, values: ValidBookmarkInput, file: File | null, ext: string | null): Promise<MutationResult>
  deleteBookmark(id: string): Promise<MutationResult>; archiveBookmark(id: string): Promise<MutationResult>
  unarchiveBookmark(id: string): Promise<MutationResult>; isPendingId(id: string): boolean }
```

- [ ] **Step 1: Failing tests** (a fake `DbClient` recording calls and results). `bookmarkMutations.test.ts`:
  `it("uploads the new file and updates the row before removing the old file")`;
  `it("keeps the old file and removes the new one when the row update fails")`;
  `it("removes the new file and fails when the update changes no row")` (`BookmarkNotChangedError`);
  `it("deletes the row before the file and reports a storage failure")`;
  `it("removes the uploaded file when the insert fails")`;
  `it("scopes update and delete by id and user id and fails on zero affected rows")` (`.eq("id", …)` and `.eq("user_id", …)` both recorded; `.select("id")` returning `[]` → `BookmarkNotChangedError`);
  `it("uploads with the file's content type and without overwriting")` (`upload(path, file, { contentType: file.type, upsert: false })`, path from `buildMediaFileName(title, ext)`).
  `realtimeBookmarks.test.ts`: `it("ignores inserted and updated rows owned by another user")`; `it("replaces a matching optimistic row instead of adding a duplicate")` (today's `opt-` + title + url rule); `it("adds a new row of the user at the top")`; `it("removes a deleted id and ignores unknown ids")` (same array reference when unknown).
- [ ] **Step 2:** Run: they fail. **Step 3: Mutations and realtime.** Implement to the tests. Storage paths only through `getMediaPathFromUrl`/`buildMediaFileName` (no prefix literal left: `git grep -n "storage/v1/object/public/media" -- components lib app` only in `lib/mediaStorage.ts`).
- [ ] **Step 4: Hook.** `useBookmarks` owns `bookmarks`, `isLoading`, `loadError`, the optimistic flow and the Realtime channel: fetch `.select("id,user_id,title,url,description,domain,category,priority,media_url,tags,is_archived,created_at,updated_at").eq("user_id", user.id).order("created_at", { ascending: false })`; an error sets `loadError` (and logs), never leaves `isLoading` true; `reload()` retries. Channel name `bookmarks-realtime-${user.id}` with `filter: \`user_id=eq.${user.id}\``, handler `applyRealtimeChange`, **no `console.log`**. Optimistic create keeps today's `opt-<timestamp>` id and blob preview; revoke the blob URL when the row is replaced or rolled back (V-077). Edit sets the final `media_url` in state on success (V-078). Archive, unarchive and delete roll back from the saved copy of that one row on failure, without `fetchBookmarks()` and without the loader (V-040); every `{ error }` is read and every call is inside `try`. Priority "Auto" → `priorityFromImportance(runIX(url ?? "", title).importance)`; category from `categoryFor`. `isPendingId(id)` is `id.startsWith("opt-")`. Messages: today's success/failure copy, plus `That bookmark could not be changed. Refresh and try again.` for `BookmarkNotChangedError`.
- [ ] **Step 5: Container.** Uses `useBookmarks(user)` and `useToast()` (Task 10) and renders `<Toast>` from it. Before closing the add modal or saving an edit it calls `validateBookmarkSubmission(values, file, { existingMedia })` (Task 9): failure → toast the message and keep the modal open; success → close and run the mutation as today, toasting its result. Filtering and sorting through `filterBookmarks`/`sortBookmarks` inside `useMemo`. View and sort preferences: read with `isViewMode`/`isSortMode`/`parseStoredViewMode` (invalid stored values fall back to defaults); `updateUser` results are checked and a failure is logged. Delete the container's writes of `vaultix-default-theme` and its `setTheme(meta.theme_preference)` (the dashboard layout already syncs the theme). Load error UI: `Couldn't load your bookmarks.` and a `Try again` button calling `reload()`, styled with the existing muted text and purple button classes. Stable handlers (`useCallback`) for the card props; the inline `onEdit` lambda goes. `mode` prop typed `BookmarkMode`.
- [ ] **Step 6:** `npx vitest run lib/bookmarkMutations.test.ts lib/realtimeBookmarks.test.ts` → pass. Swap "update row" and "remove old file", see the first test fail, restore. `npx eslint components/BookmarkContainer.tsx lib/useBookmarks.ts lib/bookmarkMutations.ts lib/realtimeBookmarks.ts`; `npx tsc --noEmit`. Commit 21.

## Task 22: Modals, toolbar and sub-filters

**Dispatch:** builder `vaultix-implementer` / `sonnet` / `high`; reviewer `code-reviewer` / `sonnet` / `high`.
**Carries:** V-043, V-072, V-032 (All button), V-073 (P19), V-079, V-052 (view/sort unions).
**Files:** Modify `components/bookmarks/BookmarkToolbar.tsx`, `BookmarkSubFilters.tsx`, `BookmarkFormModal.tsx`, `DeleteConfirmModal.tsx`.

**Interfaces:** props exactly as Task 6, except `sortBy`/`viewMode` are typed `SortMode`/`ViewMode` and `categoryFilter`/`onCategoryChange` use `CategoryFilter` (Task 9); the modal imports `BookmarkFormValues` from `lib/bookmarkInput.ts` and drops its local copy (same shape). The container compiles unchanged. Consumes `useDialog` (Task 10).

- [ ] **Step 1: Modals.** `role="dialog"`, `aria-modal="true"`, `aria-labelledby` its heading; `useDialog(true, onClose)` (Esc closes, focus in and back). Form modal: a real `<form onSubmit>` (Enter submits; the submit button is `type="submit"`); every `<label htmlFor>` matches an input `id`; the ✕ gets `aria-label="Close"`. In `mode === "edit"`: heading `Edit Bookmark` and the line `Update the details of this bookmark.`; add mode keeps today's copy. The priority `<select>` always has a matching option (`"Auto"` when the bookmark has none). Delete modal: `aria-labelledby` and the confirm button focused first.
- [ ] **Step 2: Toolbar.** Remove `e.stopPropagation()` from the menu buttons; close menus on `pointerdown` outside their refs; opening one menu closes the other. `aria-expanded` and `aria-haspopup="menu"` on Sort and View; `aria-label="Search bookmarks"` on the search input; `aria-label` on the theme toggle (`Switch to light theme` / `Switch to dark theme`). Greeting: `full_name || name || <email local part> || "there"` (P19).
- [ ] **Step 3: Sub-filters.** Category buttons `All`, `URL`, `Media` (P11), same button style; star buttons get `aria-label` `Show <n>-star bookmarks` and `aria-pressed`.
- [ ] **Step 4:** `npx eslint components/bookmarks`; `npx tsc --noEmit`. Commit 22. B2: Esc, Enter, focus return, Sort then View, All/URL/Media with a `Media+URL` row, at 390 px in both themes.

## Task 23: Card media resolution

**Dispatch:** builder `vaultix-implementer` / `sonnet` / `high`; reviewer `code-reviewer` / `sonnet` / `high`.
**Carries:** V-010, V-037 (render), V-038 (card hostname), V-076, V-094 (card date), V-041 (lazy images), V-033 (prop), V-052 (card casts), P9, P18.
**Files:** Modify `components/BookmarkCard.tsx`, `components/bookmark-card/*`. Create `components/bookmark-card/MediaThumb.tsx`.

**Interfaces:** `BookmarkCard` gains `isPending?: boolean` (default false): every action button is `disabled` and `aria-disabled` while true (Task 28 passes it). `MediaThumb` default export, props `{ bookmark: Bookmark; mediaKind: MediaKind | null; variant: "card" | "list" | "moodboard"; onOpen(): void }`. Consumes `getMediaKind`, `isDirectVideoUrl`, `getVideoThumbnailUrl`, `safeHttpUrl`, `normaliseHttpUrl`, `getHostname` (Task 8), `formatShortDate` (Task 9).

- [ ] **Step 1:** Media kind comes from `getMediaKind(bookmark.media_url)` (`pdf` → PDF preview, `video` → video preview, `image`/`other` → image), plus `isDirectVideoUrl(url)` for a link to a video file. Title and category keywords no longer decide anything.
- [ ] **Step 2:** The theatre and "View Media" open `media_url` when present (else a direct video link); the card's link action opens the URL when present, else `media_url`. Every `src` and `href` built from bookmark data goes through `safeHttpUrl` (a `null` result renders the placeholder or no link); scheme-less legacy URLs go through `normaliseHttpUrl` first. No `sandbox` (P9).
- [ ] **Step 3:** Thumbnail for a link without a file: `getVideoThumbnailUrl(url, useFallbackThumb)` (P18); click still opens the link. Domain label and favicon host from `getHostname`.
- [ ] **Step 4:** One `MediaThumb` replaces the three copies of the image/video/PDF/placeholder ladder and the repeated `onError` handler; moodboard shows one set of actions on hover (the duplicate top-right set goes). `<img>` gets `loading="lazy"` and `decoding="async"`; iframes `loading="lazy"` and a `title`. Dates via `formatShortDate`. No `as string` casts.
- [ ] **Step 5:** `npx eslint components/BookmarkCard.tsx components/bookmark-card`; `npx tsc --noEmit`. Commit 23. B2: uploaded PDF "Q3 Report", video, image, YouTube link, link plus file, in all four views, 390 px and both themes.

## Task 24: Analytics

**Dispatch:** builder `vaultix-implementer` / `sonnet` / `high`; reviewer `code-reviewer` / `sonnet` / `high`.
**Carries:** V-042, V-091, V-092, V-093 (constant, P17), V-095 (charts), V-099 (null dates), V-102 (analytics channel), V-061 (analytics), V-052 (analytics and chart), V-054, V-094.
**Files:** Modify `app/dashboard/analytics/page.tsx`, `components/AnalyticsChart.tsx`. Create `lib/analyticsWindow.ts`, `lib/analyticsWindow.test.ts`.

**Interfaces:**
```ts
export const HIGH_PRIORITY = 3
export type AnalyticsRow = { created_at: string | null; priority: number | null; category: string | null; is_archived: boolean | null }
export type AnalyticsSummary = { growth: { name: string; count: number }[]; distribution: { name: string; value: number }[];
  stats: { total: number; priority: number; recent: number }; windowLabel: string }
export function buildAnalytics(rows: AnalyticsRow[], now: Date): AnalyticsSummary
```

- [ ] **Step 1: Failing tests:** `it("starts the window at local midnight so a bookmark from early on the first day counts")` (`now` = 25 Nov 2026 15:00 local, 7-day window → start 19 Nov 00:00; a row at 19 Nov 01:00 is in `recent` and the first bucket); `it("ignores rows without a date for the window and the buckets but counts them in the total")`; `it("picks Last 30 days when the oldest bookmark is 10 days old")`; `it("counts priority 3 as high priority")`; `it("counts archived bookmarks in the total")` (P17); `it("puts rows without a category under Uncategorized")`. Bucket labels via `formatDayLabel`.
- [ ] **Step 2:** Run: fails. **Step 3:** Move today's computation into `buildAnalytics` with `windowStart.setHours(0, 0, 0, 0)` and null-date skipping.
- [ ] **Step 4: Page.** One effect: `getUser` (Task 28 replaces it with the context), fetch `.select("created_at,priority,category,is_archived").eq("user_id", user.id)`, `buildAnalytics(rows, new Date())`. Channel `analytics-sync-${user.id}` with `filter: \`user_id=eq.${user.id}\``; its refetch is debounced 500 ms and the timer cleared on unmount. PDF: `toPng(…, { filter: node => node !== reportButtonRef.current })`; when the image is taller than one A4 page, add pages (same image, negative `y` offset per page); a failure shows `Couldn't create the report. Please try again.` through `useToast()`. Charts through `next/dynamic` (`ssr: false`) with a placeholder of the chart's current height. Typed chart and tooltip props (no `any`). Remove the unused imports and the stale comment (V-061).
- [ ] **Step 5:** `npx vitest run lib/analyticsWindow.test.ts` → pass; drop `setHours`, see the midnight test fail, restore. `npx eslint app/dashboard/analytics components/AnalyticsChart.tsx lib/analyticsWindow.ts` (the two `exhaustive-deps` warnings gone); `npx tsc --noEmit`. Commit 24. B2: one bookmarks request on open; report at 1440 and 390 px, both themes.

## Task 25: LandingFeatures purity

**Dispatch:** builder `vaultix-implementer` / `sonnet` / `medium`; reviewer `code-reviewer` / `sonnet` / `medium`.
**Carries:** V-050 (random values, memo), V-052 and V-067 (LandingFeatures `any` and `!`), V-062 (undefined classes `animate-in`, `shadow-glow`, `shadow-pulse`, which never applied).
**Files:** Modify `components/LandingFeatures.tsx`.

- [ ] **Step 1:** In `UniversalVaultVisual` and `NeuralCubeVisualizer`, compute the random values once (`useState(() => …)` initialiser) so re-renders keep the same keyframes. Export `memo(LandingFeatures)`. Type the `HybridRefinedSection`/`BentoCard` props (no `any`), remove the `!`.
- [ ] **Step 2:** Remove the three undefined class names (grep shows no definition in `app/globals.css`), so nothing visible changes.
- [ ] **Step 3:** `npx eslint components/LandingFeatures.tsx` → 0 `react-hooks/purity` errors; `npx tsc --noEmit`. Commit 25. B2 landing scroll at both widths: no jump when the page re-renders.

**Wave 2 check:** the wave commands; route table shows `/` and `/auth` static; then Gate B step 2 and **B2**.

---

# Wave 3

## Task 26: Landing hero

**Dispatch:** builder `vaultix-implementer` / `sonnet` / `high`; reviewer `code-reviewer` / `sonnet` / `high`.
**Carries:** V-012 (code part), V-081, V-084, V-045 (landing), V-095 (features section), V-050 (stable callback), V-052 and V-067 (`app/page.tsx` `any`), V-087 (`import { default as … }`).
**Files:** Modify `app/page.tsx`.

- [ ] **Step 1: One video.** `const isDesktop = useMediaQuery("(min-width: 768px)")` (Task 10). Only the active layout's `<video>` gets its `<source src="/ex2.mp4">`; the other renders without a source. The interaction handler unmutes and plays only the active video. Both `onCanPlay` handlers call one `onVideoReady` that sets `isVideoLoaded`. Remove `videoKey`.
- [ ] **Step 2: Cleanup.** Close the `AudioContext` in the effect cleanup; keep the notice timer in a ref and clear it; the `rAF` loop reads `isDesktop` from a ref (no `innerWidth` per frame) and stops once the active video has ended; `touchstart` with `{ passive: true }`, and a ref so a touch followed by its click runs the handler once; a `cancelled` flag guards the session check's async continuation; a `WeakMap<HTMLVideoElement, true>` replaces the `__audioConnected` expando. One `LoadingLogo` (delete the inline copy inside `<main>`).
- [ ] **Step 3: Accessibility and splitting.** Exactly one `<h1>` in the accessibility tree at each width with no visual change (an `sr-only` heading for desktop if needed); the notice toast gets `role="status"`; wrap the page in Framer's `<MotionConfig reducedMotion="user">`; `handleOpenVault` in `useCallback`; `LandingFeatures` through `next/dynamic` with a placeholder of the same minimum height.
- [ ] **Step 4:** `npx eslint app/page.tsx`; `npx tsc --noEmit`. Commit 26. B3: one `/ex2.mp4` request at 1440 and at 390; after a click only the visible video is unmuted; the CTA appears.

## Task 27: Card accessibility and one resize listener

**Dispatch:** builder `vaultix-implementer` / `sonnet` / `high`; reviewer `code-reviewer` / `sonnet` / `high`.
**Carries:** V-044, V-041 (listener, `whileInView`).
**Files:** Modify `components/BookmarkCard.tsx`, `components/bookmark-card/*`.

- [ ] **Step 1:** Replace the per-card `resize` listener with `useMediaQuery("(max-width: 767px)")`. `whileInView` gets `viewport={{ once: true }}`.
- [ ] **Step 2:** Actions: `opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100` (mobile keeps always-visible actions). Clickable `<div>`s become `<button type="button">` or `<a>` with reset styles (no visual change). `aria-label`s: `Edit bookmark`, `Archive bookmark`, `Restore bookmark`, `Delete bookmark`, `Close viewer`, `Open link`. The theatre overlay: `role="dialog"`, `aria-modal="true"`, `useDialog`. Favicons and decorative logos `alt=""`; media thumbnails `alt={bookmark.title}`.
- [ ] **Step 3:** `npx eslint components/BookmarkCard.tsx components/bookmark-card`; `npx tsc --noEmit`. Commit 27. B3: Tab through cards; 820×1180 shows actions; 390 px unchanged.

## Task 28: Read the verified user from the layout; lock pending cards

**Dispatch:** builder `vaultix-implementer` / `sonnet` / `high`; reviewer `code-reviewer` / `sonnet` / `high`.
**Carries:** V-057 (one `getUser` per load), V-033 (wiring).
**Files:** Modify `components/BookmarkContainer.tsx`, `lib/useBookmarks.ts`, `app/dashboard/account/page.tsx`, `app/dashboard/analytics/page.tsx`.

- [ ] **Step 1:** The container, the account page and the analytics page read the user with `useDashboardUser()` (Task 17) and no longer call `supabase.auth.getUser()` or carry their own deleted-account recovery (the layout does it). `useBookmarks(user: User)` takes a non-null user.
- [ ] **Step 2:** The container passes `isPending={isPendingId(b.id)}` to each `BookmarkCard`.
- [ ] **Step 3:** `git grep -n "auth.getUser(" -- components app/dashboard` prints nothing (the layout validates through `resolveValidatedSession` in `lib/authSession.ts`). `npx eslint` on the four files; `npx tsc --noEmit`. Commit 28. B3: one `auth/v1/user` request per dashboard load; create then archive at once → archive disabled until saved.

**Wave 3 check:** the wave commands; then **B3**.

---

# Wave 4

**Starts only after Gate A** (the orchestrator saves the export as `docs/superpowers/audit/schema.json` and gives each lane the parts it names). Every file: header comment (purpose, V-IDs, "apply by hand in the Supabase SQL editor; idempotent; never destructive; written <date> against the export of <date>"), `begin; … commit;` where Postgres allows, `raise notice` lines that tell the owner what was done or skipped, and **no** real URL, secret or email. Lanes never run SQL. Each task's report ends with the exact Gate C verification query for its file and the result the owner should see.

## Task 29: Bookmarks RLS (only if Gate A shows it loose)

**Dispatch:** builder `vaultix-implementer` / `opus` / `medium`; reviewer `code-reviewer` / `opus` / `medium`.
**Carries:** V-039 and V-102 (Critical in this branch), V-097 (INSERT check), V-103 (policy form).
**Files:** Create `supabase/migrations/20261125_01_bookmarks_rls.sql`.
**Runs:** at the first wave boundary after Gate A, as its own lane, ahead of every other task; then the run stops at Gate C1.

- [ ] **Step 1:** From `schema.json`: `relrowsecurity` and every `bookmarks` policy (name, permissive, roles, cmd, qual, with_check). List in the report which commands are missing or loose (a permissive policy whose condition is not `auth.uid() = user_id` in either form).
- [ ] **Step 2:** Write the file: `alter table public.bookmarks enable row level security;` then, in one `do $$ … $$` block, create each of `bookmarks_select_own` (`for select to authenticated using ((select auth.uid()) = user_id)`), `bookmarks_insert_own` (`with check (…)`), `bookmarks_update_own` (`using (…) with check (…)`), `bookmarks_delete_own` (`using (…)`) only if no policy of that name exists. Then `drop policy if exists "<name>" on public.bookmarks;` **only** for the loose policies named in Step 1, each with a comment quoting its old condition. Nothing else.
- [ ] **Step 3:** Commit 29. Gate C1 verification as in the Gate C table.

## Task 30: Foreign keys with cascade

**Dispatch:** builder `vaultix-implementer` / `opus` / `medium`; reviewer `code-reviewer` / `opus` / `medium`.
**Carries:** V-096, V-097, V-020 (rows), P4, P5.
**Files:** Create `supabase/migrations/20261125_02_user_foreign_keys.sql`.

- [ ] **Step 1:** From `schema.json`: the current FK on `complaints.user_id` (its name and rule), any FK on `bookmarks.user_id`, `bookmarks_null_user`, `bookmarks_orphan_user`. Put the counts in the report.
- [ ] **Step 2:** Write the file (the algorithm is fixed; names from Step 1):
```sql
-- complaints.user_id: NO ACTION -> ON DELETE CASCADE (V-096, P4). Replaced in one transaction; existing rows already satisfy it.
do $$
declare v_old text;
begin
  select conname into v_old from pg_constraint
   where conrelid = 'public.complaints'::regclass and contype = 'f'
     and confrelid = 'auth.users'::regclass and confdeltype <> 'c';
  if v_old is not null then
    execute format('alter table public.complaints drop constraint %I', v_old);
    alter table public.complaints add constraint complaints_user_id_fkey
      foreign key (user_id) references auth.users(id) on delete cascade not valid;
    alter table public.complaints validate constraint complaints_user_id_fkey;
  else
    raise notice 'complaints.user_id already cascades: nothing to do';
  end if;
end $$;

-- bookmarks.user_id: FK with cascade, owner default (V-097, P5). Validated / NOT NULL only when no row breaks it.
do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.bookmarks'::regclass and conname = 'bookmarks_user_id_fkey') then
    alter table public.bookmarks add constraint bookmarks_user_id_fkey
      foreign key (user_id) references auth.users(id) on delete cascade not valid;
  end if;
  alter table public.bookmarks alter column user_id set default auth.uid();
  if exists (select 1 from public.bookmarks b where b.user_id is not null
             and not exists (select 1 from auth.users u where u.id = b.user_id)) then
    raise notice 'bookmarks has rows whose owner no longer exists: FK left NOT VALID (new rows are checked); ask the owner';
  else
    alter table public.bookmarks validate constraint bookmarks_user_id_fkey;
  end if;
  if exists (select 1 from public.bookmarks where user_id is null) then
    raise notice 'bookmarks has rows with no owner: user_id left nullable; ask the owner';
  else
    alter table public.bookmarks alter column user_id set not null;
  end if;
end $$;
```
- [ ] **Step 3:** Re-read: no `delete`, no `truncate`, no `drop` other than the replaced FK; running it twice changes nothing. Commit 30. If Step 1 found orphans or nulls, add a Run-log entry: the owner decides about those rows later (never this run).

## Task 31: Webhook secret and URL from Vault; working admin deletion

**Dispatch:** builder `vaultix-implementer` / `opus` / `medium`; reviewer `code-reviewer` / `opus` / `medium`.
**Carries:** D1, D2, V-001 (live), V-006, V-098, V-019 (URL), V-020 (media), V-063, P3.
**Files:** Create `supabase/migrations/20261125_03_account_deleted_webhook_vault.sql`, `app/api/auth/account-deleted/route.test.ts`. Modify `app/api/auth/account-deleted/route.ts`.

**Interfaces:** webhook body `{ userId?: string (uuid); email: string; fullName?: string; name?: string; mediaPaths?: string[] }`. Consumes `secretsMatch`, `readJsonObject`, `isUuid`, `jsonError`, `requireEnv`, `getSupabaseAdmin` (Task 5), `MEDIA_BUCKET` (Task 9), `sendAccountDeletedEmail`.

- [ ] **Step 1: The migration** (body fixed here because it is a security-definer trigger on `auth.users`; the prefix `/storage/v1/object/public/media/` is 32 characters):
```sql
create extension if not exists pg_net with schema extensions;

create or replace function public.notify_vaultix_account_deleted()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_url text; v_secret text; v_paths jsonb;
begin
  if old.email is null then return old; end if;
  if coalesce(old.raw_app_meta_data ->> 'skip_account_deleted_email_webhook', 'false') = 'true' then return old; end if;
  begin
    select decrypted_secret into v_url from vault.decrypted_secrets where name = 'vaultix_account_deleted_webhook_url';
    select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'vaultix_account_deleted_webhook_secret';
    if v_url is null or v_secret is null then
      raise warning 'vaultix: account-deleted webhook is not configured in Vault; no email sent';
      return old;
    end if;
    select coalesce(jsonb_agg(substring(b.media_url from position('/storage/v1/object/public/media/' in b.media_url) + 32)), '[]'::jsonb)
      into v_paths
      from public.bookmarks b
     where b.user_id = old.id and b.media_url like '%/storage/v1/object/public/media/%';
    perform net.http_post(
      url := v_url,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-vaultix-webhook-secret', v_secret),
      body := jsonb_build_object(
        'userId', old.id, 'email', old.email,
        'fullName', coalesce(old.raw_user_meta_data ->> 'full_name', old.raw_user_meta_data ->> 'name', split_part(old.email, '@', 1), 'Customer'),
        'mediaPaths', v_paths));
  exception when others then
    raise warning 'vaultix: account-deleted webhook failed: %', sqlerrm;
  end;
  return old;
end $$;

-- BEFORE DELETE so the user's bookmarks (and their media paths) still exist when this runs (P3).
-- Same-transaction replace of this project's own trigger; nothing else depends on it.
drop trigger if exists vaultix_account_deleted_email_trigger on auth.users;
create trigger vaultix_account_deleted_email_trigger
  before delete on auth.users
  for each row execute function public.notify_vaultix_account_deleted();
```
  The file states in its header: apply **after** `20261125_02_user_foreign_keys.sql` and after Gate 0 created both Vault secrets; the URL and secret live only in Vault (D1, D2); a domain change is `vault.update_secret` on `vaultix_account_deleted_webhook_url`.
- [ ] **Step 2: Failing route tests** (mock `@/lib/server/supabaseAdmin` with a fake storage, `@/lib/accountEmails`; `vi.stubEnv("ACCOUNT_DELETE_WEBHOOK_SECRET", "test-secret")`):
  `it("rejects a wrong secret with 401")`;
  `it("refuses a body that is not an object or has no valid email with 400")` (`null`, `{"email":5}`, `{"email":"no-at-sign"}`);
  `it("refuses media paths that are not plain object names")` (`"../x"`, `"a/b/c"`, `"x?y"`, an array of 1001 → 400; nothing removed, no mail);
  `it("deletes the listed media and sends the deletion email after a valid secret")` (paths removed in chunks of at most 100; mail with `fullName`);
  `it("still sends the email when removing media fails")`.
- [ ] **Step 3: Route.** `secretsMatch(req.headers.get("x-vaultix-webhook-secret"), requireEnv(…))` (missing env → 500 as today); `readJsonObject` → validate: `email` a string ≤ 320 characters containing `@`; `fullName`/`name` strings ≤ 200 if present; `userId` a UUID if present; `mediaPaths` absent or an array of ≤ 1000 strings, each matching `^[A-Za-z0-9._-]{1,200}(/[A-Za-z0-9._-]{1,200})?$` and not containing `..`; any failure → 400 `Invalid request body.`. Then remove the paths from `MEDIA_BUCKET` in chunks of 100 (errors logged), then send the mail as today (lock kept, best effort).
- [ ] **Step 4:** `npx vitest run app/api/auth/account-deleted` → pass; loosen the path pattern to `.+`, see the path test fail, restore. `git grep -n "vercel.app\|x-vaultix-webhook-secret'," -- supabase` shows no literal host and no header value. Commit 31. Gate C3, then Gate E step 4.

## Task 32: Constraints, indexes, search path and complaints hardening

**Dispatch:** builder `vaultix-implementer` / `opus` / `medium`; reviewer `code-reviewer` / `opus` / `medium`.
**Carries:** V-099, V-101, V-103, V-018 (DB), V-100 (P6), V-036 (only if Gate A shows loose Storage policies), P5.
**Files:** Create `supabase/migrations/20261125_04_bookmarks_complaints_hardening.sql`.

- [ ] **Step 1:** From `schema.json`: `column_defaults_bookmarks`, `bookmarks_null_created_at`, priority and category counts, existing indexes, constraints, the body and config of `update_updated_at`, the `bookmarks` policy texts, the `storage.objects` policies for `media`. Report each fact the file depends on.
- [ ] **Step 2:** Write the file, each part in its own `do $$` block where it needs a condition:
  1. `bookmarks.created_at`: `set default now()` if it has no default; fill nulls with `coalesce(updated_at, now())`; then `set not null`.
  2. `bookmarks_priority_range check (priority between 1 and 3) not valid`, validated if no row breaks it; `bookmarks_title_not_blank check (length(btrim(title)) > 0) not valid`, validated if none. Both only if absent.
  3. `complaints`: `complaints_subject_length check (char_length(subject) <= 200) not valid` and `complaints_body_length check (char_length(body) <= 5000) not valid`, validated if none break them; `alter column created_at set default now()`; `revoke insert on public.complaints from anon, authenticated; grant insert (user_id, subject, body) on public.complaints to authenticated;` (the RLS INSERT policy stays; the app now inserts server-side, P7; header note: apply after the deploy).
  4. `alter function public.update_updated_at() set search_path = '';` only if Step 1 shows its body uses nothing but `pg_catalog` functions (else `set search_path = pg_catalog, public` and say why).
  5. `create index if not exists bookmarks_user_id_created_at_idx on public.bookmarks (user_id, created_at desc);` and `create index if not exists complaints_user_id_idx on public.complaints (user_id);` unless Step 1 shows an equivalent index.
  6. Existing `bookmarks` policies written as `auth.uid() = user_id` (not changed by Task 29): `alter policy … using ((select auth.uid()) = user_id)` (and `with check` where present), same meaning.
  7. `comment on column public.bookmarks.visit_count is 'Unused by the app (audit V-100, 25 Nov 2026). Kept on purpose: never drop without the owner.';` (P6).
  8. Only if Step 1 found a `media` UPDATE or DELETE policy with no owner check: owner-scoped replacements `using (bucket_id = 'media' and owner_id = (select auth.uid())::text)`, replacing only the named loose policies. Otherwise a comment that none were needed.
- [ ] **Step 3:** Re-read: no `drop` of a table, column, function or trigger; no `delete`; the only data write is part 1's null fill. Commit 32. Gate C4 after the deploy.

**Wave 4 check:** `npm test` and `npx tsc --noEmit` (Task 31's route); the orchestrator reads all four files once more for literals: `git grep -n "vercel.app\|@gmail\|@example" -- supabase` (nothing but the documented placeholder comments, if any).

---

# Wave 5

## Task 33: Types and lint to zero

**Dispatch:** builder `vaultix-implementer` / `sonnet` / `high`; reviewer `code-reviewer` / `sonnet` / `high`.
**Carries:** V-068, V-051, V-052 (remaining), V-062 (`ImportanceLevel`), V-080 (`mode` union and route pages), V-087 (needless `"use client"`, relative import, `tsconfig.json` `baseUrl` and `allowJs`).
**Files:** Modify `types/bookmark.ts`, `app/dashboard/page.tsx`, `app/dashboard/archived/page.tsx`, `app/dashboard/categories/page.tsx`, `app/dashboard/priority/page.tsx`, `tsconfig.json`, and any file still failing `npm run lint` or `tsc` (this task runs alone with Task 34, which edits only docs).

**Interfaces:**
```ts
export interface Bookmark {
  id: string
  user_id: string            // nullable in the table until 20261125_02 validates; RLS only returns the caller's own rows
  title: string
  url: string | null
  description: string | null
  domain: string | null
  category: string | null
  priority: number | null    // CHECK 1..3 after 20261125_04
  media_url: string | null
  tags: string[] | null
  is_archived: boolean | null
  created_at: string | null
  updated_at: string | null
  visit_count: number | null // unused by the app, kept (V-100)
}
```
- [ ] **Step 1:** Write the type above; delete `ImportanceLevel` (grep: no user after Task 12). Fix every consumer `tsc` now flags with `?? ""`, `?? false` or a guard (no `!`, no new `as`).
- [ ] **Step 2:** Route pages: no `"use client"` (they only render the container), `@/` imports, literal `mode` values typed by `BookmarkMode`.
- [ ] **Step 3:** `tsconfig.json`: drop `"baseUrl"` (the `paths` entry works without it) and `"allowJs"` (`git ls-files "*.js" "*.jsx"` is empty). Keep everything else.
- [ ] **Step 4:** `npm run lint` → exit 0 with **0 problems**; `npx tsc --noEmit` → exit 0; `npm test` → all pass. Commit 33. B-final covers the dashboard pages.

## Task 34: Docs (commit last)

**Dispatch:** builder `vaultix-implementer` / `sonnet` / `medium`; reviewer `code-reviewer` / `sonnet` / `high`.
**Carries:** V-065, V-058 (record), V-104 (record), V-069 (recorded, not changed), D2 (domain-change checklist).
**Files:** Modify `README.md`, `supabase/README.md`. Create `supabase/migrations/20260101_baseline_live_schema.sql`. Also modify (never staged; the owner commits `docs/superpowers/` when they decide): `docs/superpowers/PROJECT_OVERVIEW.md`, this plan's Status line and Run log. Local only, never committed: `CLAUDE.md`, `.claude/GOTCHAS.md`.

- [ ] **Step 1: `supabase/README.md`** (rewrite): what each migration does and the apply order (Gate C table, without verification secrets); the Vault setup steps (Gate 0 steps 1-5, no values); that Supabase cannot call `localhost`; the Auth URL configuration as recorded (Site URL and the four exact redirect entries; PKCE needs no new entry, P1); the PostgREST max-rows value from Gate A; **the domain-change checklist (D2):** Supabase Site URL, both redirect entries per host, `vault.update_secret` on `vaultix_account_deleted_webhook_url`, Vercel domains; no code change.
- [ ] **Step 2: baseline** `20260101_baseline_live_schema.sql`: tables, columns, defaults, constraints, indexes, RLS state and policies, the `media` bucket row, as in `schema.json` (taking Gate C's files into account only as comments), written with `create … if not exists` / guarded `do` blocks so running it on the live project changes nothing. Header: "documentation of the live schema exported on <date>; do not run on production; no secret". The notify function is described in a comment only (its body is Task 31's file).
- [ ] **Step 3: `README.md`:** the `supabase/` line (46) says what is really there; add `npm test` to the commands; list `FEEDBACK_TO_EMAIL` with the other env vars (no values); no personal email address.
- [ ] **Step 4: local docs (not committed):** `CLAUDE.md` (Stack without `html2canvas`; "There is no test suite" → the Vitest commands; Commands table gains `npm test`); `.claude/GOTCHAS.md` (the "no test script" entry goes; any gotcha the run logged); `PROJECT_OVERVIEW.md` §6-§7 (PKCE, local sign-out, feedback route, deletion order, admin deletion via Vault and `BEFORE DELETE`).
- [ ] **Step 5:** `git grep -n "@gmail.com" -- README.md supabase` prints nothing; no secret value anywhere. Commit 34 **after** Task 33 and after any Task 35 commits except the simplify and review-fix commits (the orchestrator re-commits docs last if a later commit made a line false).

---

# Wave 6

## Task 35: Verify, browser, security, simplify, final review (orchestrator)

**Dispatch:** orchestrator; security `security-auditor` / `opus` / `medium` (read-only); final review `code-reviewer` / `opus` / `medium`; fixer `vaultix-implementer` / `sonnet` / `high`; re-review `code-reviewer` / `opus` / `medium`.

- [ ] **Step 1:** One at a time, results in the Run log: `npm run lint` (exit 0, 0 problems), `npx tsc --noEmit` (exit 0), `npm test` (all pass; list the count per file), `npm run build` (exit 0; route table: `/` and `/auth` static), `npm audit --omit=dev` and `npm audit` compared with Task 0's numbers (`resend`'s moderates may remain, D8).
- [ ] **Step 2:** Browser **B-final**: B0 in full, screen by screen against `ui-baseline/B0/`; every difference must appear in "Visible changes", anything else goes back to the owning task.
- [ ] **Step 3: Security pass.** `security-auditor` / `opus` / `medium`, read-only, on `git diff 177433b...HEAD -- . ':!supabase/migrations/20260401_send_deleted_account_email.sql'` (read that file's current text with Read instead, so the dead secret is never printed). Checklist: every `app/api/**` route verifies its caller (Bearer via `getUserFromBearer`, or the webhook secret via `secretsMatch`) and uses the verified id; no body field decides `user_id`, `user_email` or a recipient; every user value in email HTML is escaped and subjects have no CR/LF; no raw Supabase error reaches a client; `git grep -n "SERVICE_ROLE\|GMAIL_\|WEBHOOK_SECRET\|FEEDBACK_TO_EMAIL"` only in server files; no secret, real URL or email in `supabase/` or tests; storage paths validated before removal; uploads validated (type, size, name); every `src`/`href` from bookmark data goes through `safeHttpUrl`; the Realtime channels filter by `user_id`; the migrations never weaken RLS and the trigger function has `search_path = ''` and an exception handler; PKCE on; sign-out local. Each confirmed finding gets a failing test first (where testable), then the fix by `vaultix-implementer` / `sonnet` / `high`.
- [ ] **Step 4: Simplify.** Run the `simplify` skill on the branch diff; commit its changes alone as `refactor(<scope>): simplify <what>`; re-run Step 1's lint, tsc and tests.
- [ ] **Step 5: Final review.** `code-reviewer` / `opus` / `medium` gets: this plan's Review Focus and Global Constraints, the "Visible changes" table, the diff **without tests** (`git diff 177433b...HEAD -- app components lib types supabase next.config.ts package.json ':!*.test.ts' ':!lib/email/__fixtures__' ':!supabase/migrations/20260401_send_deleted_account_email.sql'`), and these instructions: correctness only; grep every caller of each changed or removed signature (`startGoogleSignIn`, `signOutGracefully`, `isDeletedAccountError`, `recoverFromAuthError`, `resolveValidatedSession`, `useTheme` without `resetThemeToDefault`, `runIX` without `category`, `sendAccountDeletedEmail`, `getMailTransporter`, `Toast` without its timer, `BookmarkCard` props, `useBookmarks`, `useDashboardUser`, the `/api/send-email` body, `MEDIA_PUBLIC_PREFIX`, the deleted files `CategoryFilter`, `SearchBar`, `ChromaKeyVideo`, `ImportanceBadge`, `tailwind.config.ts`, `app/icon.png`); read slowly the files several tasks touched (`components/BookmarkContainer.tsx` 6/21/28, `components/BookmarkCard.tsx` 7/23/27, `app/page.tsx` 16/26, `app/layout.tsx` 11/16, `app/dashboard/account/page.tsx` 18/28, `app/dashboard/analytics/page.tsx` 24/28, `lib/useBookmarks.ts` 21/28, the five routes 5 then 18/19/20/31). Confirmed findings → `vaultix-implementer` / `sonnet` / `high` (one commit `fix(<scope>): review fixes for the final review`), then re-review of the fixes by `code-reviewer` / `opus` / `medium`. **Loop until clean, at most 3 rounds**; after round 3, stop and list what is left.
- [ ] **Step 6:** Commit Task 34's docs last if they are not already the last commit (re-check any line a later commit made false). `git log --oneline 177433b..HEAD` matches "Commits" plus any review-fix and simplify commits; `git status --short` is clean apart from gitignored files and the uncommitted `docs/superpowers/` (owner commits it when they decide).
- [ ] **Step 7: Report** (per `.claude/commands/run-plan.md`): per task shipped / escalated / stopped; every check command with its result line; browser results point by point; security and simplify passes; final-review findings fixed and left; gotchas added (local); every Run-log entry with what it costs if wrong; **owner actions still open** (Gates B, C, D, E, F, with exact steps). Then the PR text, title first, in **one fenced block**, no attribution:

```
v1.9: Codebase cleanup: security, data integrity, accessibility and lint

**What**
Hardens every API route (auth on feedback, escaped email HTML, constant-time webhook secret, no raw errors), switches Google sign-in to PKCE and makes sign-out device-local, fixes media and bookmark data-loss paths, makes dark mode follow the app theme, and fixes stuck loaders, the category filter and keyboard access. Adds a small Vitest suite and brings lint to zero.

**Why**
Audit V-001 to V-104 and owner decisions D1-D8 (docs/superpowers/audit/AUDIT.md, DECISIONS.md).

**How it was tested**
- npm test: <n> files, <n> tests passed. Lint 0 problems, tsc clean, build passes (/ and /auth static).
- Browser checks B0-B3 and final at 1440 and 390 px, light and dark, against the pre-change baseline.
- Owner checks still to do: Gates B, C, D, E in the plan.

**Not in this PR**
Moving email to Resend, the domain change, pagination, per-user storage paths, a CSP, new assets.

**Watch for**
PKCE sign-in (needs the redirect allow-list as is), account deletion order, the four migrations (apply in order; C4 after deploy), FEEDBACK_TO_EMAIL in Vercel.

Docs: updated in this PR: README.md, supabase/README.md, supabase/migrations/20260101_baseline_live_schema.sql
Plan: docs/superpowers/plans/2026-11-25-codebase-cleanup.md (local) · Spec: docs/superpowers/audit/AUDIT.md, DECISIONS.md (local)
```

---

## Done when

- Tasks 0-28 and 30-34 shipped and reviewed; Task 29 shipped or logged as not needed by Gate A.
- `npm run lint` 0 problems, `npx tsc --noEmit` clean, `npm test` green, `npm run build` passes with `/` and `/auth` static.
- B-final matches the Wave 0 baseline except the rows in "Visible changes"; skipped steps logged with reasons.
- `npm audit --omit=dev`: no critical or high advisory in `next`, `jspdf` or `nodemailer`; remaining ones listed (D8).
- Security pass and final review clean (or stopped after 3 rounds with the rest listed).
- No secret, real webhook URL or personal email in any committed file; the docs commit is last; nothing pushed.
- The report lists every open owner action (Gates B, C, D, E, F).

---

## Corrections found while planning

1. **PKCE needs no new redirect URL** (P1). DECISIONS.md and V-104 assume a callback route; supabase-js exchanges `?code=` on the existing targets, which are already allow-listed. Gate B still confirms.
2. **Rotation does not have to wait for the new function** (Gate 0). Admin deletion already fails (V-006), so killing the old secret in Vercel first loses nothing; the Vault function follows at C3.
3. **V-001/V-098's "create the secret in the dashboard UI"** is replaced by `vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), …)`: the value never appears in SQL text or history; it is shown once only to copy into Vercel.
4. **V-020's storage cleanup cannot work from an `AFTER DELETE` trigger once FKs cascade:** the RI cascade triggers fire first (name order), so the bookmarks are gone. Hence `BEFORE DELETE` with `mediaPaths` (P3).
5. **V-005's "delete the auth user first"** would fail for users with feedback until the FK changes; P2's order works before and after Gate C.
6. **V-037's `sandbox` on the iframe** would stop Chrome rendering PDFs (P9).
7. **V-021/V-067's `requireEnv(name)`** cannot serve client code: Next inlines only literal `process.env.NEXT_PUBLIC_*` reads (P16).
8. **V-058's warning that the export prints the secret** is out of date: `schema-export.sql` itself excludes that function's body (its line 4). Gate A's output is safe to paste.
9. **V-035's open "which types, what size"** is settled without an owner ruling by accepting exactly what the file input already advertises, up to the free-plan 50 MB limit (P8).
10. **The complaint insert moves server-side** (P7), so the browser's `complaints` INSERT policy becomes unused. It stays (never weaken or remove RLS); C4's column grants narrow it.
11. **`eslint-config-next` is pinned to `next`'s version** and must move with it (Task 2).
12. **CLAUDE.md and GOTCHAS say there is no test suite**; after Task 1 that is false (Task 34 updates them locally).
13. **Removing `force-dynamic` changes `/auth`'s first paint** (Suspense fallback); listed under "Visible changes".

---

## Self-review

Run on the finished plan against AUDIT.md, DECISIONS.md and GAP-REVIEW.md (25 Nov 2026):

1. **Coverage:** every V-001 to V-104 has a row in "Decision and finding coverage" (104/104); D1-D8 are mapped (8/8). Each "Not in plan" part has a reason in "Not in this plan"; each owner step is in a gate.
2. **Placeholders:** none of "TBD", "handle edge cases", "add validation". Values that only Gate A can supply (policy names, counts, max-rows, bucket limit) are named as Gate A inputs with the rule that uses them. `<n>` appears only in the PR template, filled at report time.
3. **Name and type consistency:** `BookmarkFormValues` (Tasks 6, 9), `ValidBookmarkInput` (9, 21), `SortMode`/`ViewMode` (9, 22), `BookmarkMode`/`CategoryFilter` (9, 21, 33), `getMediaPathFromUrl`/`MEDIA_BUCKET` (9, 19, 21, 31), `getUserFromBearer`/`secretsMatch`/`jsonError`/`readJsonObject`/`isUuid` (5, 18-20, 31), `resolveValidatedSession` and the auto-sign-in helpers (4, 16, 17), `useDialog`/`useToast`/`useMediaQuery` (10, 17, 18, 21, 22, 24, 26, 27), `useDashboardUser` (17, 28), `isPending` (23, 28) checked across tasks.
4. **Review Focus:** each of the eight lines names a test or check in the owning task's steps.
5. **Proportion:** code appears only for interfaces and for the two SQL bodies whose exact form is the safety property (Tasks 30, 31); everything else is signatures, test names and values.

---

## Run log

Decisions the orchestrator takes during the run (see "How this run behaves"), Gate A facts, and every wave check's result lines. Empty until the run starts.

### Run of 26 Nov 2026 (orchestrator, branch `codebase-cleanup`)

Owner instructions for this run: start implementing; deferred stoppers to the end; no final whole-branch review; at most 5 agents at once; docs/superpowers not committed.

**Rulings (what each costs if wrong):**
- Gate S not available (no dev server, no signed-in test account): ALL browser checks (B0-B3, B-final) skipped; no baseline screenshots. Cost: no before/after visual proof; the owner must eyeball the "Visible changes" table.
- Gate A not available (no `schema.json`): Wave 4 SQL written apply-time-safe (R-6): Task 29 has no `drop policy`; Task 32 skips the policy-rewrite and storage-policy parts; Task 30 conditional. Cost: owner reads the final verification output of each file when applying; loose pre-existing bookmarks policies are only LISTED by C1, not dropped.
- Final whole-branch review, security-auditor pass and simplify pass of Task 35 skipped (owner). Per-task reviews (Sonnet high / Opus medium as the plan says) all ran.
- `vitest@^3` (vitest 5 needs `@types/node` >= 22). `nodemailer@^10` (owner OK'd the major jump; production audit 14 → 0). `@types/nodemailer` is still REQUIRED (nodemailer 10 ships no types; the earlier "redundant" note was wrong).
- Task 2 ran alone first (npm install mid-wave would make other lanes flaky).
- Pre-flight conflicts C-1..C-12 and R-3..R-6 were ruled before dispatch (see `.superpowers/sdd/…/rulings.md`).
- Extra rulings from reviews: R-4/R-5 (service-role storage removals never delete an object another user's bookmark references; small batches), in both `delete-account` and the account-deleted webhook (shared helper `lib/server/mediaCleanup.ts`).

**Final verification (HEAD at the end of the run):** `npm run lint` exit 0, 0 problems; `npx tsc --noEmit` exit 0; `npm test` 26 files / 173 tests passed; `npm run build` exit 0 (`/`, `/auth` and every `/dashboard/*` page static ○, API routes dynamic ƒ); `npm audit --omit=dev` found 0 vulnerabilities (baseline 14: 2 critical, 6 high, 6 moderate); `npm audit` 3 remain, all dev-only in the vitest 3 chain.

**Owner actions still open:** Gate 0 (rotate the leaked webhook secret into Vault + Vercel), Gate A (schema export), Gate B (re-sign-in test after PKCE; redirect allow-list unchanged), Gate C (apply SQL C1..C4 in order, C4 after deploy), Gate D (`FEEDBACK_TO_EMAIL` in Vercel), Gate E (real mail/deletion tests), Gate S + browser checks, Gate F (review, push, PR, merge).
