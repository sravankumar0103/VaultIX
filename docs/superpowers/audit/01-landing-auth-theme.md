# Audit 01: landing, auth, theme, global config

Slice: `app/page.tsx`, `app/auth/page.tsx`, `app/layout.tsx`, `app/ThemeContext.tsx`, `app/globals.css`,
`lib/authSession.ts`, `lib/themePreferences.ts`, `lib/supabaseClient.ts`, `components/ChromaKeyVideo.tsx`,
`components/LoadingLogo.tsx`, `components/LandingFeatures.tsx`, `components/Footer.tsx`,
`tailwind.config.ts`, `next.config.ts`, `postcss.config.mjs`, `tsconfig.json`, `eslint.config.mjs`.

Read-only audit. Checks run: `npx eslint` on the slice (read-only) and `npx tsc --noEmit --incremental false`
(passes, no output). No file other than this report was written.
All line numbers are per-file (1-based).

Severity counts: Critical 0, High 2, Medium 15, Low 17 (34 findings).

---------------------------------------------------------------------------------------------------

## Part 1. How it works

### Auth/session flow (end to end)

Supabase JS client is created once in `lib/supabaseClient.ts` with no options, so it uses the default
`flowType: 'implicit'` (verified in `node_modules/@supabase/auth-js/dist/main/GoTrueClient.js:24`), session in
`localStorage` (browser) / memory (SSR).

1. **Landing (`/`)** mounts. Effect (`app/page.tsx:63-204`):
   - consumes a pending "account deleted" notice from `sessionStorage` (`consumeDeletedAccountNotice`) and shows a 4.2 s toast;
   - `supabase.auth.getSession()`. On error: `recoverFromAuthError(msg)`; if recovered and it was the deleted-account error, show the notice; `setSession(null)`.
   - If a session exists: `supabase.auth.getUser()` (network validation). If that fails: `recoverFromAuthError`, else `clearLocalAuthSession()`, `clearReturningUser()`, `setSession(null)`. If it succeeds: `markReturningUser(user.id)` then `router.replace("/dashboard")`.
   - In parallel `onAuthStateChange` (line 185): any non-null session (INITIAL_SESSION, SIGNED_IN, TOKEN_REFRESHED...) calls `markReturningUser` and `router.replace("/dashboard")` with no `getUser` validation.
2. **CTA "Open Your Vault"** (`handleOpenVault`, 274-294): session present -> `/dashboard`. Else if `isReturningUser()` (localStorage `vaultix-returning-user === "true"`) -> `validateStoredReturningUser()` (POST `/api/auth/account-status {userId}`; `exists:false` clears the flags) -> if still valid: `clearSessionThemeOverride()` then `startGoogleSignIn(origin + "/dashboard")`. Otherwise `router.push("/auth")`.
3. **`/auth`** (`app/auth/page.tsx`): same getSession -> getUser -> recover sequence (31-113), differences: deleted-account recovery does `router.replace("/")` instead of a toast; with a valid session it fills `displayName` from `user_metadata.full_name|name|email-prefix`, and redirects to `/dashboard` unless `?profile=1`; with no session and `isReturningUser()` it auto-starts Google OAuth (`beginReturningUserLogin`, 32-41). The "Get Started with Google" button (`handleLogin`) calls `clearSessionThemeOverride()` + `startGoogleSignIn(origin + "/auth?profile=1")`.
4. **Profile step** (`/auth?profile=1` with session): shows display name input + read-only Gmail. `handleCreateAccount` (122-156): `supabase.auth.updateUser({data:{full_name,name}})` only when the name changed, then `refreshSession()`, then `router.push("/dashboard")`.
5. **Dashboard** (other agent): `app/dashboard/layout.tsx` `SessionBootstrap` re-validates on `INITIAL_SESSION` (getUser, recover, `markReturningUser`, `syncThemeFromAccount(user_metadata.theme_preference)`, welcome email).
6. **Sign-out**: `components/Sidebar.tsx:41-47` / `MobileSidebar.tsx:43` -> `signOutGracefully()` (`supabase.auth.signOut()` with default scope **global**), `clearSessionThemeOverride()`, `window.location.href = "/"`. Returning-user flags are NOT cleared on sign-out.
7. **Deleted-account recovery**: an auth call fails with a message matching `isDeletedAccountError` ("User from sub claim in JWT does not exist") -> `recoverFromAuthError`: `clearReturningUser()`, `markDeletedAccountNotice()` (sessionStorage), `clearLocalAuthSession()` (`signOut({scope:"local"})`) -> caller redirects to `/` where the toast "Your account was deleted. Please create it again." is shown once. Refresh-token errors (`"refresh token"` substring) only clear the local session. A stale returning-user flag from another device is caught by `validateStoredReturningUser` (account-status endpoint, service-role `getUserById`).

### Theme flow

