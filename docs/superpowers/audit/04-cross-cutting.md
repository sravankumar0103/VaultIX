# VaultIX cross-cutting audit (04)

Date: 2026-11-25. Branch: `codebase-cleanup`. Read-only audit: no project file was modified except this report.
`.env.local` was not read. No packages installed or updated. `npm run build` wrote `.next/` (gitignored).

Legend: severity Critical/High/Medium/Low. Size S (under 1 h, a few lines), M (a few hours, several files), L (a day or more).

---

## 1. Toolchain health

| Command | Result |
|---|---|
| `npm run lint` | **exit 1**: `111 problems (58 errors, 53 warnings)` |
| `npx tsc --noEmit` | **exit 0**, no output |
| `npm run build` | **exit 0**, `Compiled successfully in 17.4s`, 7 static pages generated. Only warning: `(node:816) [DEP0205] DeprecationWarning: module.register() is deprecated` (Node 26 vs Next toolchain, not project code) |

Build route table (Next 16.1.6 Turbopack prints no First Load JS column):

```
Route (app)
 f /   f /_not-found   f /api/auth/account-deleted   f /api/auth/account-status   f /api/auth/welcome
 f /api/delete-account   f /api/send-email   f /auth   f /dashboard   f /dashboard/account
 f /dashboard/analytics   f /dashboard/archived   f /dashboard/categories   f /dashboard/priority
 o /icon.png      (f = dynamic, o = static)
```

Every page is dynamic; only `/icon.png` is static. Cause: `app/layout.tsx:5` `export const dynamic = "force-dynamic"` (CC-13).

Chunk sizes from `.next/static/chunks` (the only size evidence available): `.next/static` = 3.7 MB. Largest: 418 KB (`e25680e07b77515b.js`: jspdf, html2canvas, purify; lazy-loaded from analytics), 364 KB (`c5b480ac5a855a5d.js`: recharts), 198 KB (`adabfc2d4bff09a9.js`: html2canvas), three ~311 KB chunks containing supabase (probably stale files from earlier builds in `.next`, not verified). Landing and dashboard pages are client components, so most JS ships on first load.

### Lint breakdown (58 errors, 53 warnings)

Errors by rule (from `npx eslint -f json`):

| Rule | Count | Where |
|---|---|---|
| `react-hooks/static-components` (Cannot create components during render) | 25 | `components/BookmarkCard.tsx:395,402,409,422,430,455,456,461,489,491,526,527,529,532,563,565,568,605,612,619,629,633,643,644,649` |
| `@typescript-eslint/no-explicit-any` | 23 | see section 7 |
| `react-hooks/purity` (Math.random in render) | 8 | `components/LandingFeatures.tsx:541,542,856,859,861` (two columns on some lines) |
| `react-hooks/set-state-in-effect` | 2 | `components/ChromaKeyVideo.tsx:119`, `components/LoadingLogo.tsx:17` |

Warnings (53): 36 `no-unused-vars` (listed in section 4), 8 `@next/next/no-img-element` (`BookmarkCard.tsx:371,419,476,497,548,581`, `LandingFeatures.tsx:927,1066`), 2 `react-hooks/exhaustive-deps` (`app/dashboard/analytics/page.tsx:41,197`), 1 `no-unused-expressions` (`BookmarkContainer.tsx:936:27`, ternary used as a statement). Other unused: `app/page.tsx:41 desktopGainRef`, `app/page.tsx:128 e`, `app/page.tsx:223,225,241,247 _`, `BookmarkCard.tsx:85 error`, `BookmarkCard.tsx:97 mediaLink`, `BookmarkContainer.tsx:136 err`, `LandingFeatures.tsx:245 icon`.

---

## 2. Dependencies

Proof: a grep of every import statement and `import()` in `app components lib types`, plus a targeted grep for each package name across `app components lib types README.md supabase .env.example`.

| Package | Imported by | Verdict |
|---|---|---|
| `next`, `react`, `react-dom` | everywhere | used |
| `@supabase/supabase-js` | `lib/supabaseClient.ts:1`, 3 API routes, `app/dashboard/layout.tsx:6` (type) | used |
| `framer-motion`, `lucide-react` | 11 files each | used |
| `recharts` | `components/AnalyticsChart.tsx:15` | used; heavy (7.6 MB installed, ~364 KB chunk), not dynamically imported by the page |
| `jspdf` | `app/dashboard/analytics/page.tsx:48` dynamic import | used, lazy |
| `html-to-image` | `app/dashboard/analytics/page.tsx:49` dynamic import | used, lazy |
| `nodemailer` | `lib/mailer.ts:1`, `app/api/auth/welcome/route.ts:3`, `app/api/send-email/route.ts:1` | used (3 separate transporters, CC-10) |
| **`resend`** | no import anywhere (`grep -rni resend app components lib README.md supabase .env.example` is empty) | **unused**; pulls vulnerable `svix`/`uuid` |
| **`@supabase/auth-helpers-nextjs`** | no import anywhere. `package-lock.json:1315` has `deprecated: Package no longer supported` | **unused and deprecated** |
| **`html2canvas`** | no direct import; README.md:33 claims it does exports but code uses `html-to-image` | **unused directly**. `jspdf` lists it under `optionalDependencies` (`node_modules/jspdf/package.json:44`), so it stays installed via jspdf |

Overlaps: html2canvas vs html-to-image (only html-to-image used); resend vs nodemailer (only nodemailer used).
`@types/*`: `@types/node`, `@types/nodemailer`, `@types/react`, `@types/react-dom` are all in `devDependencies`: correct, nothing to move. Missing: an `engines` field (README says Node 20+).

