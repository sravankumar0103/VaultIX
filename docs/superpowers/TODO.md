# VaultIX: what is left

**Status:** live. Updated 27 Dec 2026. This is the single list of open work. Owner decisions
already taken are in [PENDING.md](PENDING.md).

Where things stand:

- The codebase cleanup (PR #1) was merged into `main` on 27 Nov 2026 and is deployed (the live
  site sends the new security headers).
- Branch `project-notes` is ahead of `main`: the project docs, package security updates and the
  file privacy change. None of it is live until it is merged.
- Nobody but the owner can see Supabase or Vercel, so every step there is **not confirmed** until
  the owner ticks it.

Tick a box when the step is done and checked.

## A. Owner steps: GitHub, Supabase and Vercel (later)

Do them in this order. Exact SQL and dashboard steps are in
[supabase/README.md](../../supabase/README.md) and in the
[cleanup plan](plans/2026-11-25-codebase-cleanup.md), "Owner actions and stop-gates".

- [ ] **A1. Rotate the webhook secret. Do this first.** The earlier value was committed to git
  history, so treat it as public. It does not wait for the domain change: put a new random value
  in Vercel `ACCOUNT_DELETE_WEBHOOK_SECRET` and redeploy. That alone retires the old one. The
  Vault setup (A5) then creates its own value, which you paste into Vercel again (V-001, V-098).
- [ ] **A2. Set `FEEDBACK_TO_EMAIL`** in Vercel (the inbox for feedback reports) and redeploy.
  Until it is set, reports are stored but no mail is sent.
- [ ] **A3. Review, push and merge `project-notes` into `main`.** This deploys the package updates
  and the file privacy code. A7 depends on it.
- [ ] **A4. Apply C2** (`20261125_02_user_foreign_keys.sql`). No dependency. From now until A5 is
  done, do not delete users from the Supabase dashboard (V-096, V-097).
- [ ] **A5. Create both Vault secrets, then apply C3**
  (`20261125_03_account_deleted_webhook_vault.sql`). Needs A4 and both secrets
  (`vaultix_account_deleted_webhook_secret`, `vaultix_account_deleted_webhook_url`). Until C3 is
  applied, deleting a user from the dashboard does not work (V-006).