- Storage: `localStorage["vaultix-default-theme"]` (account default, mirrored from Supabase `user_metadata.theme_preference`), `sessionStorage["vaultix-session-theme"]` (per-tab override set by `toggleTheme`), legacy `localStorage["vaultix-theme"]` (migrated once). Resolution order: session override > default > `"dark"`.
- Pre-paint: an inline `<script>` in `<head>` of `app/layout.tsx:31-58` repeats the resolution logic and sets `data-theme` + `.dark` on `<html>` synchronously, so there is no flash of the wrong theme on first paint. `<html suppressHydrationWarning>` covers the class mismatch.
- React: `ThemeProvider` initial state `resolveStoredTheme()` (`ThemeContext.tsx:94`; on the server this returns `"dark"`, on the client the stored value). `isHydrated` flips to true one animation frame after mount; only then does an effect call `applyThemeToDocument(theme)`.
- Sync: dashboard layout calls `syncThemeFromAccount` on INITIAL_SESSION; account page calls `setDefaultTheme` then `updateUser`; `BookmarkContainer.tsx:121-127` also writes the keys directly.
- CSS: `:root` holds the light variables, `.dark` overrides them (`globals.css:7-53`); `@theme` exposes them as `themeBg/themeCard/...` colours. **But the Tailwind `dark:` variant is not wired to `.dark` (see LA-01).**

### Per-file description

**`app/page.tsx`** (562 lines, default export `LandingPage`, route `/`). Client component. State: `session`, `isVideoLoaded`, `hasUserInteracted`, `isAuthStarting`, `isCtaVisible`, `showDeletedAccountNotice`, `videoKey`. Refs: hero element, two `<video>` refs, `ctaShownRef`, Web Audio refs. Effect 1 (63-204): fallback timers (2.5 s loader, 12 s CTA), hero click/touchstart one-shot unmute, notice, getSession/getUser, auth listener. Effect 2 (209-272): a permanent `requestAnimationFrame` loop that fades the tail audio of both videos and reveals the CTA 1.5 s before the video end. Renders two copies of `<video src=/ex2.mp4>` (desktop 309-336, mobile 405-432, switched by `hidden md:flex` / `md:hidden` CSS only), desktop and mobile CTA, `LandingFeatures`, `Footer`, a deleted-account toast and a loading overlay. Supabase: `auth.getSession`, `auth.getUser`, `auth.onAuthStateChange` only (no tables). Imports: `supabaseClient`, `authSession`, `themePreferences`, `LoadingLogo`, `LandingFeatures`, `Footer`.

**`app/auth/page.tsx`** (305 lines). Client component, `/auth`. State `session`, `isAuthTransitioning`, `displayName`, `profileError`; `useSearchParams` for `profile`. One effect (31-113) described above; `handleLogin`, `handleCreateAccount`. Supabase: `getSession`, `getUser`, `onAuthStateChange`, `updateUser`, `refreshSession`, `signInWithOAuth` (via helper). Uses `dark:` classes in 17 places.

**`app/layout.tsx`** (62 lines). Server component. `export const dynamic = "force-dynamic"` for the whole app, static `metadata` (title, description, icons incl. `/vaultix-icon.svg`), theme bootstrap script, wraps children in `ThemeProvider`. Imported by Next only.

**`app/ThemeContext.tsx`** (90 lines). Client. Exports `ThemeProvider`, `useTheme`. Context value `{theme,isHydrated,setTheme,toggleTheme,setDefaultTheme,syncThemeFromAccount,resetThemeToDefault}`, recreated each render, no memoisation. Consumers: `dashboard/layout.tsx`, `dashboard/account/page.tsx`, `BookmarkContainer.tsx`. `resetThemeToDefault` has no caller (grep: only defined here).

**`app/globals.css`** (119 lines). `@import "tailwindcss"`, light/dark CSS variables, `@theme` colour tokens, body background + 0.3 s colour transition, global scrollbar hiding, `.hide-scrollbar`, `.glass`, `@keyframes pulse-slow` + `.animate-pulse-slow`. No `@custom-variant`, no `@config`, no `@plugin`.

**`lib/authSession.ts`** (161 lines). Pure helper module around the browser client. Exports: `isDeletedAccountError`, `markDeletedAccountNotice`, `consumeDeletedAccountNotice`, `clearLocalAuthSession`, `recoverFromAuthError`, `signOutGracefully`, `markReturningUser`, `clearReturningUser`, `isReturningUser`, `getLastReturningUserId`, `validateStoredReturningUser`, `startGoogleSignIn`. Importers: landing, auth, dashboard layout/account/analytics, `BookmarkContainer`, `Sidebar`, `MobileSidebar`. All storage access guarded by `typeof window`. `getLastReturningUserId` and `markDeletedAccountNotice` are only used inside this file.

**`lib/themePreferences.ts`** (77 lines). Exports `Theme`, `DEFAULT_THEME`, `DEFAULT_THEME_KEY`, `SESSION_THEME_KEY`, `isTheme`, `getStoredSessionTheme`, `getStoredDefaultTheme` (also migrates legacy key), `persistDefaultTheme`, `persistSessionTheme`, `clearSessionThemeOverride`, `resolveStoredTheme`, `applyThemeToDocument`. `DEFAULT_THEME_KEY` and `SESSION_THEME_KEY` are exported but never imported elsewhere (grep).