### npm outdated
Minor/patch behind: supabase-js 2.95.3 to 2.119.2, framer-motion 12.34 to 12.43, recharts 3.7 to 3.11, tailwindcss and @tailwindcss/postcss 4.1.18 to 4.3.5, jspdf 4.2.0 to 4.2.1, nodemailer 8.0.1 to 8.0.11, next 16.1.6 to 16.4.6. Majors available: eslint 10, lucide-react 1.79 (0.574 now), framer-motion 14, nodemailer 10, typescript 7, @types/node 26.

### npm audit --omit=dev
`14 vulnerabilities (6 moderate, 6 high, 2 critical)`.
- critical: `next` 16.1.6 (server-component DoS, middleware/proxy bypass, null-origin CSRF, image optimizer DoS, cache poisoning; fixed by 16.4.6, non-major) and `jspdf` <=4.2.0 (PDF object injection, HTML injection; fixed by 4.2.1).
- high: `nodemailer` (SMTP/CRLF injection, allow-list bypass; advisories reach <=9.1.0, so only the 10.x major clears all), `ws`, `nanoid`, `postcss`, `sharp`, `source-map-js` (transitive).
- moderate: `dompurify` (via jspdf), `fflate`, `baseline-browser-mapping`, `uuid`, `svix`, `resend` (the last three vanish when `resend` is removed).
Changing packages needs owner approval (CLAUDE.md).

---

## 3. Dead files and assets

`git ls-files` = 56 tracked files. `next-env.d.ts` and `tsconfig.tsbuildinfo` exist on disk but are **not tracked** and correctly ignored (`git check-ignore -v` returns `.gitignore:42` and `:41`). `.env.local`, `.next/`, `node_modules/` are untracked. No generated files are tracked. (Uncommitted: `.gitignore` adds `/CLAUDE.md`, `/.claude/`, `/docs/superpowers/`.)

Files with no importer (grep of the name across `app components lib types README.md supabase`, including `import()`):

| File | Evidence | Verdict |
|---|---|---|
| `components/CategoryFilter.tsx` | 0 bytes (`wc -c`); only `BookmarkContainer.tsx:55,760` mention a `categoryFilter` state variable | dead, empty |
| `components/SearchBar.tsx` | 0 bytes; no reference anywhere | dead, empty |
| `components/ChromaKeyVideo.tsx` (165 lines) | `grep -rni chromakey app components lib` hits only its own file; 1 lint error (`:119`) | dead |
| `components/ImportanceBadge.tsx` (21 lines) | no importer; its levels duplicate `ix.importance` strings in `BookmarkContainer.tsx:319,469` | dead |
| `types/bookmark.ts:5` `ImportanceLevel` | no reference | dead type |
| `tailwind.config.ts` | Tailwind 4 does not load it: `grep -n "@config" app/globals.css` is empty | dead (CC-04, CC-31) |

`public/` assets:
- `public/ex2.mp4` (6.4 MB): `app/page.tsx:335,431` (two video elements, same source). Used.
- `public/robot-user.png` (278 KB): `components/LandingFeatures.tsx:1038` only (64 px demo favicon). Used, oversized.
- `public/vaultix-icon.png` (637 KB): `app/layout.tsx:12,15`, `components/Footer.tsx:22`, `BookmarkCard.tsx:80`, `LandingFeatures.tsx:883,1022`, README.md:2. Used. **`app/icon.png` is byte-identical** (md5 `fe4ae51ac6012b060616cd865760156a` for both), so the favicon is declared twice at 637 KB.
- `app/layout.tsx:13` references `/vaultix-icon.svg`, which **does not exist** in `public/` (404 on every page load).
- No CSS `url()` references (`grep -n "url(" app/globals.css` is empty). No SQL or email HTML references an asset.

---

## 4. Unused exports (lib/, components/, types/)

Method: for each export, `grep -rwln NAME app components lib types` excluding its own file.

| Export | Outside importers | Verdict |
|---|---|---|
| `lib/authSession.ts:30 markDeletedAccountNotice` | none (used inside `recoverFromAuthError` at line 62) | unexport |
| `lib/authSession.ts:116 getLastReturningUserId` | none (used inside `validateStoredReturningUser` at line 125) | unexport |
| `lib/themePreferences.ts:4 DEFAULT_THEME_KEY`, `:5 SESSION_THEME_KEY` | none | unexport |
| `types/bookmark.ts:5 ImportanceLevel` | none | delete |
| `ChromaKeyVideo`, `ImportanceBadge` default exports | none | delete files |

All other lib exports (`runIX`, `getMailTransporter`, `tryAcquireRequestLock`, `releaseRequestLock`, `sendAccountDeletedEmail`, `isTheme`, `getStoredDefaultTheme`, chart components, `useTheme`, ...) have importers.

Unused locals (lint warnings), safe to delete: `LandingFeatures.tsx` has 9 unused imports (`useState, Lock, Zap, ChevronRight, Users, Send, Fingerprint, Activity, Key`) and **12 unused component functions** (`AtmosphericOrbVisualizer:453, AtmosphericVisualizer:457, MultiDeviceSyncVisualizer:615, SyncGridVisualizer:620, RadarSearchVisualizer:657, BrainVisualizer:693, SyncVisualizer:713, SearchVisualizer:731, UniversalStoreVisual:870, RefinedCardVisualizer:875, FindFasterVisual:965, FileCascade:1009`), about 310 of its 1156 lines. `BookmarkContainer.tsx:3,4,13-17,20` unused imports (`Suspense, useSearchParams, Clock, ArrowUp, ArrowDown, AArrowUp, AArrowDown, Eye`). `analytics/page.tsx:10,13,14` (`Globe, ShieldCheck, Search`).

