# VaultIX: pending owner actions and decisions

**Status:** live. Created 26 Nov 2026 after the cleanup run on branch `codebase-cleanup`.
Not committed (the owner commits `docs/superpowers/` when they decide).

## A. Postponed until the domain change (owner, 26 Nov 2026)

These two wait for the move to the owner's own domain, so they are done once, together with it.

1. **Rotate the leaked webhook secret (Gate 0)**: the old secret is public in git history and still live in the Supabase function body.
   - Create the secret and the webhook URL in Supabase Vault (`vaultix_account_deleted_webhook_secret`, `vaultix_account_deleted_webhook_url`), put the same secret in Vercel `ACCOUNT_DELETE_WEBHOOK_SECRET`, redeploy.
   - Exact SQL is in the plan, "Owner actions and stop-gates", Gate 0, and in `supabase/README.md`.
   - Until then, the old secret works against `/api/auth/account-deleted` (anyone can trigger a "your account was deleted" mail).
2. **Set `FEEDBACK_TO_EMAIL`** in Vercel (and `.env.local`): the inbox that receives feedback. Until it is set, feedback is saved but no mail is sent (it is logged).
3. **Migration C3** (`20261125_03_account_deleted_webhook_vault.sql`) needs item 1 first, so it waits too. Until C3 is applied, deleting a user from the Supabase dashboard is still broken (old behaviour).
4. **Domain change checklist** (Supabase Site URL, both redirect entries per host, `vault.update_secret` on the webhook URL, Vercel domains): `supabase/README.md`, "domain change".

## B. Decisions (all DECIDED by the owner, 26 Nov 2026)

| # | Question | Decision |
|---|---|---|
| 1 | Cards view shows the Edit/Archive/Delete buttons on phones (before: invisible on touch). Keep? | DECIDED: keep |
| 2 | New toast when a bookmark is deleted but its file could not be removed ("Bookmark deleted, but its file could not be removed from storage."). OK? | DECIDED: keep (and #4 is fixed) |
| 3 | Edit window (desktop) left panel text now says "Edit Bookmark / Update the details of this bookmark." instead of the "capture links" headline. OK? | DECIDED: keep |
| 4 | Storage has no DELETE policy for the `media` bucket, so the browser could never delete a file. Add an owner-scoped DELETE policy? | DECIDED: yes. Done in C4 (part 8: policy "Users can delete their own media") |
| 5 | The 5 orphaned files in `media`: what to do? | DECIDED: the owner deletes them by hand in the dashboard (Storage, media). Instructions and the read-only listing query are in `supabase/README.md`, "Media bucket: size limit and orphan files". Never auto-deleted |
| 6 | App upload limit vs the 10 MB bucket limit | DECIDED: the app limit is 10 MB. Done (commit `fix(media): limit uploads to the 10 mb bucket size`) |
| 7 | Remove the database default text `'nullable'` from `bookmarks.media_url`? | DECIDED: yes. Done in C4 (part 9); rows that already hold the text are only counted, not changed |
| 8 | `bookmarks` RLS is already correct and owner-scoped, so skip C1? | DECIDED: skip C1. `20261125_01_bookmarks_rls.sql` is removed from the repo; C4 part 6 rewrites the four live policies to `(select auth.uid()) = user_id` |

## C. Remaining steps for the owner

1. Apply the SQL files in `supabase/migrations/` by hand, in the Supabase SQL editor. There is no C1 (dropped).
   - **C2** (`20261125_02_user_foreign_keys.sql`): apply now.
   - **C3** (`20261125_03_account_deleted_webhook_vault.sql`): only after the secret rotation (A1) and both Vault secrets exist. Do not delete users from the dashboard between C2 and C3.
   - **C4** (`20261125_04_bookmarks_complaints_hardening.sql`): only after the branch is deployed. Read its final summary table (25 rows) against "expected".
2. Delete the 5 orphaned files by hand (decision 5): run the listing query in `supabase/README.md`, delete the files in Storage, media, run the query again and confirm 0 rows. Best done after C4, when the DELETE policy exists (the dashboard works either way).
3. Run the app locally and click through the visible changes (see "Visible changes" in the plan), signed in with a test account.
4. Check sign-in once after deploy (PKCE), then real mail and deletion tests with throwaway accounts.
5. Review the diff `git diff main...codebase-cleanup`, push, open the PR, merge.