**`lib/supabaseClient.ts`** (6 lines). Exports `supabase` (anon-key browser client, module-level singleton, `!` on both env vars). Imported everywhere on the client.

**`components/ChromaKeyVideo.tsx`** (165 lines). Named export `ChromaKeyVideo`. Hidden `<video>` drawn into a `<canvas>` every frame via `requestAnimationFrame`, green-key pixel loop, fades at loop boundaries. **Imported by nothing** (grep over repo).

**`components/LoadingLogo.tsx`** (79 lines, default export). Delayed (`delayMs`) animated "VaultIX" letters, either as a fixed full-screen overlay (`z-[9999]`) or `inline`. Used in 9 files.

**`components/LandingFeatures.tsx`** (1156 lines, default export + ~23 file-local components). Landing body: scroll-linked background (`useScroll`/`useTransform`), terminology block, four narrative sections, a 7-card "Technical Architecture" bento grid, final CTA calling `onOpenVault`. 11 of the 23 helper components are actually rendered.

**`components/Footer.tsx`** (98 lines, default export). Static footer; brand logo via `next/image`, 16 anchors all `href="#"`.

**`tailwind.config.ts`** (10 lines). Tailwind v3-style config (`darkMode:"class"`, `content`). Not referenced from CSS; see LA-01.

**`next.config.ts`** (7 lines): empty config. **`postcss.config.mjs`**: `@tailwindcss/postcss` only (correct for v4). **`tsconfig.json`**: strict, `@/*` alias, `target ES2017`, `baseUrl:"."` (redundant with `paths` under TS 5). **`eslint.config.mjs`**: `eslint-config-next` core-web-vitals + typescript defaults, no custom rules.

---------------------------------------------------------------------------------------------------

## Part 2. Findings

### LA-01 | High | bug | `app/globals.css:1`, `tailwind.config.ts:4`
**Confirmed (code); visual effect depends on OS setting.**
Evidence: `globals.css` line 1 is `@import "tailwindcss";` and there is no `@custom-variant dark` / `@config` anywhere (`grep -rn "@custom-variant\|@config\|@plugin" app components *.css` returned nothing). `tailwind.config.ts` holds `darkMode: "class"`. Installed Tailwind is 4.1.18.
Failure: Tailwind 4 ignores `tailwind.config.ts` unless loaded with `@config`, and its default `dark:` variant is `prefers-color-scheme`. So every `dark:` utility (auth page 17x, `Sidebar` 7x, analytics 10x, `BookmarkCard`/`BookmarkContainer` 1x each) follows the OS, not the app theme / `html.dark`. The app default theme is `"dark"`, but a user with a light OS sees the light auth page (`bg-slate-50`) while CSS variables are dark; a user with a dark OS who chose light in the app gets dark `dark:` classes on light variables (unreadable mixes).
Root cause: v3 -> v4 migration left the dark-mode switch unconfigured.
Fix: add `@custom-variant dark (&:where(.dark, .dark *));` to `globals.css` and delete `tailwind.config.ts`.

### LA-02 | High | performance | `app/page.tsx:309-336, 405-432`, `public/ex2.mp4` (6,439,748 bytes)
**Confirmed (structure); download behaviour Suspected.**
Evidence: two `<video autoPlay preload="auto"><source src="/ex2.mp4" .../></video>`, one wrapped in `hidden md:flex`, the other in `md:hidden`. No `poster`, single 6.4 MB MP4, no smaller/WebM variant.
Failure: `display:none` does not stop a `preload="auto"` + `autoplay` video from fetching and decoding, so every visitor (including 4G mobile) pays 6.4 MB, possibly two parallel range requests and two decoders. The loading overlay (2.5 s fallback) is gated on this video. Files in `public/` on Vercel default to `Cache-Control: public, max-age=0, must-revalidate`, so repeat visits revalidate the asset (LA-31).
Root cause: both layouts rendered, switched by CSS only; heavy source file.
Fix: render one `<video>` (choose via `matchMedia` in an effect or one responsive element), add `poster`, re-encode (target < 1.5 MB; add a mobile source with `<source media>`), use `preload="metadata"` on mobile.

### LA-03 | Medium | error-handling | `app/page.tsx:287-289`, `app/auth/page.tsx:38-40, 116-119`
**Confirmed.**
Evidence: `setIsAuthStarting(true); clearSessionThemeOverride(); await startGoogleSignIn(...)` and `startGoogleSignIn` returns the raw `signInWithOAuth` promise (`authSession.ts:156-161`), which resolves `{ error }` (does not throw). Neither caller reads `error` or has try/catch; nothing ever resets `isAuthStarting` / `isAuthTransitioning`.
Failure: provider disabled, offline, or any OAuth init error -> the fixed `z-[9999]` `LoadingLogo` overlay stays forever (page blocked until reload). Same on browser Back from the Google page via bfcache (state restored as `true`; no `pageshow` handler) (Suspected for bfcache).
Root cause: error result ignored; no reset path.
Fix: have `startGoogleSignIn` return/throw the error; caller resets the flag and shows a message; reset on `pageshow` when `persisted`.