---

## 5. Cross-file duplication

| Thing | Copies (file:line) | Note |
|---|---|---|
| Supabase **admin** client | `app/api/auth/account-status/route.ts:4`, `app/api/auth/welcome/route.ts:15`, `app/api/delete-account/route.ts:8` | identical options (`autoRefreshToken: false, persistSession: false`); each uses `process.env.X!` |
| Supabase **anon** client | only `lib/supabaseClient.ts:6` | single copy, fine |
| Nodemailer transporter | `lib/mailer.ts:9` (cached on globalThis, used by `accountEmails.ts`), `app/api/auth/welcome/route.ts:6`, `app/api/send-email/route.ts:4` | two routes bypass the shared `getMailTransporter()` |
| `from: "VaultIX" <GMAIL_USER>` | `accountEmails.ts:79`, `welcome/route.ts:52`, `send-email/route.ts:17` | |
| Email HTML shell (card, dark-mode CSS, logo) | `lib/accountEmails.ts:17-71`, `app/api/auth/welcome/route.ts:55-~125`, `app/api/send-email/route.ts:21-75` | same CSS repeated; accent `#8b5cf6` in two, `#9C27B0` in send-email:44; footers differ |
| Bearer-token auth check | `welcome/route.ts:23-34`, `delete-account/route.ts:26-39` | same 12 lines |
| Storage path from `media_url` | `components/BookmarkContainer.tsx:389-393`, `:495-499`, `app/api/delete-account/route.ts:80-87` | the `/storage/v1/object/public/media/` literal x3 |
| Upload file-name generation | `BookmarkContainer.tsx:335-341`, `:503-507` | slug + `Math.random().toString(36)` x2 |
| Mobile detection | `components/BookmarkCard.tsx:25-33` (resize listener **per card**), `app/page.tsx:255` (`innerWidth < 768`, one-shot), `app/page.tsx:103-104` (touch detection) | |
| Session bootstrap (getSession, getUser, recover, markReturningUser, redirect) | `app/page.tsx:151-200`, `app/auth/page.tsx:53-110`, `app/dashboard/layout.tsx:122-157`; shorter variants `BookmarkContainer.tsx:106-136`, `analytics/page.tsx:72` | the recover / clearLocalAuthSession / clearReturningUser ladder is copy-pasted |
| Theme preference handling | `app/layout.tsx:30-52` (inline script re-implements `themePreferences.ts` keys and the legacy `vaultix-theme` migration), `BookmarkContainer.tsx:116-126` (writes `vaultix-default-theme`, reads `vaultix-session-theme` by hand: same as `ThemeContext.syncThemeFromAccount`), `dashboard/layout.tsx:147-152` already calls `syncThemeFromAccount` | |
| Date formatting | `analytics/page.tsx:140,147` (identical options), `BookmarkCard.tsx:99` | minor |
| Toast | `components/Toast.tsx` (used `BookmarkContainer.tsx:1017`, auto-dismiss 3000 ms) plus its own timer `BookmarkContainer.tsx:78-81` (3000 ms, second timer); `app/dashboard/account/page.tsx:54-58,443-456` (inline toast UI, 3500 ms, timer never cleared) | two UIs, three timers |
| Sidebar vs MobileSidebar | `navItems` `Sidebar.tsx:32-38` = `MobileSidebar.tsx:31-37`; `handleLogout` `:40-47` = `:39-46`; active-link logic `:92-94` = `:87-89`; logo header `:75-77` = `:73-75`; `isLoggingOut` + `LoadingLogo` | layouts genuinely differ: share data and logic, keep markup apart |
| `ix.importance as string` | `BookmarkContainer.tsx:319,469` | same cast twice |

---

## 6. Consistency

**Semicolons/quotes** (no Prettier config, no `.editorconfig`): most `lib/` and dashboard files are no-semicolon, double-quote, 2-space. Semicolon files (count of lines ending in `;`): `app/page.tsx` (133), `app/auth/page.tsx` (77), `components/ChromaKeyVideo.tsx` (62), `BookmarkCard.tsx` (44), `LandingFeatures.tsx` (38), `app/layout.tsx` (17), `send-email/route.ts` (9), `Footer.tsx` (6). Single-quote imports: `send-email/route.ts:1,2`, `Footer.tsx`, `LandingFeatures.tsx`. `app/dashboard/account/page.tsx` uses 4-space indent where everything else uses 2. `app/api/auth/welcome/route.ts` mixes both styles in one file (`:6-12` semicolons and single quotes, `:21+` none).

**Imports**: `app/dashboard/page.tsx:3` uses `../../components/BookmarkContainer`; `app/layout.tsx:3` uses `./ThemeContext`; the rest use `@/`. The UI rule says prefer `@/`.

**Folder organisation**: `app/ThemeContext.tsx` is a context/provider living in `app/`; `components/BookmarkContainer.tsx:31` imports `@/app/ThemeContext` (component layer importing from the route layer). Move to `components/` or `lib/`; CLAUDE.md names the path, so update it in the same task.

**"use client"**: unnecessary on `app/dashboard/archived/page.tsx`, `categories/page.tsx`, `dashboard/page.tsx` (they only render `<BookmarkContainer>`; `priority/page.tsx` has no directive and proves it works) and `components/Footer.tsx` (no state or handlers, only `new Date().getFullYear()`). `BookmarkCard.tsx` uses hooks without the directive and works only because its parent is a client component (implicit; declare it).

