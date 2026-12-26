# VaultIX project overview

Last verified: 25 Nov 2026, branch codebase-cleanup @ 177433b

A reference for engineers and Claude sessions. It is drawn from a read-only audit of the whole repo plus the toolchain. Where the live Supabase schema would be needed, this file says "unknown". Known defects are in `docs/superpowers/audit/AUDIT.md` (IDs like V-001); this file describes how the system works.

## Contents

1. Purpose and users
2. Stack and versions
3. Folder map
4. Routes: pages and API
5. Component trees
6. State and data flow
7. Flows, step by step
8. Inferred data model
9. Env vars
10. External services
11. Build and verify
12. Known traps

---

## 1. Purpose and users

- A bookmark and knowledge vault: users save links, PDFs, images and videos, organise them by category and priority, search and sort them, and see analytics.
- Users sign in with Google only (Supabase Auth). Each user sees only their own bookmarks (enforced by Postgres RLS, which is not in the repo; see section 8).
- Solo-owned by Sravan Kumar. The owner reviews every change before it merges. Production is live on Vercel (https://vaultix-sk.vercel.app); `main` deploys.

## 2. Stack and versions

| Layer | Choice | Version |
|---|---|---|
| Framework | Next.js App Router (Turbopack build) | 16.1.6 |
| UI | React | 19.2.3 |
| Language | TypeScript, strict, alias `@/*` to repo root, target ES2017 | ^5 |
| Styling | Tailwind CSS 4 via `@tailwindcss/postcss` (CSS variables plus `@theme` tokens) | 4.1.18 installed |
| Animation and icons | framer-motion, lucide-react | ^12.34 / ^0.574 |
| Charts | recharts | ^3.7 |
| PDF export | jspdf (lazy) plus html-to-image (lazy) | ^4.2.0 / ^1.11 |
| Backend | Supabase: Google OAuth, Postgres, Storage bucket `media`, Realtime | supabase-js ^2.95.3 |
| Email | nodemailer over Gmail SMTP | ^8.0.1 |
| Lint | ESLint 9 with `eslint-config-next` core-web-vitals and typescript presets | 9 / 16.1.6 |
| Hosting | Vercel (serverless; every route is dynamic) | n/a |
| Dev machine | Windows; shells are PowerShell 5.1 and Git Bash | Node 26 locally (README says Node 20+) |

Unused packages still in `package.json`: `resend`, `@supabase/auth-helpers-nextjs`, `html2canvas` (V-053). No test runner.

## 3. Folder map

```
app/
  layout.tsx            root layout: metadata, theme bootstrap script, ThemeProvider; force-dynamic
  ThemeContext.tsx      ThemeProvider and useTheme
  globals.css           CSS variables (light in :root, dark in .dark), @theme tokens, utilities
  icon.png              favicon (same file as public/vaultix-icon.png)
  page.tsx              "/" landing page
  auth/page.tsx         "/auth" sign-in and profile step
  dashboard/
    layout.tsx          auth guard (SessionBootstrap), shell, welcome email trigger
    page.tsx archived/ categories/ priority/   each renders BookmarkContainer with a mode
    analytics/page.tsx  insights charts and PDF export
    account/page.tsx    profile, theme default, feedback form, delete account
  api/
    send-email/route.ts            feedback email to the owner
    delete-account/route.ts        self-service account deletion
    auth/welcome/route.ts          welcome email
    auth/account-status/route.ts   does this user id still exist
    auth/account-deleted/route.ts  webhook called by a Postgres trigger
components/
  BookmarkContainer.tsx  all bookmark state, CRUD, Supabase calls, modals (1025 lines)
  BookmarkCard.tsx       one card with 4 layouts, thumbnails, media theatre overlay
  Sidebar.tsx MobileSidebar.tsx MobileHeader.tsx   navigation
  Toast.tsx  LoadingLogo.tsx  Footer.tsx  LandingFeatures.tsx  AnalyticsChart.tsx
  CategoryFilter.tsx SearchBar.tsx (0 bytes, unused)  ChromaKeyVideo.tsx ImportanceBadge.tsx (unused)
lib/
  supabaseClient.ts     browser anon client (singleton)
  authSession.ts        session recovery, sign-out, returning-user flags, Google sign-in
  themePreferences.ts   theme storage keys and resolution
  ixEngine.ts           runIX(url, title): domain, tags, importance
  mailer.ts             shared nodemailer transporter (cached on globalThis)
  accountEmails.ts      deleted-account email builder and sender
  requestLocks.ts       in-memory per-instance locks
types/bookmark.ts       Bookmark type
supabase/
  migrations/20260401_send_deleted_account_email.sql   the only SQL in the repo
  README.md             webhook setup notes (partly wrong, V-065)
public/                 ex2.mp4 (6.4 MB hero video), vaultix-icon.png, robot-user.png
Local and untracked (gitignored): .env.local, .claude/, CLAUDE.md, docs/superpowers/, .next/, node_modules/
Config: next.config.ts (empty), tsconfig.json, eslint.config.mjs, postcss.config.mjs, tailwind.config.ts (dead: Tailwind 4 never loads it)
```

There is no `middleware.ts` or `proxy.ts`. Route protection is client-side only.

## 4. Routes: pages and API

### Pages

| Route | Auth | Purpose |
|---|---|---|
| `/` | public; redirects to `/dashboard` if a valid session exists | Landing page: hero video, "Open Your Vault" CTA, feature sections, footer; shows a one-time "account deleted" toast |
| `/auth` | public; redirects to `/dashboard` with a valid session unless `?profile=1` | Google sign-in button, then a display-name profile step; auto-starts Google OAuth for returning users with no session |
| `/dashboard` | client-side guard in `app/dashboard/layout.tsx` | "All" bookmarks (mode `all`; archived hidden) |
| `/dashboard/archived` | same | Archived bookmarks (mode `archived`) |
| `/dashboard/categories` | same | Filter by category `URL` or `Media` (mode `categories`) |
| `/dashboard/priority` | same | Filter by 1 to 3 stars (mode `priority`) |
| `/dashboard/analytics` | same | Insights: totals, growth chart, category split, "Generate Report" PDF |
| `/dashboard/account` | same | Profile (name, email), default theme, feedback form, delete account |
| `/icon.png` | public, static | Favicon. The only static route; all others are dynamic |

### API routes (all POST, all in `app/api/`)

| Route | Caller | Auth | Input | Does | Email |
|---|---|---|---|---|---|
| `/api/send-email` | account page feedback form (fire and forget) | none (V-002) | `{subject, body, userEmail, userName}` | nothing else | one mail to the owner's Gmail, `replyTo` = body `userEmail` |
| `/api/auth/welcome` | dashboard layout `runWelcome` on first session | `Authorization: Bearer <jwt>` via `supabaseAdmin.auth.getUser(token)` | none | after send, `updateUserById` sets `user_metadata.welcome_sent = true` | welcome mail to the user |
| `/api/delete-account` | account page after typing DELETE | Bearer JWT | none | sets `app_metadata.skip_account_deleted_email_webhook`, removes the user's media objects, `complaints` rows, `bookmarks` rows, then `auth.admin.deleteUser`; rolls back the flag on failure | farewell mail (non-blocking) |
| `/api/auth/account-deleted` | Postgres trigger via `pg_net` only | header `x-vaultix-webhook-secret` equals `ACCOUNT_DELETE_WEBHOOK_SECRET` | `{email, fullName?, name?, userId?}` | nothing | deleted-account mail to `payload.email` |
| `/api/auth/account-status` | `lib/authSession.ts` `validateStoredReturningUser` | none | `{userId}` | `auth.admin.getUserById`; always 200 `{exists:boolean}` | none |

Notes: `send-email` and `account-status` have no auth. Only `account-deleted` sets `runtime = "nodejs"`. In-memory locks (`welcome:<id>` 60 s, `delete-account:<id>` 60 s, `account-deleted-webhook:<id|email>` 300 s) are per serverless instance and do not give cross-instance safety.

## 5. Component trees

### Landing page (`app/page.tsx`, client component)

```
LandingPage
  LoadingLogo (fixed full-screen overlay while loading, plus a redundant inline copy)
  <section hero>
    desktop block (hidden md:flex): <video src=/ex2.mp4> + CTA "Open Your Vault"
    mobile block (md:hidden):       <video src=/ex2.mp4> + <h1> + CTA
  LandingFeatures (components/LandingFeatures.tsx, ~1156 lines, ~23 local components, 11 rendered)
    scroll-linked background, terminology block, four narrative sections (HybridRefinedSection),
    7-card "Technical Architecture" bento grid (BentoCard), final CTA -> onOpenVault
  Footer (static, 16 anchors all href="#")
  deleted-account toast (4.2 s)
```

### Auth page (`app/auth/page.tsx`, client component, uses `useSearchParams`)

```
AuthPage
  LoadingLogo overlay while auth starts
  no session:  login card with "Get Started with Google"
  session + ?profile=1: profile step (display name input, read-only Gmail, "Create account" button)
```

### Dashboard (`app/dashboard/layout.tsx`)

```
DashboardLayout (client)
  until ThemeProvider.isHydrated: LoadingLogo
  then:
    SessionBootstrap (renders nothing: auth guard, theme sync, welcome email)
    MobileHeader (sticky, mobile) -> opens MobileSidebar (slide-in drawer)
    Sidebar (hidden lg:block; collapsible; 5 nav links, Account, Logout)
    <main>{children}</main>
        bookmarks routes -> BookmarkContainer(mode)
            header: greeting, search input, Sort menu, View menu, theme toggle, "New Bookmark"
            sub-filters: priority stars (priority mode), category buttons (categories mode)
            list of BookmarkCard (viewType: cards | list | headlines | moodboard)
                PriorityStars, CategoryBadge, ActionButtons, ActionFooter, MediaPlaceholder,
                VideoPreview, PdfPreview, MediaTheatreOverlay (full-screen PDF iframe or video)
            add/edit modal, delete confirmation modal, Toast
        analytics -> page with AnalyticsChart (GrowthChart, DistributionChart), "Generate Report"
        account  -> page: Profile, Appearance (default theme), Report a Bug / Feedback, Danger Zone
```

## 6. State and data flow

- **No global store, no data library.** Each page owns its state with `useState` and calls `supabase` (browser anon client) directly.
- **Auth state**: the Supabase session lives in `localStorage` (PKCE OAuth flow: Google redirects back with a one-time `code` that the client exchanges, no tokens in the URL). Each guarded page validates it with `supabase.auth.getUser()` (a network call) and listens with `onAuthStateChange`.
- **Theme state**: `ThemeProvider` context (`theme`, `isHydrated`, `setTheme`, `toggleTheme`, `setDefaultTheme`, `syncThemeFromAccount`, `resetThemeToDefault`). Consumers: dashboard layout, account page, `BookmarkContainer`.
- **Bookmarks state**: `BookmarkContainer` holds `bookmarks`, `user`, add and edit form fields, `search`, `priorityFilter`, `categoryFilter`, `viewMode`, `sortBy`, menus, modals, toast. The add and edit forms share one `mediaFile` state. All four dashboard routes mount a fresh container, which refetches the whole vault (no pagination), and mode, search, category, archive and priority filtering are client-side.
- **Realtime**: `BookmarkContainer` channel `bookmarks-realtime` and analytics channel `analytics-sync` subscribe to `postgres_changes` on `public.bookmarks` with no filter.
- **Browser storage keys** (not DB): `vaultix-returning-user`, `vaultix-last-user-id` (local); `vaultix-account-deleted-notice` (session); `vaultix_welcome_checked_<id>`, `vaultix_welcome_pending_<id>` (session); `vaultix-default-theme` (local); `vaultix-session-theme` (session); legacy `vaultix-theme`; `vaultix-view-mode`, `vaultix-sort-mode` (local).
- **Server calls from the browser**: `POST /api/auth/welcome` (Bearer), `POST /api/delete-account` (Bearer), `POST /api/send-email` (Bearer), `POST /api/auth/account-status` (no auth). Everything else is browser to Supabase directly.

Supabase call map (browser): `auth.getUser/getSession/refreshSession/onAuthStateChange/updateUser/signOut/signInWithOAuth`; `from("bookmarks")` select (all rows, `created_at desc`), insert, update (archive, edit), delete; `from("complaints")` insert; `storage.from("media")` upload, getPublicUrl, remove; Realtime `postgres_changes`. No `.rpc(` calls, no joins, no other tables.

## 7. Flows, step by step

### 7.1 Google sign-in (first time)

1. `/` mounts: `getSession()` returns none. User clicks "Open Your Vault" (`handleOpenVault`). No session and not a returning user, so `router.push("/auth")`.
2. `/auth`: "Get Started with Google" runs `handleLogin`: `clearSessionThemeOverride()` then `startGoogleSignIn(origin + "/auth?profile=1")` (`supabase.auth.signInWithOAuth({provider:"google"})`).
3. Google redirects back to `/auth?profile=1` with a PKCE `code`; the Supabase client exchanges it and stores the session (no tokens in the URL).
4. `/auth` effect: `getSession` then `getUser`; with a valid session and `?profile=1` it fills `displayName` from `user_metadata.full_name | name | email prefix` and shows the profile step.
5. "Create account" (`handleCreateAccount`): `auth.updateUser({data:{full_name, name}})` only if the name changed, then `refreshSession()`, then `router.push("/dashboard")`.
6. Dashboard `SessionBootstrap` takes over (see 7.2 step 5 and 7.8).

### 7.2 Returning-user auto sign-in

1. After each validated session, `markReturningUser(userId)` sets `localStorage` `vaultix-returning-user = "true"` and `vaultix-last-user-id`. These flags are not cleared on sign-out.
2. `/` with a valid session: `getSession`, `getUser`, then `router.replace("/dashboard")`. Independently `onAuthStateChange` redirects on any non-null session, before `getUser` has validated it.
3. `/` with no session but the flag set: the CTA runs `validateStoredReturningUser()`: `POST /api/auth/account-status {userId}`. `exists:false` clears the flags (treated as new user). Otherwise `clearSessionThemeOverride()` and `startGoogleSignIn(origin + "/dashboard")`. The check fails open (any error counts as "exists").
4. `/auth` with no session and the flag set: the effect auto-starts Google OAuth (`beginReturningUserLogin`) with no loop guard.
5. `/dashboard`: `SessionBootstrap` acts only on `INITIAL_SESSION`. No session: `router.replace("/")`. Otherwise `getUser()`; on failure `recoverFromAuthError`, else `clearLocalAuthSession()` and `clearReturningUser()` then redirect to `/`. On success: `markReturningUser`, `syncThemeFromAccount(theme_preference)`, `runWelcome(session)`. Children render before this check finishes.

### 7.3 Sign-out

`Sidebar` or `MobileSidebar` logout: `signOutGracefully()` (`supabase.auth.signOut({ scope: "local" })`, so only this device is signed out), `clearSessionThemeOverride()`, then `window.location.href = "/"`. The returning-user flags remain, so the next "Open Your Vault" goes straight to Google (V-023).

### 7.4 Deleted-account recovery

1. Any auth call fails with a message matching `isDeletedAccountError` ("User from sub claim in JWT does not exist" and variants, English text only).
2. `recoverFromAuthError`: `clearReturningUser()`, `markDeletedAccountNotice()` (sessionStorage), `clearLocalAuthSession()` (`signOut({scope:"local"})`). A refresh-token error only clears the local session.
3. The caller redirects to `/`. Landing consumes the notice and shows the toast "Your account was deleted. Please create it again." for 4.2 s. `/auth` instead calls `router.replace("/")`.
4. A stale returning flag from another device is caught by `validateStoredReturningUser` (service-role `getUserById`).
5. After self-service deletion the app navigates to `/?deleted=true`; the landing page does not read that query parameter.

### 7.5 Theme system

- Keys: `localStorage["vaultix-default-theme"]` (account default, mirrored from `user_metadata.theme_preference`), `sessionStorage["vaultix-session-theme"]` (per-tab override set by the toggle), legacy `localStorage["vaultix-theme"]` (migrated once). Resolution: session override, then default, then `"dark"`.
- Pre-paint: an inline `<script>` in `app/layout.tsx` repeats the resolution and sets `data-theme` and the `.dark` class on `<html>` before first paint, so there is no flash. `<html suppressHydrationWarning>`.
- React: `ThemeProvider` initial state `resolveStoredTheme()`; `isHydrated` flips true one animation frame after mount, then it applies the theme to the document. The dashboard shows `LoadingLogo` until then.
- Sync: dashboard layout calls `syncThemeFromAccount` on `INITIAL_SESSION`; the account page calls `setDefaultTheme` then `updateUser({data:{theme_preference}})`; `BookmarkContainer` also writes the keys directly; its toggle uses `toggleTheme`.
- CSS: `:root` holds light variables, `.dark` overrides them, `@theme` exposes `themeBg`, `themeCard`, `themeText`, `themeMuted` and so on. **The Tailwind `dark:` variant is not wired to `.dark`**: it follows the OS setting, so about 33 `dark:` utilities (auth page, sidebar, analytics) ignore the in-app toggle (V-007).

### 7.6 Bookmarks: create, edit, delete, archive, priority, media and Storage

All in `components/BookmarkContainer.tsx` (browser, anon key, RLS decides access).

- **Create**: guard `title && (url || mediaFile) && user`. The form clears and the modal closes at once. An optimistic row `opt-<Date.now()>` appears (a blob URL for media). `runIX(url, title)` gives `domain` and `tags`. Category is `"Media+URL"`, `"Media"` or `"URL"` depending on `mediaFile` and `url` presence (not the ix category). Priority: `"Auto"` maps `ix.importance` (Critical/High to 3, Medium to 2, else 1), otherwise the chosen 1 to 3. If a file is present: `storage.from("media").upload("<slug>-<4 random chars>.<ext>", file)` then `getPublicUrl`. Then `from("bookmarks").insert({title,url,description,user_id,domain,category,media_url,priority,tags}).select().single()`. The optimistic row is replaced by the returned row; on error it is removed and a toast shows. An uploaded file is not removed when the insert fails.
- **Edit**: modal fills the `edit*` state. On save `runIX` recomputes `domain`, `tags`, auto priority and `category`. If `mediaFile` is set: remove the old object (awaited), upload the new one, get its URL. Then `update({title,url,description,domain,category,priority,tags,media_url}).eq("id", id)`. On error restore the saved row. Media can be replaced but never removed. The `mediaFile` state is reset only after a successful save, never when the modal closes (V-008).
- **Delete**: card opens a confirmation modal; `deleteBookmark(id)` removes the row optimistically, fires `storage.remove([path])` un-awaited when `media_url` has the `/storage/v1/object/public/media/` prefix, then `delete().eq("id", id)`. On error the row is re-added and the list refetched.
- **Archive / unarchive**: optimistic `is_archived` flip, then `update({is_archived}).eq("id", id)`; error toasts and refetches. No try/catch.
- **Priority**: `priority` int 1 to 3. The Priority page lists non-archived rows with `priority >= 1` and offers an exact-star filter; other pages do not show that filter.
- **Realtime**: INSERT (skip existing id, replace a matching `opt-` row by title and url, else prepend), UPDATE (replace by id), DELETE (filter out id).
- **Thumbnails and link target** (`BookmarkCard`): `media_url` (or a YouTube/Vimeo thumbnail in theory) is rendered as `<img>`; on error a placeholder, `<video>` preview or PDF `<iframe>` preview depending on `mediaType`, which is inferred from keywords in url, title and category (not from the file, V-010). Click: non-generic media or a direct `.mp4` opens the full-screen theatre overlay, otherwise `window.open(link)`. Link target: both url and media gives the URL; media only gives `media_url`; url only gives the URL with `https://` prepended unless it starts with `http`.

### 7.7 Categories, search, view types

- **Categories page**: two buttons, `URL` and `Media`, filter `b.category === categoryFilter`. There is no "All" button and `Media+URL` rows match neither button (V-032).
- **Search**: case-insensitive substring over `title`, `domain`, `category`, `tags` (not description or url), client-side, recomputed on every render.
- **Sort**: `date-desc`, `date-asc`, `name-asc`, `name-desc`. Persisted to `localStorage["vaultix-sort-mode"]` and `user_metadata.sort_preference`.
- **View types**: `cards`, `list`, `headlines`, `moodboard` (legacy `"grid"` maps to `cards`). Persisted to `localStorage["vaultix-view-mode"]` and `user_metadata.view_preference`. The view picks a grid class and is passed to `BookmarkCard` as `viewType`.
- Mobile detection in cards uses a per-card `resize` listener at 768 px.

### 7.8 Analytics and PDF export (`app/dashboard/analytics/page.tsx`)

1. Mount: `getUser`, then `from("bookmarks").select("*").eq("user_id", user.id)` (the fetch runs from two effects, so twice).
2. Client-side aggregation: total, priority-3 count, an adaptive window (7, 30, 90, 180 or 365 days from the oldest bookmark), daily buckets, category counts. Charts: `GrowthChart`, `DistributionChart` (`components/AnalyticsChart.tsx`).
3. Realtime channel `analytics-sync` re-runs the whole fetch on every bookmark change.
4. "Generate Report": dynamic `import("jspdf")` and `import("html-to-image")`, `toPng(dashboardRef, pixelRatio 2)`, one A4 portrait page scaled to page width, saved as `VaultIX-Insights.pdf`. Errors only reach `console.error`.

### 7.9 Feedback or complaint submission and email

1. Account page, "Report a Bug / Feedback": the form posts once to `POST /api/send-email` with the Bearer token and `{subject, body}`.
2. The route is authenticated (missing or invalid token gives 401). Subject is limited to 200 characters and body to 5000 (400 otherwise). A user may send at most 5 reports per hour (counted from `complaints`, 429 beyond that).
3. The route inserts the `complaints` row server-side with the service role: `user_id` and `user_email` come from the verified token and `status` from the column default (`pending`). The browser no longer inserts into `complaints`.
4. It then mails the report to `FEEDBACK_TO_EMAIL` (user input escaped, `replyTo` = the verified email). A failed mail does not fail the request.
5. The app never reads `complaints`; the owner reads it in the Supabase dashboard.

### 7.10 Welcome email

1. Dashboard `runWelcome(session)` runs after a validated `INITIAL_SESSION`. It skips if sessionStorage has `vaultix_welcome_checked_<id>` or `..._pending_<id>`, or a module-level `Set` has the id.
2. It POSTs `/api/auth/welcome` with the Bearer token; on 401 it refreshes the session and retries once, then reschedules itself up to 2 more times (`1200 * (attempt + 1)` ms). A 2xx sets the "checked" key.
3. Server: verify JWT, return "already sent" if `user_metadata.welcome_sent`, take the in-memory lock, build HTML, `sendMail`, then `updateUserById` with `welcome_sent: true` (a failed update is only logged). First-time detection is therefore only this flag, which the user can write themselves.

### 7.11 Self-service account deletion

1. Account page: user types `DELETE` (checked in the browser only), the page gets the session token and POSTs `/api/delete-account`.
2. Server order (P2): verify JWT, lock, set `app_metadata.skip_account_deleted_email_webhook = true`, read the user's `media_url` object names (500 if unreadable), delete `complaints` rows, `auth.admin.deleteUser`. Once the account is gone each step logs its own failure and never stops the next: delete `bookmarks` rows, remove the Storage objects that no other user's bookmark references, send the farewell mail. A failure before or at the auth step restores the app_metadata flag and returns 500 with nothing lost (bookmarks and files are still there).
3. Client on success: `sessionStorage.clear()`, `clearReturningUser()`, `clearLocalAuthSession()`, `window.location.href = "/?deleted=true"`.
4. The `after delete on auth.users` trigger still fires, sees the skip flag in `old.raw_app_meta_data` and exits without calling the webhook.

### 7.12 Admin deletion: SQL trigger to webhook

1. An admin deletes the user in the Supabase dashboard. Trigger `vaultix_account_deleted_email_trigger` (**BEFORE DELETE** on `auth.users`, per row) runs `public.notify_vaultix_account_deleted()` (plpgsql, security definer, `search_path=''`), defined in `supabase/migrations/20261125_03_account_deleted_webhook_vault.sql`.
2. It returns OLD early if `old.email` is null or the skip flag is `'true'`. Otherwise it reads the webhook URL and secret from Supabase Vault (`vault.decrypted_secrets`: `vaultix_account_deleted_webhook_url`, `vaultix_account_deleted_webhook_secret`), gathers the user's media object names while the bookmark rows still exist (BEFORE DELETE), and calls `net.http_post` with header `x-vaultix-webhook-secret` and body `{userId, email, fullName, mediaPaths}`. A missing secret or any error only raises a warning: the deletion is never blocked.
3. The route checks the secret in constant time, removes the media objects no other user references (an invalid path is skipped and counted), sends the "account deleted" mail, returns 200.
4. `bookmarks` and `complaints` rows go with the user through the `ON DELETE CASCADE` foreign keys (`20261125_02`). A domain change is one `vault.update_secret` on the URL secret, no code edit (see `supabase/README.md`).

## 8. Inferred data model

The real schema is not in the repo (only the one trigger migration). Everything below is inferred from code; the owner is to run `docs/superpowers/audit/schema-export.sql` and supply the result.

### Table `public.bookmarks`

| Column | Type (inferred) | Notes |
|---|---|---|
| `id` | uuid or text | DB default; optimistic ids use the prefix `opt-` |
| `user_id` | uuid | client-supplied on insert; owner of the row |
| `title` | text | required on create |
| `url` | text, nullable | stored raw; edit can write `""` where create writes `null` |
| `description` | text | `""` when empty |
| `domain` | text | derived by `runIX`; `""` if URL parse fails |
| `category` | text | written only as `URL`, `Media`, `Media+URL` (a media-kind flag, not the ix category) |
| `priority` | int 1 to 3, nullable | the only importance column |
| `media_url` | text, nullable | full public Storage URL; path re-derived by string slicing |
| `tags` | text[] (or jsonb) | from `runIX`; searched, never displayed |
| `is_archived` | bool | insert omits it, so a DB default is assumed |
| `created_at` | timestamptz | DB default |
| `updated_at` | timestamptz? | in the TS type only; never written or read |

### Table `public.complaints`

Columns written by the client: `user_id`, `user_email`, `subject`, `body`, `status` (`"pending"`). `id` and `created_at` are presumed. The app only inserts (and deletes on account deletion); nothing reads it.

### Storage bucket `media`

Public bucket. Flat object names `<slug-of-title>-<4 random base36 chars>.<ext>` (no per-user folder). Public URL prefix `/storage/v1/object/public/media/`. Used by browser upload, browser remove (edit and delete) and server remove (account deletion).

### Auth metadata

| Where | Keys |
|---|---|
| `user_metadata` | `full_name`, `name`, `theme_preference`, `view_preference`, `sort_preference`, `welcome_sent` (user-writable) |
| `app_metadata` | `skip_account_deleted_email_webhook` (server-set during self-deletion); Supabase-managed `provider`, `providers` |
| `auth.users` columns used by SQL | `id`, `email`, `raw_app_meta_data`, `raw_user_meta_data` |

There is no `profiles` table in any query; profile data lives in auth metadata.

### SQL objects (in `supabase/migrations/20260401_send_deleted_account_email.sql`)

- Extension `pg_net` (created `with schema extensions`).
- Function `public.notify_vaultix_account_deleted()`: plpgsql, security definer, `search_path=public`, no exception handler.
- Trigger `vaultix_account_deleted_email_trigger`: AFTER DELETE ON `auth.users` FOR EACH ROW. Hand-written, not a Supabase "Database Webhook".
- Realtime: `postgres_changes` `*` on `public.bookmarks` is used by two pages.

### Still unknown (needs the live schema)

RLS enabled and exact policies on `bookmarks`, `complaints` and Storage `media`; FKs from `bookmarks.user_id` and `complaints.user_id` to `auth.users` and their `ON DELETE` action; column types, defaults, NOT NULL, lengths and check constraints; indexes (at least `bookmarks(user_id, created_at)` is wanted); Realtime publication membership and replica identity; other tables, views, functions, triggers (any `updated_at` trigger, any `profiles`); the live body of `notify_vaultix_account_deleted` and whether its URL and secret match the repo; PostgREST `max-rows` (default 1000); GoTrue merge behaviour of `updateUserById`.

## 9. Env vars

Names only; values live in `.env.local` (never read or printed) and in Vercel. `.env.example` lists all six.

| Variable | Used by | Exposure |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `lib/supabaseClient.ts`; admin clients in `account-status`, `welcome`, `delete-account` routes | public |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `lib/supabaseClient.ts` | public by design (RLS protects data) |
| `SUPABASE_SERVICE_ROLE_KEY` | admin clients in `app/api/auth/account-status`, `app/api/auth/welcome`, `app/api/delete-account` | server only |
| `GMAIL_USER`, `GMAIL_PASS` | `lib/mailer.ts` (used by `accountEmails.ts`), `welcome/route.ts`, `send-email/route.ts` | server only |
| `ACCOUNT_DELETE_WEBHOOK_SECRET` | `app/api/auth/account-deleted/route.ts`; the same value must be in the Postgres function (currently hard-coded in the migration) | server only |

The owner's recipient address for feedback mail is hard-coded in `send-email/route.ts`; it has no env var.

## 10. External services

| Service | Use |
|---|---|
| Supabase | Auth (Google OAuth, admin API), Postgres, Storage `media`, Realtime, `pg_net` |
| Google OAuth | sign-in provider via Supabase |
| Gmail SMTP (nodemailer, `service:"gmail"`) | welcome, feedback, deleted-account mail; shared quota (about 500 per day for consumer Gmail) |
| Vercel | hosting and deploys of `main`; the webhook URL in the SQL points at a Vercel host (`vault-ix-ten.vercel.app` in the SQL, while docs say `vaultix-sk.vercel.app`) |
| GitHub | repo `sravankumar0103/VaultIX` (PUBLIC) |
| `www.google.com/s2/favicons` | favicons for bookmark cards and landing demo cards (third-party call) |

## 11. Build and verify

Status as of 25 Nov 2026 on `codebase-cleanup`.

| Task | Command | Status |
|---|---|---|
| Lint | `npm run lint` | fails, exit 1: 111 problems (58 errors, 53 warnings) |
| Type check | `npx tsc --noEmit` | clean (there is no `typecheck` script) |
| Build | `npm run build` | passes (about 17 s); every page dynamic; Node 26 `DEP0205` warning from the toolchain |
| Dependency audit | `npm audit --omit=dev` | 14 vulnerabilities (2 critical: next 16.1.6, jspdf <=4.2.0; 6 high; 6 moderate) |
| Dev server | `npm run dev` | ask the owner to start it; never start it yourself |
| Tests | none | no test suite exists; "verified" means lint plus tsc plus build plus manual `vaultix-ui-check` flows |

Hard facts for verifying changes: UI changes must work at 390 px and in both themes; migrations are run by the owner by hand and must never be described as "ran"; webhook flows cannot be tested on localhost (Supabase cannot call it).

## 12. Known traps

- **RLS is the only data protection.** The browser uses the anon key; a client-side `.eq()` is not a boundary. Policies are not in the repo.
- **Server-only secrets**: `SUPABASE_SERVICE_ROLE_KEY`, `GMAIL_*`, `ACCOUNT_DELETE_WEBHOOK_SECRET` must never reach a client component or a `NEXT_PUBLIC_*` variable.
- **Never read, print or edit `.env.local`.** New variables go in `.env.example` with placeholders and need owner approval.
- **The committed webhook secret** in `supabase/migrations/20260401_send_deleted_account_email.sql` sits in a public repo (V-001). Do not copy it anywhere.
- **Tailwind 4 ignores `tailwind.config.ts`.** There is no `@custom-variant dark`, so `dark:` utilities follow the OS, not the app theme (V-007).
- **Per-instance locks**: `lib/requestLocks.ts` locks do not work across Vercel instances.
- **A deleted bookmark's media must also be removed from the `media` bucket** (the current code removes it before the row delete and ignores errors, V-009).
- **Shared `mediaFile` state** in `BookmarkContainer` is reset only after a successful save (V-008).
- **`BookmarkCard` declares components inside its render**, so iframes and videos remount on every parent render (V-011).
- **`onAuthStateChange` callbacks that await Supabase calls can deadlock** (dashboard layout, V-022); `ThemeContext` functions change identity every render and re-subscribe that listener (V-029).
- **Two shells on Windows**: Bash is Git Bash (POSIX), PowerShell is 5.1 (no `&&`, no `?:`). Do not mix syntax.
- **No Supabase calls to localhost**: the admin-deletion webhook needs a public URL.
- **Dead files that look real**: `CategoryFilter.tsx` and `SearchBar.tsx` are empty; `ChromaKeyVideo.tsx` and `ImportanceBadge.tsx` are unused; `LandingFeatures.tsx` has about 300 lines of unused components; `html2canvas`, `resend`, `@supabase/auth-helpers-nextjs` are installed but unused.
- **Git rules**: never commit on `main`; no `Co-Authored-By` trailers; commit only when asked, by pathspec; the Claude rule files (`CLAUDE.md`, `.claude/`, `docs/superpowers/`) are gitignored and stay local.
- **When a doc and the code disagree, the code is right.** `README.md` still names html2canvas and claims a schema in `supabase/`; `supabase/README.md` mentions placeholders the SQL does not have.