### LA-04 | Medium | bug | `app/auth/page.tsx:92-94, 32-41`
**Suspected (needs OAuth runtime).**
Evidence: `if (isReturningUser()) { await beginReturningUserLogin(); }` runs whenever there is no session, and `beginReturningUserLogin` calls `startGoogleSignIn` unconditionally. Nothing in the repo reads the OAuth error return (`grep error_description|searchParams.get("error` -> no hits).
Failure: a returning user cancels/denies at Google, or Supabase redirects back to `/auth` with an `error` in the URL and no session -> effect runs again -> immediately starts OAuth again -> redirect loop with no error UI. Also after sign-out (flags are kept, see LA-05) merely visiting `/auth` re-signs the user in; there is no way to pick another Google account (no `prompt: "select_account"`).
Root cause: auto-login has no loop guard or error awareness.
Fix: skip auto-login when the URL carries `error`/`error_description` (query or hash) or after one attempt (sessionStorage flag); surface the error.

### LA-05 | Medium | security | `lib/authSession.ts:75-76`
**Confirmed (default verified in `GoTrueClient.js:1575`: `signOut(options = { scope: 'global' })`).**
Evidence: `const { error } = await supabase.auth.signOut()`.
Failure: pressing Sign out in the sidebar revokes the refresh tokens of ALL the user's devices/sessions, not just this one (logs the phone out when signing out on the laptop). Additionally `signOutGracefully` does not call `clearReturningUser()`, so on a shared machine the next visitor who clicks "Open Your Vault" is sent straight to Google OAuth with the previous user's Google session (no account chooser).
Root cause: default scope + flags kept after sign-out.
Fix: `signOut({ scope: "local" })` unless global is intended (document it), clear returning-user flags on explicit sign-out, add `queryParams: { prompt: "select_account" }` if account switching is wanted.

### LA-06 | Medium | security | `lib/supabaseClient.ts:5`
**Confirmed.**
Evidence: `createClient(supabaseUrl, supabaseAnonKey)` with no `auth` options; default `flowType: 'implicit'`.
Failure: Google OAuth returns `access_token`/`refresh_token` in the URL fragment of `/`, `/auth`, `/dashboard`; they land in browser history and are visible to any script on the page. PKCE (code in query, exchanged server-side-bound verifier) is the recommended flow for new apps.
Root cause: client created with defaults.
Fix: `createClient(url, key, { auth: { flowType: "pkce" } })` (verify Supabase redirect URLs allow the code exchange; test sign-in before release).

### LA-07 | Medium | bug (re-render / race) | `app/ThemeContext.tsx:413-446`
**Re-subscription Confirmed; possible theme revert Suspected.**
Evidence: `setTheme`, `toggleTheme`, `setDefaultTheme`, `syncThemeFromAccount`, `resetThemeToDefault` are plain functions recreated each render and the `value={{...}}` object is new each render. `app/dashboard/layout.tsx:~140-170` effect deps are `[isHydrated, router, syncThemeFromAccount]`, and its callback ends with `return () => subscription.unsubscribe()`.
Failure: every theme change (toggle, account default) re-renders the provider -> new `syncThemeFromAccount` identity -> `SessionBootstrap` effect tears down and re-subscribes `onAuthStateChange` -> Supabase emits `INITIAL_SESSION` to the new subscriber -> another `getUser()` network call + `syncThemeFromAccount(session.user.user_metadata.theme_preference)`. In `account/page.tsx:108-118` `applyDefaultTheme(t)` runs before `updateUser` completes, so the re-emitted session may still carry the OLD `theme_preference`, and `syncThemeFromAccount(old)` calls `persistDefaultTheme(old)` and (no session override) `setThemeState(old)`: the just-chosen default is reverted locally while the server has the new value (depends on lock timing).
Root cause: unstable context API + effect keyed on it + side effects in INITIAL_SESSION handler.
Fix: wrap functions in `useCallback` and the value in `useMemo`; make `SessionBootstrap` depend on a stable ref to `syncThemeFromAccount`.

### LA-08 | Medium | architecture | `app/layout.tsx:5`, `app/auth/page.tsx:28-29`
**Confirmed (code); build behaviour Suspected (build not run).**
Evidence: `export const dynamic = "force-dynamic";` in the ROOT layout; `/auth` calls `useSearchParams()` with no `<Suspense>` ancestor.
Failure: every route, including the fully static landing page, is rendered per request (no static HTML/CDN cache, higher TTFB, serverless invocation per hit). It also masks Next's "useSearchParams() should be wrapped in a suspense boundary" prerender error for `/auth`; removing `force-dynamic` later would break the build.
Root cause: global opt-out instead of per-route.
Fix: remove it from the root layout (set only where needed, e.g. dashboard), wrap the `useSearchParams` consumer in `<Suspense>`.

