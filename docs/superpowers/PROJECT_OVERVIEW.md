# VaultIX project overview

Last verified: 27 Dec 2026, branch `project-notes` @ `87888ab`

A reference for engineers and Claude sessions: how the system works today. It is checked against the code, not against a running app (no browser check has been done). Open work is in [TODO.md](TODO.md). The 25 Nov 2026 findings (IDs like V-001) are in [audit/AUDIT.md](audit/AUDIT.md) and describe the code before the cleanup. Live Supabase facts are as exported on 26 Nov 2026 ([audit/DECISIONS.md](audit/DECISIONS.md)); whether any SQL file has been applied since is not confirmed.

`main` holds the cleanup (PR #1, merged 27 Nov 2026, deployed). `project-notes` adds the docs, package security updates and the file privacy change, none of which is live until merged.

## Contents

1. Purpose and users
2. Stack and versions
3. Folder map
4. Routes: pages and API
5. Component trees
6. State and data flow
7. Flows, step by step
8. Data model
9. Env vars
10. External services
11. Build and verify
12. Known traps

---

## 1. Purpose and users

- A bookmark and knowledge vault: users save links, PDFs, images and videos, organise them by category and priority, search and sort them, and see analytics.
- Users sign in with Google only (Supabase Auth). Each user sees only their own bookmarks, enforced by Postgres RLS (section 8).
- Solo-owned by Sravan Kumar. The owner reviews every change before it merges. Production is live on Vercel (https://vaultix-sk.vercel.app); `main` deploys.

## 2. Stack and versions

| Layer | Choice | Version |
|---|---|---|
| Framework | Next.js App Router (Turbopack build) | 16.4.6 |
| UI | React | 19.2.3 |
| Language | TypeScript, strict, alias `@/*` to repo root | ^5 |
| Styling | Tailwind CSS 4 via `@tailwindcss/postcss` (CSS variables plus `@theme` tokens) | 4.1.18 installed |
| Animation and icons | framer-motion, lucide-react | ^12.34 / ^0.574 |
| Charts | recharts (loaded on demand) | 3.7.0 installed |
| PDF export | jspdf plus html-to-image (both lazy) | 4.2.1 / ^1.11 |
| Backend | Supabase: Google OAuth, Postgres, Storage bucket `media`, Realtime | supabase-js 2.95.3 |
| Email | nodemailer over Gmail SMTP (types from `@types/nodemailer`) | 10.6.1 |
| Tests | Vitest, unit tests only | 3.2.7 |
| Lint | ESLint 9 with `eslint-config-next` | 9 / 16.4.6 |
| Hosting | Vercel; pages are static, API routes dynamic | n/a |
| Dev machine | Windows; PowerShell 5.1 and Git Bash | `engines.node` >= 20.9.0 |

`resend` is installed but not imported anywhere; the owner keeps it for a later move of mail to Resend (D8).

## 3. Folder map

```
app/
  layout.tsx            root layout: metadata, theme script before first paint, ThemeProvider
  ThemeContext.tsx      ThemeProvider and useTheme
  globals.css           light variables in :root, dark in .dark, @theme tokens, `dark:` variant
  page.tsx              "/" landing page
  auth/page.tsx         "/auth" sign-in and profile step
  dashboard/
    layout.tsx          session guard, user context, shell, welcome email trigger
    page.tsx archived/ categories/ priority/   each renders BookmarkContainer with a mode
    analytics/page.tsx  insights charts and PDF export
    account/page.tsx    profile, default theme, feedback form, delete account
  api/
    send-email/route.ts            feedback report: store and mail
    delete-account/route.ts        self-service account deletion
    auth/welcome/route.ts          welcome email
    auth/account-status/route.ts   does this user id still exist
    auth/account-deleted/route.ts  webhook called by a Postgres trigger
components/
  BookmarkContainer.tsx   page state, preferences, modals, list (data lives in lib/useBookmarks)
  BookmarkCard.tsx        one card, 4 layouts
  bookmark-card/          ActionButtons, ActionFooter, CategoryBadge, MediaPlaceholder,
                          MediaTheatreOverlay, MediaThumb, PdfPreview, PriorityStars,
                          VideoPreview, resolveMedia
  bookmarks/              BookmarkToolbar, BookmarkSubFilters, BookmarkFormModal, DeleteConfirmModal
  DashboardUserContext.tsx  the verified user for dashboard pages
  Sidebar, MobileSidebar, MobileHeader, Toast, LoadingLogo, Footer, LandingFeatures, AnalyticsChart
lib/
  supabaseClient.ts     the one browser client (anon key, PKCE)
  authSession.ts        session validation, sign-in, sign-out, returning-user flags
  useBookmarks.ts       load, create, edit, delete, archive, Realtime
  bookmarkMutations.ts  database and Storage writes, scoped by user id
  bookmarkInput.ts filterBookmarks.ts realtimeBookmarks.ts viewPreferences.ts
  mediaUrlStore.ts useMediaUrls.ts  signed links for private files, reused until close to expiry
  mediaStorage.ts mediaType.ts url.ts formatDate.ts ixEngine.ts analyticsWindow.ts
  themePreferences.ts navItems.ts env.ts requestLocks.ts mailer.ts accountEmails.ts
  useDialog.ts useToast.ts useMediaQuery.ts useLogout.ts
  email/                escapeHtml, templates (with HTML fixtures)
  server/               supabaseAdmin (service role), auth, http, mediaCleanup
types/bookmark.ts       Bookmark type
supabase/
  README.md             apply order, Vault setup, Auth URLs, domain change, orphaned files
  migrations/           hand-applied SQL (section 8)
public/                 ex2.mp4 (6.4 MB hero video), vaultix-icon.png, robot-user.png
docs/superpowers/       this file, TODO.md, PENDING.md, audit/, plans/
Config: next.config.ts (security headers), vitest.config.mts, tsconfig.json, eslint.config.mjs, postcss.config.mjs
Local only (gitignored): .env.local, .claude/, CLAUDE.md, .next/, node_modules/
```

Tests are `*.test.ts` files next to the code. There is no `middleware.ts` or `proxy.ts`: page protection is client-side, and RLS protects the data.

`next.config.ts` sends `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options: DENY` and `Permissions-Policy` on every path. There is no Content-Security-Policy.

## 4. Routes: pages and API

### Pages

| Route | Auth | Purpose |
|---|---|---|
| `/` | public; goes to `/dashboard` with a valid session | Landing: hero video, "Open Your Vault", feature sections, footer, one-time "account deleted" message |
| `/auth` | public; goes to `/dashboard` with a valid session unless `?profile=1` | Google sign-in, then a display-name step |
| `/dashboard` | client guard in `app/dashboard/layout.tsx` | All bookmarks (archived hidden) |
| `/dashboard/archived` | same | Archived bookmarks |
| `/dashboard/categories` | same | All, URL or Media |
| `/dashboard/priority` | same | 1 to 3 stars |
| `/dashboard/analytics` | same | Totals, growth chart, category split, "Generate Report" PDF |
| `/dashboard/account` | same | Profile, default theme, feedback form, delete account |

### API routes (all POST, all `runtime = "nodejs"`, errors as `{ "error": "..." }`)

| Route | Caller | Auth | Input | Does | Email |
|---|---|---|---|---|---|
| `/api/send-email` | Account feedback form | Bearer token | `{subject, body}` (1 to 200 and 1 to 5000 characters) | at most 5 reports per user per hour (429); inserts the `complaints` row with the verified id and email | to `FEEDBACK_TO_EMAIL`, reply-to the verified email; a failed mail does not fail the request |
| `/api/auth/welcome` | dashboard layout | Bearer token | none | skips if already welcomed; sets `app_metadata.welcome_sent` before sending, clears it if sending fails | welcome mail |
| `/api/delete-account` | Account page | Bearer token | none | section 7.11 | farewell mail (non-blocking) |
| `/api/auth/account-deleted` | Postgres trigger (`pg_net`) | header `x-vaultix-webhook-secret`, compared in constant time | `{email, fullName?, name?, userId?, mediaPaths?}` | validates the body, removes the media no other user references | "account deleted" mail |
| `/api/auth/account-status` | `validateStoredReturningUser` | none (used while signed out) | `{userId}` | `{exists:false}` for a non-UUID or "no such user"; any other error answers `{exists:true}` | none |

The request locks (`welcome:<id>`, `delete-account:<id>`, `account-deleted-webhook:<id or email>`) are per serverless instance. `account-status` has no rate limit.

## 5. Component trees

### Landing (`app/page.tsx`, client)

```
LandingPage (MotionConfig reducedMotion="user")
  LoadingLogo (while the video loads or sign-in starts)
  <section hero>   desktop block and mobile block, each with a <video>; only the visible one
                   gets a source and can be unmuted; CTA "Open Your Vault" appears near the end
  LandingFeatures (separate chunk, memoised)
    terminology block, four HybridRefinedSection, seven BentoCard, final CTA
  Footer (16 links, all href="#")
  notice (role="status", 4.2 s)
```

### Auth (`app/auth/page.tsx`, client, inside Suspense)

```
AuthPage
  LoadingLogo while sign-in starts
  no session:            "Get Started with Google", with an error message after a failed return
  session + ?profile=1:  form with display name (max 80) and read-only Gmail, "Create account"
```

### Dashboard (`app/dashboard/layout.tsx`)

```
DashboardLayout
  until the session is verified and the theme is ready: LoadingLogo
  then:
    MobileHeader -> MobileSidebar (drawer)
    Sidebar (lg and up, collapsible; 5 links from lib/navItems, Account, Logout)
    <main> DashboardUserProvider -> page
      bookmark routes -> BookmarkContainer(mode)
        BookmarkToolbar (greeting, New Bookmark, search, Sort, View, theme)
        BookmarkSubFilters (stars on Priority; All/URL/Media on Categories)
        loader | load error with "Try again" | empty state | BookmarkCard list
          MediaThumb, CategoryBadge, PriorityStars, ActionButtons, ActionFooter,
          MediaTheatreOverlay (PDF or video)
        BookmarkFormModal (add and edit), DeleteConfirmModal, Toast
      analytics -> GrowthChart, DistributionChart, "Generate Report"
      account   -> Profile, Appearance, Report a Bug / Feedback, Danger Zone
```

## 6. State and data flow

- **No global store, no data library.** Pages keep state with `useState`. Shared pieces are two contexts (theme, dashboard user) and hooks in `lib/`.
- **Auth**: the session is in `localStorage` (PKCE: Google returns a one-time `code`, no tokens in the URL). `resolveValidatedSession()` in `lib/authSession.ts` checks it with `getUser()` and is what `/`, `/auth` and the dashboard layout use. `onAuthStateChange` callbacks stay synchronous.
- **Dashboard user**: the layout verifies once and passes the `User` through `DashboardUserProvider`; `USER_UPDATED` and `TOKEN_REFRESHED` replace it. Pages depend on `user.id`, not the object.
- **Theme**: `ThemeProvider` gives `theme`, `isHydrated`, `setTheme`, `toggleTheme`, `setDefaultTheme`, `syncThemeFromAccount`.
- **Bookmarks**: `useBookmarks(user)` holds the list, loading and error state and the actions, each returning a message for the toast. `BookmarkContainer` holds search, filters, sort, view and which modal is open. Each bookmark route mounts a new container, which reads the whole vault (no paging); all filtering is in the browser.
- **Realtime**: one channel per mount (unique topic) in `useBookmarks` and one in analytics, both filtered by `user_id`. `applyRealtimeChange` also drops rows of other users.
- **Browser storage keys**: `localStorage`: `vaultix-returning-user`, `vaultix-last-user-id`, `vaultix-default-theme`, `vaultix-view-mode`, `vaultix-sort-mode`, legacy `vaultix-theme`. `sessionStorage`: `vaultix-session-theme`, `vaultix-account-deleted-notice`, `vaultix-auto-signin-attempted`, `vaultix_welcome_checked_<id>`, `vaultix_welcome_pending_<id>`.
- **Server calls from the browser**: the four routes other than `account-deleted`. Everything else goes from the browser to Supabase directly.

Browser Supabase calls: `auth.getSession/getUser/refreshSession/onAuthStateChange/updateUser/signOut/signInWithOAuth`; `from("bookmarks")` select, insert, update, delete; `storage.from("media")` upload, getPublicUrl (only to build the stored `media_url`), createSignedUrls, remove; Realtime `postgres_changes`. The browser no longer writes `complaints`. No `.rpc(` calls.

## 7. Flows, step by step

### 7.1 Google sign-in (first time)

1. "Open Your Vault" with no session and no returning-user flag goes to `/auth`.
2. "Get Started with Google" clears the theme override and calls `startGoogleSignIn(origin + "/auth?profile=1")`. If it cannot start, the page shows "Couldn't start Google sign-in. Please try again."
3. Google returns with a PKCE `code`; the client exchanges it. A cancelled or failed return shows "Google sign-in didn't complete. Please try again." and does not restart by itself.
4. With a valid session and `?profile=1`, the profile step is filled from the Google name or the email prefix.
5. "Create account" updates the name only if it changed, refreshes the session and `router.replace("/dashboard")`.

### 7.2 Returning user

1. A validated session sets the returning-user flag and the last user id.
2. `/` with a valid session replaces to `/dashboard`.
3. `/` with no session but the flag: the button shows the loader, calls `account-status` (5 s timeout, any failure counts as "exists"), then starts Google sign-in to `/dashboard`. `exists:false` clears the flags and goes to `/auth`.
4. `/auth` with no session and the flag starts sign-in by itself, once per tab.
5. `/dashboard` with no valid session replaces to `/`; nothing of the dashboard is shown first.

### 7.3 Sign-out

`useLogout`: `signOutGracefully()` (`signOut({ scope: "local" })`, this device only, and clears the returning-user flags), clears the theme override, then a full load of `/`. The dashboard also returns to `/` on a `SIGNED_OUT` event, for example from another tab.

### 7.4 Deleted-account recovery

1. `isDeletedAccountError` matches the code `user_not_found` or the "sub claim ... does not exist" message.
2. `recoverFromAuthError` clears the flags, stores the notice and signs out locally. A refresh-token error only signs out locally.
3. The caller goes to `/`, which shows "Your account was deleted. Please create it again."
4. After self-service deletion the app loads `/?deleted=true`; the landing page does not read that parameter.

### 7.5 Theme

- Resolution: session override (the toggle, per tab), then the default (mirrored from `user_metadata.theme_preference`), then `"dark"`.
- An inline script in `app/layout.tsx` applies `data-theme` and `.dark` before first paint.
- The dashboard layout calls `syncThemeFromAccount`; the account page calls `setDefaultTheme` and `updateUser`.
- The `dark:` variant is declared in `app/globals.css` (`@custom-variant`), so it follows the app theme, not the OS.

### 7.6 Bookmarks and media

- **Validate** (`validateBookmarkSubmission`): a title; a link or a file; the link must be http(s) (`github.com/x` becomes `https://github.com/x`); the file must be an image, video or PDF, not empty, at most 10 MB (`MEDIA_MAX_BYTES`, the same as the bucket limit).
- **Create**: optimistic row `opt-<time>`; `runIX(url, title)` gives domain, tags and importance; category is `URL`, `Media` or `Media+URL` from what was given; priority "Auto" is 3 for High importance, else 2. Upload, then insert; if the insert fails the uploaded file is removed.
- **Edit**: upload the new file first, then update the row (by `id` and `user_id`; zero rows is an error), then remove the old file. A failed update removes the new file and restores the card. A file can be replaced, not removed.
- **Delete**: confirm, delete the row, then the file. If only the file fails, a toast says so.
- **Archive / unarchive**: optimistic flip, restored on failure.
- **Actions** are disabled while a new row is still saving.
- **Card** (`resolveMedia`): the media kind comes from the stored file's extension. A PDF or video (uploaded, or a direct video link) opens the full-screen theatre; an image or other link opens in a new tab. YouTube and Vimeo links show a thumbnail. The title opens the saved link. Only http(s) addresses are used in `src` and `href`.

**File privacy (code on branch `project-notes`, 27 Dec 2026; not merged, C5 not confirmed applied):**

- New uploads are stored as `<userId>/<uuid>.<ext>`; older files keep their flat names.
- Files are shown through signed URLs that expire.
- `media_url` still stores the public-form URL, now as an identifier of the file.
- SQL file C5 (`supabase/migrations/20261125_05_private_media_bucket.sql`) limits reading and uploading to the owner and makes the bucket private. It is applied after C4, and only after this code is deployed.

### 7.7 Categories, search, views

- **Categories**: All, URL, Media; a `Media+URL` row shows under URL and under Media.
- **Search**: case-insensitive substring over `title`, `domain`, `category` and `tags`. Not `description` or `url`.
- **Sort**: newest, oldest, name A-Z, name Z-A. Saved locally and in `user_metadata.sort_preference`.
- **Views**: cards, list, headlines, moodboard (old `grid` means cards). Saved locally and in `user_metadata.view_preference`.

### 7.8 Analytics and PDF

1. One select of `created_at, priority, category, is_archived` for the user; a Realtime change refetches after 500 ms.
2. `buildAnalytics`: total, priority-3 count, a window of 7, 30, 90, 180 or 365 days from the oldest dated row, daily buckets, category counts.
3. "Generate Report": `jspdf` and `html-to-image` load on demand; the report spans as many A4 pages as needed, leaves out the button, and shows an error toast on failure.

### 7.9 Feedback

The Account page posts `{subject, body}` with the Bearer token to `/api/send-email` (section 4). The button is disabled while sending. The app never reads `complaints`; the owner reads it in Supabase.

### 7.10 Welcome email

After the session is verified, the layout calls `/api/auth/welcome` once per tab session, refreshing the token and retrying on 401. The server flag is `app_metadata.welcome_sent`; an old `user_metadata.welcome_sent` also counts.

### 7.11 Self-service account deletion

1. The user types `DELETE` (checked in the browser only) and the page posts the Bearer token.
2. Server: lock; set `app_metadata.skip_account_deleted_email_webhook`; read the user's media paths (in pages of 1000); delete `complaints`; delete the auth user. A failure up to here clears the flag and returns 500; bookmarks and files are untouched.
3. Then, each step logging its own failure: delete `bookmarks`, remove the files no other user's bookmark references, send the farewell mail.
4. The browser clears its storage and local session and loads `/?deleted=true`.

### 7.12 Admin deletion (after C2 and C3 are applied: not confirmed)

1. The owner deletes a user in the Supabase dashboard. The `BEFORE DELETE` trigger on `auth.users` runs `notify_vaultix_account_deleted()` (file C3).
2. It does nothing for a user with no email or with the skip flag. Otherwise it reads the webhook URL and secret from Vault, gathers the media paths and calls `net.http_post`. Any problem only raises a warning; the deletion is not blocked.
3. The route checks the secret, removes unreferenced files and sends the mail.
4. `bookmarks` and `complaints` rows go through the cascading foreign keys of C2.

Until C3 is applied the live function is the old one, and deleting a user from the dashboard fails (V-006).

## 8. Data model

Live schema as exported on 26 Nov 2026. Schema `public` has two tables.

### `public.bookmarks`

| Column | Type | Null | Notes |
|---|---|---|---|
| `id` | uuid | no | primary key, default `gen_random_uuid()` |
| `user_id` | uuid | yes | no foreign key yet (C2 adds it, with default `auth.uid()`) |
| `title` | text | no | |
| `url` | text | yes | |
| `description` | text | yes | |
| `domain` | text | yes | from `runIX` |
| `category` | text | yes | default `'General'`; the app writes `URL`, `Media`, `Media+URL` |
| `priority` | int4 | yes | default 1; C4 adds a 1 to 3 check |
| `media_url` | text | yes | public-form URL of the file; exported default was the text `'nullable'` (C4 removes it) |
| `tags` | text[] | yes | searched, not shown |
| `is_archived` | bool | yes | default false |
| `visit_count` | int4 | yes | unused by the app, kept on purpose |
| `created_at` | timestamptz | yes | default `now()`; C4 sets `NOT NULL` |
| `updated_at` | timestamptz | yes | set by trigger `update_bookmarks_updated_at` |

RLS is on with four owner-scoped policies (select, insert, update, delete).

### `public.complaints`

`id` (uuid, primary key), `created_at`, `user_id` (FK to `auth.users`; C2 makes it `ON DELETE CASCADE`), `user_email`, `subject`, `body`, `status` (default `'pending'`). RLS is on with one INSERT policy. The server inserts with the service role; C4 narrows what the browser roles may insert and adds length limits.

### Storage bucket `media`

10 MB file size limit, no MIME restriction. Object names: flat `<slug>-<8 characters>.<ext>` for existing files; `<userId>/<uuid>.<ext>` for new uploads (7.6). The exported bucket settings and policies are in `audit/DECISIONS.md`; C4 adds an owner-only DELETE policy, and C5 makes reading and uploading owner-only and the bucket private. Neither is confirmed applied.

### Auth metadata

| Where | Keys |
|---|---|
| `user_metadata` | `full_name`, `name`, `theme_preference`, `view_preference`, `sort_preference`, old `welcome_sent` (user-writable) |
| `app_metadata` | `welcome_sent`, `skip_account_deleted_email_webhook` (server only) |

There is no `profiles` table.

### SQL files (`supabase/migrations/`, applied by hand)

| File | What |
|---|---|
| `20260101_baseline_live_schema.sql` | record of the live schema; not for production |
| `20260401_send_deleted_account_email.sql` | legacy, now only `create extension pg_net` |
| `20261125_02_user_foreign_keys.sql` (C2) | cascading foreign keys |
| `20261125_03_account_deleted_webhook_vault.sql` (C3) | webhook function and trigger, secret and URL from Vault |
| `20261125_04_bookmarks_complaints_hardening.sql` (C4) | constraints, indexes, grants, policy text, storage DELETE policy |
| `20261125_05_private_media_bucket.sql` (C5) | owner-only reading and uploading, private bucket (7.6) |

There is no C1: the live `bookmarks` RLS was already correct. Live database also has: functions `update_updated_at` and `rls_auto_enable`, extensions `pg_net` and `supabase_vault`, and `bookmarks` in the `supabase_realtime` publication. The PostgREST max-rows value is not recorded.

## 9. Env vars

Names only; values live in `.env.local` (never read or printed) and in Vercel. `.env.example` lists all seven.

| Variable | Used by | Exposure |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `lib/supabaseClient.ts`, `lib/server/supabaseAdmin.ts` | public |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `lib/supabaseClient.ts` | public by design (RLS protects data) |
| `SUPABASE_SERVICE_ROLE_KEY` | `lib/server/supabaseAdmin.ts` | server only |
| `GMAIL_USER`, `GMAIL_PASS` | `lib/mailer.ts`, `lib/accountEmails.ts` | server only |
| `FEEDBACK_TO_EMAIL` | `app/api/send-email/route.ts`; unset means no mail, the report is still stored | server only |
| `ACCOUNT_DELETE_WEBHOOK_SECRET` | `app/api/auth/account-deleted/route.ts`; the same value goes in Vault | server only |

## 10. External services

| Service | Use |
|---|---|
| Supabase | Auth (Google OAuth, admin API), Postgres, Storage `media`, Realtime, `pg_net`, Vault |
| Google OAuth | sign-in through Supabase |
| Gmail SMTP | welcome, feedback, account-deleted mail |
| Vercel | hosting and deploys of `main`; environment variables |
| GitHub | repo `sravankumar0103/VaultIX` (public) |
| `www.google.com/s2/favicons` | favicons on cards and one landing demo card |
| `img.youtube.com`, `vumbnail.com` | video thumbnails |

## 11. Build and verify

Status on 27 Dec 2026, branch `project-notes` @ `87888ab`.

| Task | Command | Status |
|---|---|---|
| Lint | `npm run lint` | 0 problems |
| Type check | `npm run typecheck` | clean |
| Tests | `npm test` | 202 tests in 27 files pass |
| Build | `npm run build` | passes |
| Dependency audit | `npm audit --omit=dev` | 0 vulnerabilities |
| Dependency audit, all | `npm audit` | 3 development-only (1 moderate, 2 critical), in the vitest 3 chain |
| Dev server | `npm run dev` | ask the owner to start it |

"Verified" means lint, typecheck, tests and build, plus a browser check for UI changes. There are no component or end-to-end tests. UI changes must work at 390 px and in both themes. Migrations are run by the owner and must never be described as "ran". The webhook cannot be tested on localhost.

## 12. Known traps

- **RLS is the only data protection.** The browser uses the anon key; a client-side `.eq()` is not a boundary.
- **Server-only secrets** (`SUPABASE_SERVICE_ROLE_KEY`, `GMAIL_*`, `ACCOUNT_DELETE_WEBHOOK_SECRET`, `FEEDBACK_TO_EMAIL`) never reach a client component or a `NEXT_PUBLIC_*` variable.
- **Never read, print or edit `.env.local`.** New variables need the owner's yes and go in `.env.example`.
- **An old webhook secret is in git history** of this public repo. Treat it as public until rotated (TODO.md, A1). Do not copy it anywhere.
- **The repo is public**, including `docs/superpowers/`: name the action for an open issue, not how to abuse it.
- **One browser Supabase client only** (`lib/supabaseClient.ts`): PKCE keeps its verifier under that client's storage key.
- **Do not await Supabase calls inside `onAuthStateChange`**; it can deadlock the auth client.
- **Lists are read without a range**, so the PostgREST row cap can cut off a large vault (V-031).
- **Per-instance locks**: `lib/requestLocks.ts` does not work across Vercel instances.
- **Media cleanup**: a deleted or replaced file must also leave the bucket; server paths go through `dropSharedMediaPaths` so another user's referenced file is kept.
- **Tailwind 4**: no `tailwind.config.ts`; `dark:` needs the `@custom-variant` line; `group-hover` does not apply on touch devices, so give touch and keyboard another way.
- **realtime-js reuses a leaving channel** with the same topic: keep topics unique per mount.
- **Packages**: vitest 5 needs `@types/node` >= 22; nodemailer 10 ships no types, so keep `@types/nodemailer`.
- **Windows**: Git Bash and PowerShell 5.1 syntax differ; `python` is a store stub; `vitest.config.mts` must keep turning backslashes into slashes.
- **Git**: never commit on `main`; no `Co-Authored-By` or AI attribution; commit only when asked, by pathspec; `CLAUDE.md` and `.claude/` are gitignored and stay local.
- **When a doc and the code disagree, the code is right.** More traps with evidence are in `.claude/GOTCHAS.md` (local).