- [ ] **A6. Apply C4** (`20261125_04_bookmarks_complaints_hardening.sql`). Its deploy condition is
  met (PR #1 is live). Check the 25-row summary at the end against "expected". It adds the policy
  that lets the app delete a user's own files.
- [ ] **A7. Apply C5** (`20261125_05_private_media_bucket.sql`). Only after A6, and only after the
  file privacy code is deployed (A3). It limits reading and uploading files to their owner and
  makes the `media` bucket private (V-036).
- [ ] **A8. Delete the orphaned files** in Storage, `media` (5 on 26 Nov 2026). This needs
  dashboard access; SQL cannot do it. Run the listing query in
  [supabase/README.md](../../supabase/README.md) again first and delete only what it lists on that
  day. Run it once more and confirm 0 rows.
- [ ] **A9. Note the PostgREST "Max rows" value** (Project Settings, API) and record it in
  `supabase/README.md`. Account deletion reads in pages of 1000, so tell Claude if the value is
  lower than 1000 (V-031).
- [ ] **A10. Check whether `vault-ix-ten.vercel.app` is still a domain of your Vercel project**
  and tell Claude yes or no (V-019).
- [ ] **A11. Optional: count leftover deletion flags** with query 11 in
  [audit/GAP-REVIEW.md](audit/GAP-REVIEW.md). If the count is not 0, use the optional SQL in the
  plan's Gate C table (the plan calls that step "C5"; it is not the file in A7) (V-016).
- [ ] **A12. Domain change** (when the new domain is ready): the checklist in
  [supabase/README.md](../../supabase/README.md), "Changing the production domain". No code change.

## B. Testing not done yet

No browser check was run during the cleanup. The owner starts the dev server. Use a test account,
and throwaway accounts for anything that deletes. Check at desktop width and at 390 px, in both
light and dark themes. The plan's "Visible changes" table lists what should look different.

- [ ] Pages: landing, `/auth`, all bookmarks, archived, categories, priority, analytics (including
  "Generate Report"), account.
- [ ] Sign-in: first sign-in, sign out (this device only), "Open Your Vault" again, cancel at
  Google and see the message.
- [ ] Uploads: an image, a PDF and a video; a file over 10 MB is refused; replace a file; delete a
  bookmark and check its file is gone from Storage (needs A6).
- [ ] Real mail: welcome mail once only; one feedback report gives one stored row and one mail
  (needs A2).
- [ ] Account deletion with throwaway accounts: from the Account page (rows and files gone,
  farewell mail), and from the Supabase dashboard (needs A4 and A5).
- [ ] Private files (after A3 and A7): your own images, PDFs and videos still show, including
  older uploads; a second account sees only its own.

## C. Code we can do now

No account, decision or new asset needed. Start only after the owner approves.

- [ ] **Load bookmarks in batches** so a large vault is not cut off at the API row cap (V-031):
  `lib/useBookmarks.ts` and `app/dashboard/analytics/page.tsx` read without a range. Keep reading
  until a batch comes back empty, because the cap can be smaller than the batch size.
- [ ] **Search the description and url too** (V-071): `lib/filterBookmarks.ts` checks title,
  domain, category and tags only. Add a test. The search box hint may need the same words.
- [ ] **Footer dead links** (V-046): `components/Footer.tsx` has 16 `href="#"`. Point the GitHub
  icon and "GitHub Repo" (and "Open Source") at the repo; remove the rest.
- [ ] **Mute button on the landing video** (V-045): `app/page.tsx` can unmute on tap but has no
  control to mute again, and no keyboard way to unmute.
- [ ] **Upgrade to vitest 5.** Clears the 3 development-only advisories left in `npm audit`
  (1 moderate, 2 critical on 27 Dec 2026; `npm audit --omit=dev` is 0). Needs `@types/node` 22 or
  newer. It changes packages, so ask first.
- [ ] **Run the skipped final review** of the whole cleanup diff (`git diff 177433b...1fd98c3`).
- [ ] **Run the skipped security-auditor pass** (the plan's Task 35, step 3).
- [ ] **Run the skipped simplify pass** (Task 35, step 4).
- [ ] **Correct the search claim in the root `README.md`**: it says full-text search that
  understands intent; the app does a plain text match.

## D. Needs an owner decision, account or new asset

From the plan's "Not in this plan". Each was checked against the code on 27 Dec 2026.

- [ ] Move welcome and feedback mail to Resend (D8). Needs a Resend account and sender domain. The
  `resend` package is installed but unused.
- [ ] New features, or a design refresh.
- [ ] Component or end-to-end tests (today: unit tests for the risky logic only).
- [ ] Re-encoded landing video (under about 1.5 MB; `public/ex2.mp4` is 6.4 MB) and a poster image
  (V-012). New assets.
- [ ] Rate limit for `/api/auth/account-status` (V-013). Needs a durable store.
- [ ] A lock that works across server instances (V-017). Needs a database table or function.
- [ ] Page controls or infinite scroll, with filtering on the server (V-031). The batch loading in
  section C keeps today's look; this changes it.
- [ ] Small thumbnails or Storage image transforms, and no longer asking Google for favicons
  (V-041). Transforms depend on the Supabase plan.
- [ ] Resized icons: `public/vaultix-icon.png` (637 KB) and `public/robot-user.png` (278 KB)
  (V-048). New image files.
- [ ] Smaller blur and fewer always-running animations on the landing page (V-050). Changes the
  look.
- [ ] Privacy Policy and Terms of Service pages (V-046). The footer links to them are dead.
- [ ] Ask for sign-in again, or a server-checked confirmation, before account deletion (V-064).
- [ ] Schema redesign: store paths instead of URLs, a `media_type` column, renames (V-069).
- [ ] The database default `'General'` for `category` (V-099). The app never uses it, and the 26
  Nov export showed only `URL`, `Media` and `Media+URL` rows, so no data needs remapping today.
- [ ] Match a new row to its temporary card by id instead of by title and url (V-074).
- [ ] Keep the search text when moving between dashboard tabs (V-080). The sort order is already
  kept.
- [ ] Show scrollbars (V-083). Hidden on purpose by the current design.
- [ ] Social preview image, `robots`, sitemap and per-page titles (V-085).
- [ ] A formatter (Prettier is a new package), one code style across the repo, and moving
  `ThemeContext.tsx` out of `app/` (V-087).
- [ ] Content-Security-Policy, long cache headers on hashed asset names, and self-hosted demo
  favicons (V-088). The other security headers are live.
- [ ] Rewrite git history to drop the old webhook secret. Your call, and only after A1.