### LA-09 | Medium | bug / performance | `app/layout.tsx:11-15`, `public/`, `app/icon.png`
**Confirmed.**
Evidence: `icons.icon` lists `/vaultix-icon.svg`; `ls public` shows only `ex2.mp4`, `robot-user.png`, `vaultix-icon.png` (no `.svg`). `app/icon.png` and `public/vaultix-icon.png` are both 636,842 bytes (same file), and `apple: "/vaultix-icon.png"`.
Failure: browsers requesting the SVG favicon get a 404 on every page; the favicon and apple-touch-icon are a 636 KB PNG (`vaultix-icon.png` is also reused at 48 px in `Footer` and 18 px in demo cards). `app/icon.png` file convention plus explicit `metadata.icons` emits duplicate `<link rel="icon">` tags.
Root cause: stale metadata, unsized source image.
Fix: remove the SVG entry (or add the file), keep one icon mechanism, export 32/180/512 px versions and shrink the master to ~256 px.

### LA-10 | Medium | dead-code | `components/LandingFeatures.tsx`
**Confirmed (grep + ESLint).**
Evidence: unused components (each counted once in the file = definition only): `AtmosphericOrbVisualizer` 453, `AtmosphericVisualizer` 457, `MultiDeviceSyncVisualizer` 615, `SyncGridVisualizer` 620, `RadarSearchVisualizer` 657, `BrainVisualizer` 693, `SyncVisualizer` 713, `SearchVisualizer` 731, `UniversalStoreVisual` 870, `RefinedCardVisualizer` 875, `FindFasterVisual` 965, `FileCascade` 1009 (~300 of 1156 lines, comments literally say "DEPRECATED"). Unused imports: `useState`, `Lock`, `Zap`, `ChevronRight`, `Users`, `Send`, `Fingerprint`, `Activity`, `Key`. `HybridRefinedSection` destructures `icon` (245) but never renders it, so the `icon={...}` passed at 89/100/109/119 is dead. `RefinedCardVisualizer` and the live `FilterSortVisualizer` are ~90% identical (duplicate).
Fix: delete the dead functions/imports/prop (grep each name first per the cleanup rules), then split visualizers into `components/landing/*`.

### LA-11 | Medium | dead-code | `components/ChromaKeyVideo.tsx` (whole file)
**Confirmed.**
Evidence: `grep -rn ChromaKeyVideo` finds only the file itself. Also contains: `className` interpolated as `${className}` (134) giving the string `"undefined"` when omitted; an anonymous `error` listener never removed (116); `setCurrentOpacity` per frame (re-render at ~60 fps, 106); `setState` inside effect (119, ESLint `react-hooks/set-state-in-effect` error); per-pixel `Math.sqrt/Math.pow`.
Fix: delete the file (165 lines).

### LA-12 | Medium | performance | `components/LandingFeatures.tsx`, `app/page.tsx:530`
**Confirmed (structure); frame cost Suspected.**
Evidence: 46 `repeat: Infinity` framer animations and 11 `blur-[...]` layers (up to `blur-[160px]` on 700 px orbs, plus `backdrop-blur-3xl` cards) in one client component; framer does not pause animations that are off-screen. The section is imported statically in the landing page. `LandingFeatures` is not memoised and receives a new `handleOpenVault` each time the landing re-renders (`isVideoLoaded`, `hasUserInteracted`, `isCtaVisible` changes), so all children re-render; `UniversalVaultVisual` (856-861) and `NeuralCubeVisualizer` (541-542) call `Math.random()` in render, producing new keyframes on each re-render which restarts those animations (visible jump).
Failure: janky scroll/battery drain on low-end mobile; particles re-randomise when the hero state changes.
Fix: `next/dynamic` (ssr false or lazy) for `LandingFeatures`, `React.memo` + `useCallback`, generate random values once in `useMemo`/`useState`, pause with `useInView` or `useReducedMotion`, reduce blur radii.

### LA-13 | Medium | bug | `app/page.tsx:81-97, 104-127`
**Confirmed (code); audible effect Suspected.**
Evidence: `handleInteraction` iterates `[desktopVideoRef.current, mobileVideoRef.current]` and for BOTH sets `muted=false; volume=1; play()`. Both elements are mounted and `autoPlay` at all widths.
Failure: on desktop the hidden mobile `<video>` is also unmuted and playing (`display:none` does not silence audio), so the track plays twice, slightly offset (echo / +6 dB). On touch laptops (`"ontouchstart" in window`) the hidden mobile video is additionally routed through a GainNode.
Root cause: both layouts mounted (see LA-02).
Fix: render a single video; unmute only the visible one.

### LA-14 | Medium | a11y | `app/page.tsx:296-532`
**Confirmed.**
Evidence: audio unmute is only wired to `click`/`touchstart` on the `<section>` (147-148); no button/mute control, hint text is "Tap anywhere" (no keyboard path). No `prefers-reduced-motion` handling anywhere (`grep reduced-motion|useReducedMotion|MotionConfig` -> none), despite autoplaying video, infinite bobbing arrows and blur transitions (project rule requires it). The only `<h1>` is inside the `md:hidden` block (447); on desktop it is `display:none`, so the visible title exists only inside the video pixels. Toast (540) has no `role="status"`.
Fix: add a real mute/unmute `<button aria-pressed>`, `useReducedMotion` to skip autoplay/animations, a visible (or `sr-only`) `<h1>` at all widths, `role="status"` on the toast.