**Naming**: components PascalCase, lib camelCase: fine. localStorage keys are `vaultix-*` kebab-case but some live in `lib/` constants and some inline (`BookmarkContainer.tsx:204,214,262,270`, `app/page.tsx:332`). DB columns snake_case in `types/bookmark.ts`, camelCase in React state: acceptable.

**API error handling** (CC-27): `account-deleted` returns 500 when env is missing, 400 on invalid JSON, 401 on a bad secret, 500 on send failure, and takes a lock. `account-status` has no auth and replies `{exists:true}` with 200 even on error (fail-open). `welcome` and `delete-account` return `{error}` with 401/500; welcome returns `{success:true,message}` for "already in progress"; delete-account returns 409. `send-email` has no auth, no validation, and `catch (err: any)`. Only `account-deleted` sets `export const runtime = "nodejs"`.

---

## 7. Type safety

**`any` (23, all lint errors)**
- `app/api/send-email/route.ts:81` `catch (err: any)`
- `app/dashboard/analytics/page.tsx:28` `useState<any>`, `:105` `(min: Date, b: any)`, `:136` `growthMap: any`, `:160` `distMap: any`
- `app/page.tsx:50,51,58,59` `(video as any).__audioConnected / __gainNode` (expando on an HTMLVideoElement), `:113` `(window as any).webkitAudioContext`
- `components/AnalyticsChart.tsx:19` tooltip props, `:38` and `:83` `data: any[]`
- `components/BookmarkContainer.tsx:208` `saved as any`, `:236` `catch (err: any)`, `:264` `savedSort as any`, `:370` `catch (err: any)`, `:664` `s.id as any`, `:693` `v.id as any`, `:936` `val as any`
- `components/LandingFeatures.tsx:245,293` props typed `any`
- `components/LoadingLogo.tsx:46` `"easeInOut" as any`

**`as` casts that hide nullability**: `BookmarkCard.tsx:97` `bookmark.media_url as string` (nullable), `:101,329,354,414` `cardLink as string` (can be null or undefined from the ternary at `:90-95`), `:395,402,489,491,605,612` `(bookmark.url || bookmark.media_url) as string`. `BookmarkContainer.tsx:164,186,367` `payload.new as Bookmark`, `:319,469` `ix.importance as string`. `delete-account/route.ts:45` `as Record<string, unknown>`, `:88` `.filter(Boolean) as string[]`. `lib/mailer.ts:3` and `lib/requestLocks.ts:1` `globalThis as ...` (acceptable pattern). `app/page.tsx:115` `new Ctor() as AudioContext`.

**`!` non-null assertions (11)**: `lib/supabaseClient.ts:3,4`; `account-status/route.ts:5,6`; `welcome/route.ts:16,17,48 (user.email!)`; `delete-account/route.ts:9,10,42 (user.email!)`. `user.email` can be null (phone or anonymous users), so `sendMail` would get `to: undefined`. Env assertions should be validated once in one module that throws a clear error.

**`@ts-ignore`, `@ts-expect-error`, `eslint-disable`**: none (`grep -rnE "@ts-|eslint-disable" app components lib types` is empty).
Other: `types/bookmark.ts` marks `description?`, `category?`, `domain?` optional while code treats them as strings; DB nullability could not be checked (no schema export provided).

---

## 8. Circular imports

None. Import edges (from the full grep of relative and `@/` imports): `lib/authSession -> lib/supabaseClient`; `lib/accountEmails -> lib/mailer`; `app/ThemeContext -> lib/themePreferences`; `components/ChromaKeyVideo -> components/LoadingLogo`; `components/BookmarkContainer -> BookmarkCard, Toast, LoadingLogo, app/ThemeContext, lib/*, types/bookmark`; `BookmarkCard -> types/bookmark`; `Sidebar` and `MobileSidebar -> lib/authSession, lib/themePreferences, LoadingLogo`; pages -> components/lib. Every leaf (`lib/supabaseClient`, `lib/mailer`, `lib/themePreferences`, `lib/requestLocks`, `types/*`, `LoadingLogo`) imports nothing from `app/` or `components/`, so no cycle can close. The only layering oddity is components importing `app/ThemeContext` (CC-26).

---

## 9. Config

- `next.config.ts`: empty object. No `images` config (external thumbnails and favicons use raw `<img>`: 8 `no-img-element` warnings; acceptable for arbitrary remote hosts). No `headers()`: no CSP, `X-Frame-Options`/`frame-ancestors`, `Referrer-Policy`, `Permissions-Policy`. `reactStrictMode` is true by default in the App Router.
- `app/layout.tsx:5` `dynamic = "force-dynamic"` at root forces all routes dynamic (CC-13).
- `tsconfig.json`: `target: ES2017` (Next default; ES2022 would drop needless downlevelling; no actual bug); `baseUrl: "."` is redundant with `paths` in TS 5 and has trailing whitespace; `strict: true` good; no `noUnusedLocals`, which would have caught CC-12.
- `eslint.config.mjs`: `core-web-vitals` + `typescript` presets only, no custom rules; lint currently fails (CC-07). `lint` script is plain `eslint` (fine for flat config).
- `tailwind.config.ts`: v3 format (`darkMode: "class"`, `content`). **Tailwind 4 ignores it** unless `@config` is declared in CSS; `app/globals.css:1` is only `@import "tailwindcss";` with no `@config` and no `@custom-variant`. The compiled CSS shows `dark:` utilities inside `@media (prefers-color-scheme:dark)` (`.next/static/chunks/06d9aaba5e7297c3.css`: `@media (prefers-color-scheme:dark){.dark\:border-rose-500\/20{...`). So the in-app toggle (`.dark` class set at `app/layout.tsx:49` and in `lib/themePreferences.ts`) does not drive the 33 distinct `dark:` utilities (CC-04).
- `postcss.config.mjs` fine. `package.json`: no `engines`, no `typecheck` script (documented in GOTCHAS).
- `.env.example` covers every variable the code reads (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `GMAIL_USER`, `GMAIL_PASS`, `ACCOUNT_DELETE_WEBHOOK_SECRET`); the owner recipient hard-coded at `send-email/route.ts:18` has no variable.

