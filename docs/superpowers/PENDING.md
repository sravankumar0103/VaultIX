# VaultIX: owner decisions

**Status:** live. Created 26 Nov 2026 after the cleanup run; updated 27 Dec 2026. The cleanup
(PR #1) was merged into `main` on 27 Nov 2026 and is deployed. Every step that is still open
(secret rotation, `FEEDBACK_TO_EMAIL`, the SQL files, orphaned files, testing, domain change) is
listed once, in [TODO.md](TODO.md). This file keeps what the owner has decided.

On 26 Nov 2026 the owner postponed the secret rotation and C3 until the domain change. The rotation
does not actually depend on the new domain, so TODO.md recommends doing it first.

## Decisions (all DECIDED by the owner, 26 Nov 2026)

| # | Question | Decision |
|---|---|---|
| 1 | Cards view shows the Edit/Archive/Delete buttons on phones (before: invisible on touch). Keep? | DECIDED: keep |
| 2 | New toast when a bookmark is deleted but its file could not be removed ("Bookmark deleted, but its file could not be removed from storage."). OK? | DECIDED: keep (and see #4) |
| 3 | Edit window (desktop) left panel text now says "Edit Bookmark / Update the details of this bookmark." instead of the "capture links" headline. OK? | DECIDED: keep |
| 4 | Storage has no DELETE policy for the `media` bucket, so the browser could never delete a file. Add an owner-scoped DELETE policy? | DECIDED: yes. Written in C4 (part 8: policy "Users can delete their own media"); applying C4 is in TODO.md |
| 5 | The 5 orphaned files in `media`: what to do? | DECIDED: the owner deletes them by hand in the dashboard (Storage, media). Instructions and the read-only listing query are in `supabase/README.md`, "Media bucket: size limit and orphan files". Never auto-deleted |
| 6 | App upload limit vs the 10 MB bucket limit | DECIDED: the app limit is 10 MB. Done (commit `fix(media): limit uploads to the 10 mb bucket size`) |
| 7 | Remove the database default text `'nullable'` from `bookmarks.media_url`? | DECIDED: yes. Written in C4 (part 9); rows that already hold the text are only counted, not changed |
| 8 | `bookmarks` RLS is already correct and owner-scoped, so skip C1? | DECIDED: skip C1. `20261125_01_bookmarks_rls.sql` is removed from the repo; C4 part 6 rewrites the four live policies to `(select auth.uid()) = user_id` |

"Written in C4" means the SQL file contains it. Whether C4 has been applied to the live database is
not confirmed.