### LA-15 | Medium | a11y | `components/Footer.tsx:273-281, 292-318, 334-335`
**Confirmed.**
Evidence: 16 anchors, all `href="#"` (Product, Developers, Support lists, Privacy Policy, Terms of Service, three social icons). The three social anchors are icon-only with no `aria-label` (rule violation). Text colours `text-white/20`, `/30` on `#030303`: contrast roughly 1.7:1 and 2.5:1 (copyright/legal at 10 px, links 13 px) against the 4.5:1 minimum; the hero hint `text-white/30` (page.tsx:465, 522) is ~2.5:1.
Failure: dead navigation (jumps to top), unusable by screen reader users, unreadable legal links; "Privacy Policy"/"Terms" pages do not exist.
Fix: remove or implement links, add `aria-label`s, raise opacity to >= 60%.

### LA-16 | Medium | duplicate / bug | `app/page.tsx:151-193`, `app/auth/page.tsx:53-108`, `app/dashboard/layout.tsx`
**Confirmed.**
Evidence: the same `getSession -> getUser -> recoverFromAuthError -> clearLocalAuthSession -> clearReturningUser` block is copy-pasted in three files; `showPendingDeletedNotice`/redirect handling differs between them. On landing, the `onAuthStateChange` handler (185-193) redirects to `/dashboard` and calls `markReturningUser` for ANY session before `getUser()` has validated it.
Failure: a user whose account was deleted (stale local JWT) is bounced `/` -> `/dashboard` -> `/` (and briefly flagged returning) before validation catches it. The three copies already diverge (toast vs redirect).
Root cause: no shared "resolve session" helper.
Fix: one `lib/authSession.ts` function `resolveValidatedSession()` returning `{user}|{recovered, deleted}`; call it from all three; make the listener only react to SIGNED_IN/SIGNED_OUT.

### LA-17 | Low | duplicate | `app/layout.tsx:34-50`, `lib/themePreferences.ts:4-7`, `components/BookmarkContainer.tsx:122-124`, `app/page.tsx:255`
**Confirmed.**
Evidence: the theme key names and the "session > default > legacy > dark" resolution + legacy migration exist three times (inline script, `themePreferences.ts`, direct `localStorage.setItem("vaultix-default-theme", ...)` / `sessionStorage.getItem("vaultix-session-theme")` literals in `BookmarkContainer`). Mobile detection exists as `window.innerWidth < 768` per frame (`page.tsx:255`), `resize` listener in `BookmarkCard.tsx:30`, touch sniffing at `page.tsx:104`, plus CSS `md:`. Service-role admin client is created separately in `api/auth/account-status`, `api/auth/welcome`, `api/delete-account` (rule says one server-only module).
Fix: build the inline script from the exported constants (or generate it from a template string in `themePreferences.ts`), add a `useMediaQuery`/`useIsMobile` hook, one `lib/supabaseAdmin.ts`.

### LA-18 | Medium | consistency (lint) | multiple
**Confirmed (ESLint run).**
`npx eslint` on this slice reports errors: `no-explicit-any` at `page.tsx:50,51,58,59,113`, `LandingFeatures.tsx:245,293`, `LoadingLogo.tsx:46`; `react-hooks/purity` (`Math.random` in render) at `LandingFeatures.tsx:541,542,856,859,861`; `react-hooks/set-state-in-effect` at `LoadingLogo.tsx:17`, `ChromaKeyVideo.tsx:119`. Warnings: unused `desktopGainRef` (`page.tsx:41`), unused catch params at `page.tsx:128,223,225,241,247`, unused imports/functions (LA-10), two `<img>` (`LandingFeatures.tsx:927,1066`). `tsc --noEmit` is clean. `npm run lint` therefore exits non-zero (Next 16 `build` does not lint, so production is unaffected).
Fix: fix or remove each; the `any` ones become `unknown`/`Variants`/typed props.

### LA-19 | Low | a11y | `app/auth/page.tsx:226-237, 242-248`, `components/LoadingLogo.tsx:74-77`
**Confirmed.**
Evidence: `<label>` elements have no `htmlFor`/nesting and the `<input>` has no `id`/`name`/`autoComplete`/`maxLength`; the "Gmail" label labels a `<div>`; no `<form>` so Enter does not submit; `LoadingLogo`'s fixed overlay has no `role="status"`/`aria-live`/`aria-busy` and does not trap focus, so keyboard users can tab behind it. Heading levels on desktop skip the visible `h1` (`lg:hidden`).
Fix: associate labels, wrap in `<form onSubmit>`, add `maxLength`, add status semantics to the overlay.

### LA-20 | Low | bug / memory | `app/page.tsx:195-203, 209-272, 139-141, 148`
**Confirmed (code).**
Evidence: (a) `AudioContext` created at line 115 is never `close()`d in the effect cleanup; every mount that touches a touch device leaks a context + MediaElementSource (browsers cap live contexts). (b) `window.setTimeout(... 4200)` for the toast (139) is never cleared on unmount. (c) the rAF loop runs for the page lifetime (even after the CTA is shown and the video ended) and reads `window.innerWidth` each frame. (d) `touchstart` listener added without `{ passive: true }` (148; Lighthouse "non-passive listener"), and touch devices fire both `touchstart` and `click`, so `handleInteraction` runs twice. (e) `getSession().then(...)` has no cancellation guard, so it can `router.replace` / set state after unmount. (f) `(video as any).__audioConnected` expando (50-59) instead of a `WeakMap`.
Fix: close the context in cleanup, track the toast timer in a ref, drive the CTA from `timeupdate`/`ended`, stop the loop when done, `passive: true`, `let cancelled` flag.