---

## Findings

Ranked by value and risk (security first, then user-visible bugs, then maintainability).

### High

**CC-01 | High | Security | `supabase/migrations/20260401_send_deleted_account_email.sql:34-35` (and git history)**
Evidence: `grep -n "vaultix_webhook_secret\|vercel.app" supabase/migrations/*.sql` shows the real header secret `<REDACTED-SECRET>` and URL `https://vault-ix-ten.vercel.app/api/auth/account-deleted`. `git log -S"vaultix_webhook_secret" --oneline` returns `31ecb86 v1.3` (secret is in committed history; README links a GitHub repo). It also breaks the rule "never hardcode real URLs, secrets, or emails in committed SQL" (`.claude/rules/supabase-data.md`). The URL (`vault-ix-ten`) differs from production (`vaultix-sk.vercel.app` in CLAUDE.md and README), so the trigger may target a stale deployment. Anyone holding the secret can POST to `/api/auth/account-deleted` and make the Gmail account send "account deleted" mail to any address. Also `extensions.net.http_post(` at line 31 looks wrong: pg_net functions live in schema `net`, and a three-part name reads as database.schema.function (needs verification in the Supabase SQL editor; do not run from here).
Fix: the owner rotates `ACCOUNT_DELETE_WEBHOOK_SECRET` (Vercel and the Supabase function), replace both literals in the SQL with placeholders, confirm which URL the deployed trigger uses, check `net.http_post`, note it in `supabase/README.md`. History rewrite optional once rotated. Size S plus owner action.

**CC-02 | High | Security | `app/api/send-email/route.ts:12-84`**
Evidence: `grep -n "Authorization\|getUser" app/api/send-email/route.ts` returns nothing. The handler reads `{ subject, body, userEmail, userName }` from an unauthenticated JSON body and interpolates them unescaped into HTML at lines 51, 52, 57, 58, 63, sets `replyTo: userEmail` (line 19), and sends to a hard-coded personal address (line 18). Anyone on the internet can use the Gmail quota of the owner to send attacker-controlled HTML (including a Reply Directly `mailto:` button) to the owner, or exhaust Gmail sending limits. The only caller is `app/dashboard/account/page.tsx:179`, which already has a session.
Fix: require `Authorization: Bearer` verified via the shared admin client (as `welcome` does), take `userEmail` and `userName` from the verified user, HTML-escape and length-limit `subject` and `body`, move the recipient to an env var (owner approval) or `GMAIL_USER`, reuse `getMailTransporter()`. Size M.

**CC-03 | High | Security/Deps | `package.json`, `package-lock.json`**
Evidence: `npm audit --omit=dev` returns `14 vulnerabilities (6 moderate, 6 high, 2 critical)`. Critical: `next` 16.1.6 (fix 16.4.6, non-major) and `jspdf` <=4.2.0 (fix 4.2.1). High: `nodemailer` (<=9.1.0), `ws`, `nanoid`, `postcss`, `sharp`, `source-map-js`.
Fix: owner approves `next@16.4.x`, `jspdf@4.2.1`, `npm audit fix`, removal of `resend` (CC-09), then decides on nodemailer 8.0.11 vs 10.x; re-run lint, tsc, build and check the PDF export. Size M.

**CC-04 | High | Bug (theme) | `app/globals.css:1`, `tailwind.config.ts`, 33 distinct `dark:` classes**
Evidence: `grep -n "@custom-variant\|@config" app/globals.css` returns nothing; compiled CSS wraps `dark:` utilities in `@media (prefers-color-scheme:dark)`; the app sets its theme via the `.dark` class (`app/layout.tsx:49`, `applyThemeToDocument`). Result: `dark:` styles (for example `components/Sidebar.tsx:58,59,83,140,156`) follow the OS theme, not the in-app toggle: OS dark with app light shows dark borders and hover colours, and the reverse. `.dark .glass` in `globals.css` uses the class and works, so the app mixes both mechanisms.
Fix: add `@custom-variant dark (&:where(.dark, .dark *));` to `app/globals.css` and delete `tailwind.config.ts`; check both themes at desktop and 390 px (`vaultix-ui-check`). This changes visible behaviour (it fixes it): own commit, owner review. Size S.

### Medium

**CC-05 | Medium | Bug (data loss) | `components/BookmarkContainer.tsx:386-405, 494-515`**
Evidence: on delete, the storage object is removed first (`:393`, not awaited, error ignored) and only then the row is deleted (`:397`); if the DB delete fails, the rollback (`:401`) restores a bookmark whose `media_url` now 404s. On edit, the old object is removed (`:499`) before the replacement upload (`:509`) succeeds; an upload failure leaves the row pointing at a deleted file.
Fix: delete the DB row first, then remove storage (log failures); on edit, upload new, update row, then remove old. Put the helpers in `lib/mediaStorage.ts` (CC-11). Size M.