### LA-21 | Low | bug / type-safety | `components/LoadingLogo.tsx:25-31, 46-48, 17`
**Partly Suspected.**
Evidence: `containerVariants.animate.transition = { staggerChildren, repeat: Infinity, repeatDelay }` is on the parent, which animates no values; the child `letterVariants.animate.transition` has no `repeat`. So the pulse likely runs once (~1.4 s) and the letters then rest at `opacity: 0.3` while a long load continues (Suspected, needs visual check). `ease: "easeInOut" as any`. Variant objects and the `letters` array are recreated every render (could be module constants). `setShow(false)` in an effect is the lint error.
Fix: put `repeat: Infinity` in the child transition, `as const`, hoist constants, derive `show` instead of state.

### LA-22 | Low | dead-code | `app/globals.css`, `tailwind.config.ts`, `LoadingLogo.tsx:75`, `LandingFeatures.tsx:479,1132,1143`
**Confirmed.**
Evidence: `@keyframes pulse-slow` / `.animate-pulse-slow` have no users (grep); `--accent`, `--accent-secondary`, `--color-themeAccent` unused; `tailwind.config.ts` is not loaded (LA-01); `animate-in fade-in` (LoadingLogo) needs the removed `tailwindcss-animate` plugin (not installed) so the fade never runs; `shadow-glow` / `shadow-pulse` are not defined in any theme. `resetThemeToDefault`, `DEFAULT_THEME_KEY`/`SESSION_THEME_KEY` exports, `getLastReturningUserId`/`markDeletedAccountNotice` exports are internal-only or unused.
Fix: delete unused CSS/classes/config; replace `animate-in` with framer or a `@keyframes`.

### LA-23 | Low | a11y | `app/globals.css:317-327`
**Confirmed.**
Evidence: `html, body { scrollbar-width: none; -ms-overflow-style: none }` plus `::-webkit-scrollbar { display:none }` applied globally.
Failure: on desktop, no scroll position indicator and no draggable scrollbar anywhere (landing page is very long); `.hide-scrollbar` already exists for opt-in.
Fix: remove the global rule, keep `.hide-scrollbar` where wanted.

### LA-24 | Low | duplicate / consistency | `app/page.tsx:298, 548-559, 324-331, 420-426`
**Confirmed (code).**
Evidence: `LoadingLogo` is rendered twice while loading: fixed overlay (298) and an inline copy inside `absolute inset-0` of `<main>` (555), which is as tall as the whole page, so the inline logo is vertically centred far below the viewport; effectively dead. Desktop `onCanPlay` calls `setIsVideoLoaded(true)` (330), mobile `onCanPlay` does not (425). The overlay also covers the page while scrolling. `videoKey` (33) built from `Date.now()`/`Math.random()` in a lazy initializer is just a constant `key`; harmless for hydration (keys are not serialised) but pointless.
Fix: keep one loader, align the handlers (shared `onVideoReady`), drop `videoKey`.

### LA-25 | Low | security | `lib/authSession.ts:131-153` -> `app/api/auth/account-status/route.ts`
**Confirmed (route read; owned by another agent).**
Evidence: unauthenticated POST `{userId}` -> service-role `auth.admin.getUserById` -> `{exists:boolean}`; catch returns `exists:true`; no rate limit; the client fails open (`return true`) on any non-OK/exception, with no timeout/`AbortController`.
Failure: a user-existence oracle by UUID (not practically enumerable; low risk), and an open endpoint that spends service-role calls; a hung request leaves the CTA unresponsive.
Fix: rate-limit or require the Bearer token, add a fetch timeout.

### LA-26 | Low | SEO / consistency | `app/layout.tsx:8-17`
**Confirmed.**
Evidence: static `title: "VaultIX"`/description only. No `metadataBase`, Open Graph/Twitter cards, `viewport`/`themeColor` export, `robots`, `sitemap`, `manifest` (`ls app` shows none). `/auth` has no `metadata` (it is a client component, cannot export it). Landing hero copy lives in a video; the `h1` is hidden on desktop (LA-14).
Fix: add `metadataBase`, OG/Twitter image, `robots.ts`, per-route metadata via small server `layout.tsx`/`page.tsx` wrappers; mark `/auth` `noindex`.

### LA-27 | Low | type-safety | `lib/supabaseClient.ts:3-4`, `components/LandingFeatures.tsx:245,293,307`, `app/page.tsx:50-59,113`
**Confirmed.**
Evidence: `process.env.NEXT_PUBLIC_SUPABASE_URL!` / `..._ANON_KEY!` with no check (missing env gives an opaque "supabaseUrl is required" at import, which also runs during SSR of every client page); `HybridRefinedSection({...}: any)`, `BentoCard({...}: any)` and `React.cloneElement(icon, { size: 18 })` on `any`.
Fix: validate env once and throw a clear message; typed `Props` (`ReactNode`/`ReactElement<{size?:number}>`).

### LA-28 | Low | bug (UX) | `app/page.tsx:274-294`
**Confirmed.**
Evidence: for returning users `await validateStoredReturningUser()` (a network fetch, no timeout) runs before `setIsAuthStarting(true)`.
Failure: on a slow/hanging API the button appears dead; repeated clicks launch several validations and several OAuth redirects.
Fix: set a pending flag first, disable the button, add a timeout.

### LA-29 | Low | consistency | multiple
**Confirmed.**
- `app/page.tsx:22` `import { default as LandingFeatures }`; `LoadingLogo`/`ThemeContext`/`lib/*` use no semicolons and double quotes, `page.tsx`/`Footer`/`LandingFeatures` mix semicolons and single quotes.
- `ChromaKeyVideo` uses a named export (rules: default export per component file).
- `Footer.tsx:1` `"use client"` is unnecessary (no state/effects/handlers); `new Date().getFullYear()` is evaluated at render, a theoretical SSR/client mismatch on 31 Dec.
- `handleCreateAccount` uses `router.push("/dashboard")` (`auth/page.tsx:155`), so Back returns to `/auth?profile=1` (session present -> profile step shown again); use `replace`.
- `tsconfig.json:407` `baseUrl` is redundant with `paths` (TS 5), trailing space; `allowJs: true` with no JS files.
- `app/page.tsx:186` unused `event` param; `auth/page.tsx:98` callback parameter `session` shadows the state variable.
### LA-30 | Low | dependency | `package.json`
**Confirmed (repo grep).**
Evidence: `@supabase/auth-helpers-nextjs` (deprecated upstream) and `resend` have zero imports under `app/`, `components/`, `lib/`, `types/` and are not mentioned in docs.
Fix: remove after confirming with the owner (the repo rule says ask before changing packages).

### LA-31 | Low | security / performance | `next.config.ts:3-5`
**Suspected (needs response headers).**
Evidence: config is empty. No `headers()` for security (CSP, `X-Content-Type-Options`, `Referrer-Policy`, `frame-ancestors`) and none for caching of `/ex2.mp4` and images. The inline theme script and Google favicon requests (`LandingFeatures.tsx:891,1030` load `www.google.com/s2/favicons` on every landing view, a third-party call for demo content) would need CSP allowances.
Fix: add `headers()` with security headers and `Cache-Control: public, max-age=31536000, immutable` for the video (after renaming with a content hash), self-host the demo favicons.

### LA-32 | Low | bug / redundant | `lib/authSession.ts:7-28`
**Confirmed.**
Evidence: in `isDeletedAccountError`, the first clause (`includes("user from sub claim in jwt does not exist")`) is a strict subset of the second (`sub claim` + `jwt` + `does not exist`); both rely on English error text.
Failure: a Supabase wording change silently disables deleted-account recovery (user stuck with a dead session).
Fix: also match `error.code`/`status` (`user_not_found`, 403) and drop the redundant clause.

### LA-33 | Low | performance | `components/LandingFeatures.tsx:927, 1066`, `Footer.tsx:21`
**Confirmed.**
Evidence: raw `<img src="/vaultix-icon.png">` (636 KB) and `<img src="/robot-user.png">` (278 KB) rendered at 18 px with `alt="favicon"`; `Footer` uses `next/image` for the same 636 KB source at 48 px (optimised, but the original stays large). Decorative alt text should be empty.
Fix: resized 64 px assets, `next/image` or CSS background, `alt=""`.

### LA-34 | Low | hydration (benign today) | `app/ThemeContext.tsx:94-103`
**Confirmed (code); not an active bug.**
Evidence: `useState(() => resolveStoredTheme())` returns `"dark"` on the server and the stored theme on the client; `isHydrated` flips true only after a `requestAnimationFrame`. `theme` is not rendered into markup by `ThemeProvider`, and the only theme-dependent consumer (`BookmarkContainer`) is gated by `isHydrated` in the dashboard layout, so no mismatch occurs today. The rAF adds one extra frame in which the dashboard shows the `LoadingLogo` (flash) on every load, and a new consumer rendering `theme` outside the gate would produce a hydration mismatch.
Fix: initialise `"dark"` on both sides and read storage in an effect (or read `document.documentElement.dataset.theme`); drop the rAF.

### Checked and OK (no finding)
- Theme flash: the inline script runs before first paint; no flash on load.
- `redirectTo` is built from `window.location.origin` (no open redirect; Supabase also enforces an allowlist).
- Storage access is guarded by `typeof window` in `lib/*`; no secrets or server-only env vars are referenced in client code (only `NEXT_PUBLIC_*`).
- No Supabase table queries in this slice (auth + `account-status` only), so no RLS exposure here.
- `tsc --noEmit` passes; effect cleanups for the auth subscription, rAF loop, and timers on landing (except toast timer, LA-20) are present.
- `postcss.config.mjs` and `eslint.config.mjs` are standard and correct for Tailwind 4 / Next 16.