**CC-06 | Medium | Bug/Perf | `components/BookmarkCard.tsx` (lint `react-hooks/static-components`, 25 errors)**
Evidence: lint reports lines 395-649 using components defined inside the render function (definitions at `:107, 124, 130, 174, 187, 220 (VideoPreview), 230 (PdfPreview), 258`). A new component identity on each render makes React unmount and remount the subtree on every parent re-render, resetting local state (thumbnail load, `imgError`) and undermining the optimistic UI. `BookmarkCard` also lacks `"use client"`.
Fix: hoist these to module scope with props. Size M. Needs `vaultix-ui-check` on card, list and grid views.

**CC-07 | Medium | Toolchain | repo-wide (`npm run lint` exit 1)**
Evidence: `111 problems (58 errors, 53 warnings)`. CLAUDE.md defines "verified" as lint, tsc and build passing, so lint cannot currently verify anything. Breakdown in section 1.
Fix order: unused imports and vars (36 warnings, S); `any` (23, M); hoist components (CC-06); `Math.random` in render at `LandingFeatures.tsx:541-542,856-861` computed once with `useState(() => ...)` (S); `set-state-in-effect` at `LoadingLogo.tsx:17`, `ChromaKeyVideo.tsx:119` (derive state, S). Goal: lint exits 0 so it can gate later work. Size M-L.

**CC-08 | Medium | Security/Bug | `components/BookmarkContainer.tsx:335-346, 503-512`**
Evidence: object path is `${slug}-${randomId}.${ext}` (flat namespace, 4 base36 chars, about 1.7M values) with `ext` taken from the file name and no type or size validation (`grep -n "mediaFile.size\|mediaFile.type" components/*.tsx` returns nothing; the Supabase rule says to validate). There is no `user.id/` folder, so Storage RLS cannot scope objects per user by path, and the bucket is public (`/storage/v1/object/public/media/`). A collision makes an upload fail (no `upsert`), a user-visible error. Storage policies could not be checked (no schema export supplied).
Fix: path `${user.id}/${crypto.randomUUID()}.${ext}` with allow-listed extension and mime type and a size cap; needs a storage-policy migration the owner runs; `delete-account` prefix parsing stays valid. Size M.

**CC-09 | Medium | Dead code (deps) | `package.json:11,14,19`**
Evidence: `grep -rniE "resend|auth-helpers|html2canvas" app components lib types` returns nothing (only README.md:33 mentions html2canvas). `package-lock.json:1315` marks auth-helpers deprecated. `npm ls` shows html2canvas also arrives through jspdf.
Fix (owner approval needed): `npm uninstall resend @supabase/auth-helpers-nextjs html2canvas`; fix README.md:33 to name `html-to-image`. Size S.

**CC-10 | Medium | Duplication | admin client x3, transporter x3, email HTML x3, bearer check x2**
Evidence: file:line list in section 5. The cleanup rule says admin clients go into one server-only module.
Fix: `lib/supabaseAdmin.ts` (server-only; the `server-only` package is not installed, so use a plain module with a comment or runtime guard, no new deps), `lib/emailTemplate.ts` (shell plus `escapeHtml`) used by `accountEmails.ts`, `welcome`, `send-email`, a `getUserFromBearer(req)` helper, and every route using `getMailTransporter()`. Keep the visible output of each email identical (accent `#9C27B0` vs `#8b5cf6`: ask the owner). Size M.

**CC-11 | Medium | Duplication | media path parsing and file naming** (`BookmarkContainer.tsx:389-393, 495-499`; `delete-account/route.ts:80-87`; naming `:335-341, :503-507`)
Fix: `lib/mediaStorage.ts` with `MEDIA_PUBLIC_PREFIX`, `getMediaPathFromUrl(url)`, `buildMediaFileName(title, file)`; all three callers move in the same task. Size S-M.

**CC-12 | Medium | Dead code | `components/LandingFeatures.tsx`**
Evidence: lint `no-unused-vars` for 12 functions and 9 imports (lines in section 4). About 310 lines (27% of a 1156-line file) never render.
Fix: delete the 12 functions and 9 imports; consider splitting the remaining visualizers into `components/landing/`. Size S (deletion), L (split).

**CC-13 | Medium | Config/Perf | `app/layout.tsx:5`**
Evidence: `grep -rn "force-dynamic" app` finds only `app/layout.tsx:5`; the build table shows every route dynamic. `/`, `/auth` and the dashboard shell are client components with no server data, so SSR on every request is unneeded cost and prevents CDN caching of the HTML.
Fix: remove it and rebuild to see `/` and `/auth` become static; check theme hydration still behaves (`ThemeContext.tsx:27` `useState(() => resolveStoredTheme())` reads storage during render, which can mismatch under static prerender). Behaviour-sensitive: owner review. Size S.

**CC-14 | Medium | Bug/Perf (assets) | `app/layout.tsx:13`, `app/icon.png`, `public/vaultix-icon.png`**
Evidence: `ls public` shows no `.svg`; `md5sum app/icon.png public/vaultix-icon.png` returns the same hash (637 KB). The `icons` metadata declares the PNG, a 404ing SVG, and the app also auto-serves `app/icon.png`.
Fix: drop the `/vaultix-icon.svg` entry; keep one icon source; downscale to 512 px (plus a 180 px apple icon); `Footer.tsx:22` renders it at 48 px. `robot-user.png` (278 KB) is shown at 64 px: resize. Size S.

**CC-15 | Medium | Duplication | session bootstrap** (`app/page.tsx:151-200`, `app/auth/page.tsx:53-110`, `app/dashboard/layout.tsx:122-157`)
Fix: `validateSessionUser()` in `lib/authSession.ts` returning `{ status: "ok" | "deleted" | "invalid", user }`; callers keep their own side effects (landing shows a deleted notice, auth stays put, dashboard redirects). Size M.

**CC-16 | Medium | Duplication | `components/Sidebar.tsx` vs `components/MobileSidebar.tsx`**
Fix: `lib/navItems.ts` (data plus `isActive(pathname, href)`) and a `useLogout()` hook (`setIsLoggingOut`, `signOutGracefully`, `clearSessionThemeOverride`, redirect). Keep both layouts. Size S-M.

**CC-17 | Medium | Duplication/Bug | toast** (`BookmarkContainer.tsx:72-81,1017`, `Toast.tsx:17-23`, `account/page.tsx:54-58,443-456`)
Evidence: two UIs in different positions, three timers. The account page `showToast` never clears the previous timeout, so a second toast is dismissed early by the first timer. The `Toast` effect depends on `onClose`, which is a new function each render in `BookmarkContainer`, so its timer resets on every parent render.
Fix: `useToast()` hook (single timer ref) plus `Toast` with a position prop; keep the visuals of each page identical. Size M.

**CC-18 | Medium | Type safety | 23 `any` and nullable `as string` casts (section 7)**
Fix: `ViewMode` and `SortMode` unions with a guard to remove `as any` at `BookmarkContainer.tsx:208,264,664,693,936`; `catch (err: unknown)`; `AnalyticsData`, `GrowthPoint`, `DistributionPoint` types for `analytics/page.tsx` and `AnalyticsChart.tsx`; typed props for `HybridRefinedSection` and `BentoCard`; a `MediaElement` type or WeakMap for `app/page.tsx:50-59`; compute `href: string` once in `BookmarkCard` so the `as string` casts go. Size M.

**CC-19 | Medium | Bug | `app/api/delete-account/route.ts:74-99`**
Evidence: the `bookmarks` select error is ignored (`:74` destructures only `data`); storage objects are removed (`:91`) before the complaints, bookmarks and user deletes succeed. A later failure returns 500 and restores the flag, but the files are already gone while rows remain. `user.email!` (`:42`) crashes for users without an email.
Fix: check the select error and abort; delete storage last or tolerate failure; guard `user.email`. Size S.

### Low

**CC-20 | Low | Dead files | `components/CategoryFilter.tsx`, `components/SearchBar.tsx` (0 bytes), `components/ChromaKeyVideo.tsx`, `components/ImportanceBadge.tsx`**
Evidence: section 3 greps (no importer, no dynamic import, no string reference, README and SQL silent). Fix: delete the four files (also clears 1 lint error). Size S.

**CC-21 | Low | Dead exports | `lib/authSession.ts:30,116`, `lib/themePreferences.ts:4,5`, `types/bookmark.ts:5`**
Fix: drop `export` (or delete `ImportanceLevel`). Size S.

**CC-22 | Low | Duplication/Perf | mobile detection** (`components/BookmarkCard.tsx:25-33`, `app/page.tsx:255`)
Evidence: every `BookmarkCard` instance attaches its own `resize` listener (100 bookmarks means 100 listeners calling `setIsMobile`). The UI rule prefers `matchMedia`.
Fix: a `useIsMobile()` hook in `lib/` backed by `matchMedia("(max-width: 767px)")` with one shared subscription, or lift `isMobile` into `BookmarkContainer`. Size S.

**CC-23 | Low | Duplication | theme** (`app/layout.tsx:30-52`, `BookmarkContainer.tsx:116-126`)
Fix: `BookmarkContainer` should call `syncThemeFromAccount` (already done by `dashboard/layout.tsx:152`, so the block may be removable entirely); keep the inline script (needed before hydration) but share the key names with `themePreferences`. Size S.

**CC-24 | Low | Stale | `components/BookmarkContainer.tsx:161,194,136`**
Evidence: `grep -rn "console.log" app components lib` returns `:161 console.log("Realtime event received:", payload)` (logs every bookmark row, including titles and URLs, to the production console) and `:194`; `:136` `catch (err) { // Ignore }` swallows all errors. No TODO, FIXME or commented-out code blocks found (`grep -rnE "TODO|FIXME|HACK"` and commented-statement greps are empty). Fix: delete the two logs; log or handle at `:136`. Size S.

**CC-25 | Low | Consistency | quotes, semicolons, indent (section 6)**
Fix: owner decides the style (majority is no semicolon, double quotes, 2 spaces), then add Prettier (new dev dependency: needs approval) and reformat in one style-only commit. Size M (large diff, mechanical).

**CC-26 | Low | Consistency | imports and layout** (`app/dashboard/page.tsx:3`, `app/layout.tsx:3`, `app/ThemeContext.tsx`, needless `"use client"` on `archived`, `categories`, `dashboard` pages and `Footer.tsx`)
Fix: switch to `@/`; move `ThemeContext.tsx` to `components/` or `lib/` and update its four importers plus CLAUDE.md; drop the needless directives; add `"use client"` to `BookmarkCard.tsx`. Size S.

**CC-27 | Low | Consistency | API route error handling** (section 6)
Fix: shared `jsonError(status, message)` helper, consistent 4xx for bad input, consistent logging, and `runtime = "nodejs"` on every route using nodemailer or the service key. Size S-M.

**CC-28 | Low | Security | `app/api/auth/account-status/route.ts:10-29`**
Evidence: an unauthenticated POST takes any `userId` and replies `{exists: true|false}` (account-existence oracle, one service-role call per request, no rate limit); on any error it replies `exists: true`. UUIDs are hard to guess, so risk is low. Caller: `lib/authSession.ts:131`.
Fix: add rate limiting or require the session token, or fold into the `welcome` flow. Size S-M.

**CC-29 | Low | Security | `app/api/auth/account-deleted/route.ts:25`**
Evidence: `req.headers.get("x-vaultix-webhook-secret") !== webhookSecret` is not a constant-time compare. Fix: `crypto.timingSafeEqual` on equal-length buffers. Size S.

**CC-30 | Low | Type safety | `!` on env and email (section 7)**
Fix: one `requireEnv(name)` helper used by `supabaseClient.ts` and the admin module; guard `user.email` (`welcome:48`, `delete-account:42`). Size S.

**CC-31 | Low | Config | `next.config.ts`, `tsconfig.json`, `tailwind.config.ts`, `eslint.config.mjs`**
Fix: add `headers()` with `X-Content-Type-Options`, `Referrer-Policy`, `frame-ancestors` or `X-Frame-Options`, and a CSP once the inline theme script is accounted for (nonce or hash); remove `baseUrl`; delete `tailwind.config.ts` (CC-04); add `engines.node`; consider `noUnusedLocals`. Size S-M.

**CC-32 | Low | Security | `app/api/auth/welcome/route.ts:54,83` and `user_metadata.welcome_sent`**
Evidence: `userName` comes from user-editable `user_metadata` and is injected unescaped into the HTML (`Hi ${userName}!`) and the subject; it only reaches the inbox of that user, so impact is self-injection. `welcome_sent` lives in `user_metadata`, which a user can reset from the browser through `supabase.auth.updateUser`, so the welcome email can be re-triggered. Fix: escape via the shared helper (CC-10); store the flag in `app_metadata` (server-writable only). Size S.

**CC-33 | Low | Duplication | date formatting** (`analytics/page.tsx:140,147`, `BookmarkCard.tsx:99`)
Fix: `lib/formatDate.ts`. Size S.

**CC-34 | Low | Bug (React) | `components/LandingFeatures.tsx:541,542,856,859,861` and `analytics/page.tsx:41,197`**
Evidence: `Math.random()` is called in render for animation targets (new values every render, SSR and client mismatch). `fetchAnalyticsData` is missing from effect dependencies (lint `exhaustive-deps` at `:41` and `:197`). Fix: precompute random values once with `useState(() => ...)`, `useMemo` or `useRef`; move `fetchAnalyticsData` inside the effect or wrap it in `useCallback`. Size S.

**CC-35 | Low | Perf | `app/page.tsx:335,431`, `public/ex2.mp4`**
Evidence: two video elements (desktop and mobile) with the same 6.4 MB source; I did not verify whether the hidden one also downloads (check `preload`). Fix: render one video per breakpoint with `matchMedia`, or set `preload="none"` on the hidden one; consider re-encoding or a shorter loop. Size S-M.

### Counts
Critical 0, High 4 (CC-01 to CC-04), Medium 15 (CC-05 to CC-19), Low 16 (CC-20 to CC-35); 35 total. CC-01 is Critical if the GitHub repo is public and the committed secret is still live.

---

## Suggested order of tasks for the plan

1. **Owner actions first (no code)**: rotate `ACCOUNT_DELETE_WEBHOOK_SECRET`; confirm the trigger URL; approve dependency changes (CC-01, CC-03, CC-09).
2. **Security commits**, one concern each: CC-01 placeholders in the SQL, CC-02 auth on `/api/send-email`, CC-29 and CC-32 small hardening.
3. **Dependencies**: remove `resend`, `auth-helpers`, `html2canvas`; `npm audit fix`; bump `next` and `jspdf`; run lint, tsc, build (CC-09, CC-03).
4. **Zero-risk dead code**: delete 4 dead component files, 12 unused landing functions, unused imports and vars, `ImportanceLevel`, needless exports, the two `console.log` calls (CC-12, CC-20, CC-21, CC-24). About 36 lint warnings disappear.
5. **Shared server modules**, all callers moved together: `lib/supabaseAdmin.ts`, mailer reuse, `emailTemplate.ts` with escaping, bearer helper, `jsonError` (CC-10, CC-27, CC-30, CC-19).
6. **Media**: `lib/mediaStorage.ts` plus safer delete and edit ordering; optionally user-scoped paths with a storage policy migration (CC-11, CC-05, CC-08).
7. **Visible bug fixes with a UI check**: Tailwind `dark` variant (CC-04), icon 404 and duplicate and asset sizes (CC-14), `BookmarkCard` hoisting (CC-06), `Math.random` and effect fixes (CC-34).
8. **Type safety pass to get lint to 0**: `any` removal, view and sort unions, analytics types, `set-state-in-effect` (CC-18, CC-07).
9. **Frontend dedupe**: `useIsMobile`, Sidebar and MobileSidebar shared pieces, `useToast`, session bootstrap helper, theme duplicate, date helper (CC-22, CC-16, CC-17, CC-15, CC-23, CC-33).
10. **Config and perf (owner review)**: remove `force-dynamic` and recheck static routes, security headers, tsconfig and eslint tweaks, video preload (CC-13, CC-31, CC-35).
11. **Last**: move `ThemeContext`, `@/` imports, `"use client"` tidy, then a style-only Prettier commit (CC-26, CC-25).

Verification note: every number comes from commands run on 2026-11-25 (lint, tsc, build, npm outdated, npm audit, grep). Not checked: Supabase RLS and storage policies (no schema export present in `docs/superpowers/audit/`, only the SQL to produce one), runtime behaviour in a browser, whether the deployed trigger URL is stale.
