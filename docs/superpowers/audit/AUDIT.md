# VaultIX audit: consolidated findings

**Status:** historical. The findings below describe the code as of 25 Nov 2026, **before** the cleanup. See the [cleanup plan](../plans/2026-11-25-codebase-cleanup.md) for how each was handled and [TODO.md](../TODO.md) for what is left.

Last verified: 25 Nov 2026, branch `codebase-cleanup` @ `177433b`. Read-only audit: no project source file was changed. This file is the single source of truth; it merges `01-landing-auth-theme.md` (LA), `02-dashboard-bookmarks.md` (DB), `03-api-email-account-db.md` (API, OOS) and `04-cross-cutting.md` (CC). The live Supabase schema was not available during the audit; the gap review (25 Nov 2026) applied the live-schema facts in `DECISIONS.md` §2, added V-096 to V-104 and revised entries in place (each marked "Revised 25 Nov 2026 (gap review)"; changelog in `GAP-REVIEW.md`). Findings that still depend on `bookmarks` RLS, Storage policies or indexes stay Suspected. The committed webhook secret's value is deliberately never written in this file.

## Contents

1. Summary
2. Toolchain results
3. Needs owner decision
4. Brief coverage
5. Proposed fix phases
6. Findings (V-001 to V-104)
7. Appendix: source ID to consolidated ID

## 1. Summary

**104 consolidated findings**: 95 from 144 source findings (144 mapped; 4 entries have no source ID because they come from report sections or the brief, not from a numbered finding), plus 9 from the gap review (V-096 to V-104, no source ID).

| Severity | Count |
|---|---|
| Critical | 2 |
| High | 10 |
| Medium | 51 |
| Low | 41 |
| **Total** | **104** |

Counts by owner-brief section (an entry can carry several tags, so rows do not sum to the total):

| Section | Total | Critical | High | Medium | Low |
|---|---|---|---|---|---|
| Frontend | 63 | 0 | 6 | 33 | 24 |
| Backend | 25 | 2 | 4 | 15 | 4 |
| Code Quality | 35 | 0 | 2 | 14 | 19 |
| Dependencies | 3 | 0 | 1 | 1 | 1 |
| DB-Tables | 8 | 0 | 0 | 4 | 4 |
| DB-Schemas | 3 | 0 | 0 | 1 | 2 |
| DB-Relationships | 5 | 0 | 1 | 4 | 0 |
| DB-Indexes | 4 | 0 | 0 | 3 | 1 |
| DB-Objects | 9 | 1 | 1 | 4 | 3 |
| RLS | 6 | 0 | 0 | 6 | 0 |
| Supabase-Auth | 19 | 0 | 0 | 16 | 3 |
| Performance | 20 | 0 | 2 | 10 | 8 |
| Security | 30 | 2 | 4 | 18 | 6 |
| Testing-gap | 2 | 0 | 0 | 2 | 0 |

The two Critical items are in the public repo / unauthenticated-endpoint class: V-001 (committed webhook secret in a PUBLIC repo, rotate now) and V-002 (`/api/send-email` open to the internet). Severity was set by the reports; where they disagreed the entry says so (for example V-063, rated Low because the endpoint is secret-gated). Gap-review severities: V-096, V-097, V-098, V-102 Medium; V-104 Low after the owner screenshot; V-099, V-100, V-101, V-103 Low. V-039 becomes Critical if the `bookmarks` policy check shows RLS missing or unscoped.

### Index

| ID | Severity | Title | Sections |
|---|---|---|---|
| [V-001](#v-001) | Critical | Webhook secret and production URL committed in SQL in a PUBLIC repo | Security, Backend, DB-Objects |
| [V-002](#v-002) | Critical | `/api/send-email` is unauthenticated and injects raw input into an email to the owner | Security, Backend |
| [V-003](#v-003) | High | Production dependencies with known vulnerabilities (2 critical) | Dependencies, Security |
| [V-004](#v-004) | High | User-controlled text interpolated unescaped into four email templates | Security, Backend |
| [V-005](#v-005) | High | `delete-account` is not atomic: files and rows are destroyed before the auth delete can fail | Backend, DB-Relationships, Security |
| [V-006](#v-006) | High | Admin-deletion trigger may error and block user deletes (`extensions.net.http_post`, no exception handler) | DB-Objects, Backend |
| [V-007](#v-007) | High | Tailwind `dark:` utilities follow the OS setting, not the in-app theme | Frontend, Code Quality |
| [V-008](#v-008) | High | One shared `mediaFile` state is never reset when the modal closes | Frontend |
| [V-009](#v-009) | High | Storage and row mutations are not ordered or compensated (edit, delete, failed insert) | Frontend, Backend, Security |
| [V-010](#v-010) | High | Card derives media type from keywords, not from the stored file; link and thumbnail precedence wrong | Frontend |
| [V-011](#v-011) | High | `BookmarkCard` defines components inside its render, remounting iframes and videos on every parent render | Frontend, Performance, Code Quality |
| [V-012](#v-012) | High | Hero video mounted twice (6.4 MB source) and both copies are unmuted | Frontend, Performance |
| [V-013](#v-013) | Medium | `/api/auth/account-status` is a public user-existence oracle spending service-role calls | Security, Backend, Supabase-Auth |
| [V-014](#v-014) | Medium | `account-status` reports `exists:false` on any Supabase error, clearing a real user's returning flag | Backend, Supabase-Auth |
| [V-015](#v-015) | Medium | Welcome email: dedupe flag lives in user-writable `user_metadata`, mail sent before the flag is set | Backend, Supabase-Auth, Security |
| [V-016](#v-016) | Medium | `delete-account` rollback leaves the skip flag set; raw Auth error returned to the UI | Backend, Security, Supabase-Auth |
| [V-017](#v-017) | Medium | In-memory request locks give false assurance on Vercel | Backend, Code Quality |
| [V-018](#v-018) | Medium | Feedback form: no length limit, no in-flight guard, client-controlled email and status | Frontend, Backend, RLS, Security |
| [V-019](#v-019) | Medium | Owner's personal email hard-coded; webhook host in SQL differs from the documented production URL | Security, Backend, DB-Objects |
| [V-020](#v-020) | Medium | Admin deletion path may leave bookmarks, complaints and media behind while the mail says everything was removed | DB-Relationships, DB-Objects, Backend |
| [V-021](#v-021) | Medium | Server-side duplication: three admin clients, three mail transporters, three email shells, two Bearer checks | Backend, Code Quality |
| [V-022](#v-022) | Medium | Dashboard auth guard is client-only, shows the shell before validation, ignores `SIGNED_OUT`, and awaits Supabase calls inside `onAuthStateChange` | Supabase-Auth, Security, Frontend, Backend |
| [V-023](#v-023) | Medium | Sign-out revokes ALL sessions (global scope) and keeps returning-user flags | Supabase-Auth, Security |
| [V-024](#v-024) | Medium | Supabase client uses the implicit OAuth flow (tokens in the URL fragment) | Supabase-Auth, Security |
| [V-025](#v-025) | Medium | `/auth` auto-starts Google OAuth on every visit for returning users (possible redirect loop, no account chooser) | Supabase-Auth, Frontend |
| [V-026](#v-026) | Medium | OAuth start failure leaves the full-screen loader up forever | Frontend, Supabase-Auth |
| [V-027](#v-027) | Medium | Session validation logic copy-pasted into three places and landing redirects before validation | Supabase-Auth, Code Quality, Frontend |
| [V-028](#v-028) | Medium | Profile and email update errors ignored: UI says success when the update failed | Frontend, Supabase-Auth |
| [V-029](#v-029) | Medium | Unstable ThemeContext functions re-subscribe the dashboard auth listener and can revert a just-chosen default theme | Frontend, Supabase-Auth, Performance |
| [V-030](#v-030) | Medium | Bookmarks page can stay on the loading logo forever after a transient `getUser` failure | Frontend |
| [V-031](#v-031) | Medium | Bookmarks are loaded with `select("*")`, no pagination, on every route change; rows beyond the API cap vanish silently | Frontend, Performance, DB-Indexes, Backend |
| [V-032](#v-032) | Medium | Categories page: the filter cannot be cleared and `Media+URL` bookmarks can never be selected | Frontend |
| [V-033](#v-033) | Medium | Optimistic (`opt-...`) bookmarks accept edit, archive and delete while the insert is still running | Frontend, DB-Tables |
| [V-034](#v-034) | Medium | Edit has no validation and writes `url: ""` where create writes `null` | Frontend, DB-Tables |
| [V-035](#v-035) | Medium | Upload filename, type and size are not validated | Security, Frontend |
| [V-036](#v-036) | Medium | Flat, public `media` bucket without per-user paths; Storage policies unknown | Security, RLS, Backend |
| [V-037](#v-037) | Medium | Bookmark URLs are not validated; the media overlay iframes the raw value (`javascript:` self-XSS) | Security, Frontend |
| [V-038](#v-038) | Medium | `ixEngine` and the card mis-parse hostnames and match domains by substring | Frontend, Code Quality |
| [V-039](#v-039) | Medium | Bookmark access relies only on RLS: no `user_id` filter and no affected-rows check | RLS, Security, Frontend |
| [V-040](#v-040) | Medium | BookmarkContainer error handling and rollback are inconsistent; failed archive or delete triggers a full-screen refetch | Frontend, Supabase-Auth |
| [V-041](#v-041) | Medium | Bookmark list is expensive per card: full-size images, per-card resize listeners, per-card `whileInView`, no lazy loading | Performance, Frontend |
| [V-042](#v-042) | Medium | Analytics fetches all rows twice on mount and refetches everything on every realtime event | Performance, Frontend, DB-Indexes |
| [V-043](#v-043) | Medium | Add/edit and delete modals and the toolbar lack dialog semantics, labels and keyboard support | Frontend |
| [V-044](#v-044) | Medium | Bookmark card actions are invisible to keyboard and touch tablets; clickable divs and unlabeled controls | Frontend |
| [V-045](#v-045) | Medium | Landing hero and auth form accessibility (no mute control, no reduced-motion, hidden h1, unlabeled inputs, loader semantics) | Frontend |
| [V-046](#v-046) | Medium | Footer: 16 dead `href="#"` links, unlabeled social icons, low-contrast text | Frontend |
| [V-047](#v-047) | Medium | `force-dynamic` on the root layout makes every route dynamic (and hides a `useSearchParams` Suspense issue) | Performance, Frontend |
| [V-048](#v-048) | Medium | Icon and image assets: 404ing SVG favicon, duplicate 637 KB icon, oversized images used at 18 to 64 px | Performance, Frontend, Code Quality |
| [V-049](#v-049) | Medium | `LandingFeatures.tsx`: about 310 of 1156 lines are dead code (12 unused components, 9 unused imports, dead prop, duplicate visualizer) | Code Quality, Frontend, Performance |
| [V-050](#v-050) | Medium | `LandingFeatures` animation load and `Math.random()` in render | Performance, Frontend |
| [V-051](#v-051) | Medium | `npm run lint` fails: 111 problems (58 errors, 53 warnings) | Code Quality, Testing-gap |
| [V-052](#v-052) | Medium | Explicit `any`, nullable `as` casts and unvalidated metadata preferences | Code Quality, Frontend, Supabase-Auth |
| [V-053](#v-053) | Medium | Unused packages: `resend`, `@supabase/auth-helpers-nextjs`, `html2canvas` (plus type-major mismatch and stale README) | Dependencies, Security, Code Quality |
| [V-054](#v-054) | Medium | Toast: two UIs, three timers, timer restart and never cleared | Frontend, Code Quality |
| [V-055](#v-055) | Medium | `Sidebar` and `MobileSidebar` duplicate nav data, active-link logic and logout; both always mounted; unlabeled icon buttons | Frontend, Code Quality |
| [V-056](#v-056) | Medium | Media helpers duplicated: path parsing, file naming, priority mapping, upload block | Code Quality, Frontend, Backend |
| [V-057](#v-057) | Medium | Theme and preference handling duplicated; container validates the user a second time | Code Quality, Frontend, Performance |
| [V-058](#v-058) | Medium | Live Supabase schema not reviewed: RLS, Storage policies, FKs, indexes, constraints, Realtime, triggers all unverified | RLS, DB-Tables, DB-Schemas, DB-Relationships, DB-Indexes, DB-Objects, Security |
| [V-059](#v-059) | Medium | No automated test suite | Testing-gap, Code Quality |
| [V-060](#v-060) | Low | Dead component files: two 0-byte components, `ChromaKeyVideo`, `ImportanceBadge` | Code Quality |
| [V-061](#v-061) | Low | Unused imports, dead branches and stale comments in BookmarkContainer, BookmarkCard and analytics | Code Quality |
| [V-062](#v-062) | Low | Dead CSS, classes, config and unused exports | Code Quality |
| [V-063](#v-063) | Low | `account-deleted` webhook: non-constant-time secret compare and unvalidated body | Security, Backend |
| [V-064](#v-064) | Low | Any valid access token can delete the account; the "type DELETE" check is browser-only | Security, Backend, Supabase-Auth |
| [V-065](#v-065) | Low | `supabase/README.md` and `README.md` describe things that do not exist; no baseline migration | DB-Schemas, DB-Objects, Code Quality |
| [V-066](#v-066) | Low | API routes handle errors and runtime inconsistently | Backend, Code Quality |
| [V-067](#v-067) | Low | Env vars asserted with `!` and `user.email!`, no startup validation | Code Quality, Security, Backend |
| [V-068](#v-068) | Low | `types/bookmark.ts` does not match the real schema; Supabase client untyped | DB-Tables, Code Quality |
| [V-069](#v-069) | Low | Schema smells visible from code: derived and redundant columns, semantic mismatches, write-only table | DB-Tables, DB-Schemas |
| [V-070](#v-070) | Low | `ixEngine` is unfinished: dead output, junk tags, orphaned importance vocabulary | Code Quality, Frontend |
| [V-071](#v-071) | Low | Search ignores `description` and `url`, runs un-memoised and un-debounced | Frontend, Performance |
| [V-072](#v-072) | Low | Sort and View menus can stack open (React `stopPropagation` blocks the document click handler) | Frontend |
| [V-073](#v-073) | Low | Greeting falls back to the owner's name for users without a name | Frontend |
| [V-074](#v-074) | Low | Production `console.log` of Realtime payloads; Realtime channel unfiltered; weak optimistic-row matching | Security, Frontend, Code Quality |
| [V-075](#v-075) | Low | `BookmarkContainer.tsx` is a 1025-line component doing everything | Frontend, Code Quality |
| [V-076](#v-076) | Low | Thumbnail branches and action buttons duplicated across card layouts | Frontend, Code Quality |
| [V-077](#v-077) | Low | Optimistic blob URLs are never revoked | Performance, Frontend |
| [V-078](#v-078) | Low | After replacing media on edit, the card keeps the old thumbnail until a Realtime update | Frontend, DB-Objects |
| [V-079](#v-079) | Low | Add/edit modal shows "New Bookmark" copy in edit mode; no submit pending state; `editPriority` can be `""` | Frontend |
| [V-080](#v-080) | Low | Four near-empty dashboard route pages each remount the container (state lost, refetch, resubscribe) | Frontend, Code Quality, Performance |
| [V-081](#v-081) | Low | Landing page leaks and wasted work: AudioContext never closed, toast timer, permanent rAF loop, non-passive touch listener, no cancel guard | Frontend, Performance |
| [V-082](#v-082) | Low | `LoadingLogo` pulse probably runs once; `set-state-in-effect`; variants recreated each render | Frontend, Code Quality |
| [V-083](#v-083) | Low | Scrollbars are hidden globally | Frontend |
| [V-084](#v-084) | Low | Landing renders two loaders and mobile/desktop video handlers differ | Frontend, Code Quality |
| [V-085](#v-085) | Low | Minimal SEO and metadata: no `metadataBase`, OG/Twitter, viewport, robots, sitemap, `/auth` noindex | Frontend |
| [V-086](#v-086) | Low | Landing CTA shows no pending state while the returning-user check runs (no timeout) | Frontend, Supabase-Auth |
| [V-087](#v-087) | Low | Style and structure inconsistencies: quotes, semicolons, indent, import paths, `ThemeContext` location, needless `"use client"`, `push` vs `replace` | Code Quality, Frontend |
| [V-088](#v-088) | Low | No security headers or cache headers; Google favicons fetched on every landing view | Security, Performance |
| [V-089](#v-089) | Low | `isDeletedAccountError` depends on English error text and has a redundant clause | Supabase-Auth, Code Quality |
| [V-090](#v-090) | Low | ThemeProvider hydration: initial state differs server/client and an extra animation frame shows the loader | Frontend, Performance |
| [V-091](#v-091) | Low | Analytics window start keeps the current time of day, so the first bar is slightly low | Frontend |
| [V-092](#v-092) | Low | PDF export clips on narrow viewports, includes the button, and fails silently | Frontend |
| [V-093](#v-093) | Low | Analytics consistency: `priority === 3` magic number, archived counted, `COLORS` count, toast timer never cleared | Frontend, Code Quality |
| [V-094](#v-094) | Low | Date formatting duplicated | Code Quality |
| [V-095](#v-095) | Low | Bundle and code splitting not optimised: recharts statically imported, landing and dashboard are client-only | Performance, Frontend, Dependencies |
| [V-096](#v-096) | Medium | `complaints.user_id` FK has no `ON DELETE` rule: deleting any user who filed feedback fails outside the app | DB-Relationships, Backend, Supabase-Auth |
| [V-097](#v-097) | Medium | `bookmarks.user_id` has no FK, is nullable and has no default: no cascade, orphans possible, ownership set by the client | DB-Relationships, DB-Tables, RLS, Security |
| [V-098](#v-098) | Medium | Webhook secret and URL sit in the trigger function body, readable by anyone with database or dashboard access | Security, DB-Objects, Backend |
| [V-099](#v-099) | Low | `bookmarks` column contract is loose: nullable `created_at`, unchecked `priority`, a `'General'` default the app never writes, blank titles allowed | DB-Tables, Frontend |
| [V-100](#v-100) | Low | `bookmarks.visit_count` is a dead column | DB-Tables, Code Quality |
| [V-101](#v-101) | Low | `update_updated_at` trigger function has a mutable `search_path`; `updated_at` is maintained but never read | DB-Objects, Security |
| [V-102](#v-102) | Medium | Realtime handlers accept every payload row: with `bookmarks` in `supabase_realtime`, RLS SELECT is the only thing keeping other users' rows off screen | RLS, Security, Frontend, Performance |
| [V-103](#v-103) | Low | Indexes unverified: the main queries want `bookmarks (user_id, created_at desc)` and the complaints FK has no index | DB-Indexes, Performance |
| [V-104](#v-104) | Low | Supabase Auth Site URL and redirect allow-list not reviewed (old host, possible wildcard, domain change) | Supabase-Auth, Security |

## 2. Toolchain results

Run on 25 Nov 2026 by the audit and re-verified by the coordinator.

| Command | Result |
|---|---|
| `npm run lint` | exit 1: **111 problems (58 errors, 53 warnings)**. Errors: 25 `react-hooks/static-components` (`BookmarkCard.tsx`), 23 `no-explicit-any`, 8 `react-hooks/purity` (`Math.random` in render, `LandingFeatures.tsx`), 2 `react-hooks/set-state-in-effect`. See V-051. |
| `npx tsc --noEmit` | exit 0, no output |
| `npm run build` | exit 0, compiled in 17.4 s. Every page is dynamic (`force-dynamic` in the root layout, V-047); only `/icon.png` is static. Only warning is a Node 26 `DEP0205` deprecation from the toolchain, not project code. |
| `npm audit --omit=dev` | **14 vulnerabilities (2 critical, 6 high, 6 moderate)**. Critical: `next` 16.1.6 and `jspdf` <=4.2.0 (V-003). |
| `npm outdated` | Only minor and patch drift matters; majors available for eslint, framer-motion, nodemailer, typescript, @types/node (V-003). |
| Tests | None exist (V-059). |
| Not run | The app at runtime, any Supabase query, any email send, any Lighthouse trace. `.env.local` was never read. |

Build's Tailwind finding: compiled CSS wraps `dark:` utilities in `@media (prefers-color-scheme:dark)` (V-007). Facts also verified by the coordinator: `CategoryFilter.tsx` and `SearchBar.tsx` are 0 bytes and unused, `ChromaKeyVideo.tsx` is unused (V-060), and `mediaFile` is reset only after a successful save, never on modal close (V-008).

## 3. Needs owner decision

Every entry below changes visible UI or behaviour, or needs approval (packages, DB, secrets, new env vars, assets).

**Rulings already made (25 Nov 2026, `DECISIONS.md` §1):**
- D1: secret values are never visible, so the webhook secret and URL move to Supabase Vault (V-001, V-098).
- D2: the live domain is vaultix-sk.vercel.app, and the webhook URL is not hard-coded (V-019, V-098, V-104).
- D3: visible bug fixes are allowed; design and layout stay as they are.
- D4: sign-out ends only this device's session, sign-in switches to PKCE, and auto sign-in stays without loops (V-023 to V-026).
- D5: security upgrades approved; remove `html2canvas` and `@supabase/auth-helpers-nextjs`; keep `jspdf`, `html-to-image` and `nodemailer` (V-003, V-053).
- D6: a small Vitest setup is approved (V-059).
- D7: the feedback recipient moves to a `FEEDBACK_TO_EMAIL` env var (V-002, V-019).
- D8: keep `resend` (V-003, V-053).

The rows below stay for traceability. Where a D-ruling applies, the only owner action left is the hands-on step. Entries not listed (pure deletions, type-only changes, internal refactors, documentation) can proceed without a ruling, but each still gets the verification listed in its entry.

| ID | Severity | Title | Why it needs a ruling | Owner action |
|---|---|---|---|---|
| V-001 | Critical | Webhook secret and production URL committed in SQL in a PUBLIC repo | Needs owner approval (secret rotation, edit of a committed migration). | Rotate the secret in Vercel and re-create the function in the Supabase SQL editor with the new value; confirm which deployment host is live (see V-019); decide on history rewrite. |
| V-002 | Critical | `/api/send-email` is unauthenticated and injects raw input into an email to the owner | Behaviour change (auth required, sender data source, optional new recipient env var). | Approve the new env var for the recipient (or use `GMAIL_USER`); approve a rate-limit store if one needs a table or package. |
| V-003 | High | Production dependencies with known vulnerabilities (2 critical) | Package changes need owner approval (CLAUDE.md). | Approve each package change and the nodemailer decision. |
| V-004 | High | User-controlled text interpolated unescaped into four email templates | Low-impact visible change in email text for unusual names. |  |
| V-005 | High | `delete-account` is not atomic: files and rows are destroyed before the auth delete can fail | Behaviour and DB change. | Provide or approve the FK cascade SQL; test deletion with a throwaway account. |
| V-006 | High | Admin-deletion trigger may error and block user deletes (`extensions.net.http_post`, no exception handler) | DB change. | Run the verification SQL and the corrected migration in the Supabase SQL editor. |
| V-007 | High | Tailwind `dark:` utilities follow the OS setting, not the in-app theme | Visible UI change. |  |
| V-008 | High | One shared `mediaFile` state is never reset when the modal closes | Behaviour change (a stray file is no longer uploaded; bug fix). |  |
| V-009 | High | Storage and row mutations are not ordered or compensated (edit, delete, failed insert) | Behaviour change in failure paths (which orphan is preferred) and possible server route. | Approval only if a server route is chosen. |
| V-010 | High | Card derives media type from keywords, not from the stored file; link and thumbnail precedence wrong | Visible UI change. | Only if a `media_type` column is chosen (SQL). |
| V-011 | High | `BookmarkCard` defines components inside its render, remounting iframes and videos on every parent render | Small visible change (overlay exit animation). |  |
| V-012 | High | Hero video mounted twice (6.4 MB source) and both copies are unmuted | Visible UI and audio change. | Supply or approve the re-encoded video and poster. |
| V-013 | Medium | `/api/auth/account-status` is a public user-existence oracle spending service-role calls | Behaviour change for the returning-user flow if auth or rate limits are added. |  |
| V-014 | Medium | `account-status` reports `exists:false` on any Supabase error, clearing a real user's returning flag | Behaviour change on error paths of the returning-user flow. |  |
| V-015 | Medium | Welcome email: dedupe flag lives in user-writable `user_metadata`, mail sent before the flag is set | Behaviour change in email dedupe. |  |
| V-016 | Medium | `delete-account` rollback leaves the skip flag set; raw Auth error returned to the UI | User-visible error text changes. |  |
| V-017 | Medium | In-memory request locks give false assurance on Vercel | DB change if a DB lock is chosen. | Run the SQL for a lock table if chosen. |
| V-018 | Medium | Feedback form: no length limit, no in-flight guard, client-controlled email and status | Visible UI and DB change. | Run any constraint or policy SQL. |
| V-019 | Medium | Owner's personal email hard-coded; webhook host in SQL differs from the documented production URL | New env var needs approval. | Confirm the real production host; add the env var in Vercel if approved. |
| V-020 | Medium | Admin deletion path may leave bookmarks, complaints and media behind while the mail says everything was removed | DB change and email copy. | Run the FK query and any migration. |
| V-021 | Medium | Server-side duplication: three admin clients, three mail transporters, three email shells, two Bearer checks | Accent colour and fallback name unification are visible choices. |  |
| V-022 | Medium | Dashboard auth guard is client-only, shows the shell before validation, ignores `SIGNED_OUT`, and awaits Supabase calls inside `onAuthStateChange` | Behaviour change (guard and load sequence). |  |
| V-023 | Medium | Sign-out revokes ALL sessions (global scope) and keeps returning-user flags | Sign-in behaviour change. |  |
| V-024 | Medium | Supabase client uses the implicit OAuth flow (tokens in the URL fragment) | Sign-in flow change. | Confirm Supabase Auth redirect URLs allow the code exchange; approve release timing. |
| V-025 | Medium | `/auth` auto-starts Google OAuth on every visit for returning users (possible redirect loop, no account chooser) | Sign-in behaviour change. |  |
| V-026 | Medium | OAuth start failure leaves the full-screen loader up forever | Visible error state. |  |
| V-027 | Medium | Session validation logic copy-pasted into three places and landing redirects before validation | Auth-flow refactor, owner review. |  |
| V-028 | Medium | Profile and email update errors ignored: UI says success when the update failed | Visible error toast. |  |
| V-030 | Medium | Bookmarks page can stay on the loading logo forever after a transient `getUser` failure | New visible error UI. |  |
| V-031 | Medium | Bookmarks are loaded with `select("*")`, no pagination, on every route change; rows beyond the API cap vanish silently | Visible UI and data-loading change. | Index SQL if approved; confirm PostgREST `max-rows` setting. |
| V-032 | Medium | Categories page: the filter cannot be cleared and `Media+URL` bookmarks can never be selected | Visible UI change (which options to show). |  |
| V-033 | Medium | Optimistic (`opt-...`) bookmarks accept edit, archive and delete while the insert is still running | Small visible change. |  |
| V-034 | Medium | Edit has no validation and writes `url: ""` where create writes `null` | Visible validation behaviour. |  |
| V-035 | Medium | Upload filename, type and size are not validated | Visible limits (which types, what max size). |  |
| V-036 | Medium | Flat, public `media` bucket without per-user paths; Storage policies unknown | Storage and DB change; visible effect on link sharing. | Provide the Storage policy export; run migrations. |
| V-037 | Medium | Bookmark URLs are not validated; the media overlay iframes the raw value (`javascript:` self-XSS) | Visible validation. |  |
| V-038 | Medium | `ixEngine` and the card mis-parse hostnames and match domains by substring | Behaviour change in derived priority and tags. |  |
| V-039 | Medium | Bookmark access relies only on RLS: no `user_id` filter and no affected-rows check | Owner action required | Run the schema export and share it (V-058). |
| V-040 | Medium | BookmarkContainer error handling and rollback are inconsistent; failed archive or delete triggers a full-screen refetch | Visible error toasts. |  |
| V-041 | Medium | Bookmark list is expensive per card: full-size images, per-card resize listeners, per-card `whileInView`, no lazy loading | Visible loading behaviour; possible Supabase feature or plan. |  |
| V-043 | Medium | Add/edit and delete modals and the toolbar lack dialog semantics, labels and keyboard support | Keyboard behaviour change (Enter, Esc). |  |
| V-044 | Medium | Bookmark card actions are invisible to keyboard and touch tablets; clickable divs and unlabeled controls | Visible change on focus and tablet. |  |
| V-045 | Medium | Landing hero and auth form accessibility (no mute control, no reduced-motion, hidden h1, unlabeled inputs, loader semantics) | Visible UI change (mute button). |  |
| V-046 | Medium | Footer: 16 dead `href="#"` links, unlabeled social icons, low-contrast text | Visible content decision (which links stay). |  |
| V-047 | Medium | `force-dynamic` on the root layout makes every route dynamic (and hides a `useSearchParams` Suspense issue) | Behaviour-sensitive, owner review. |  |
| V-048 | Medium | Icon and image assets: 404ing SVG favicon, duplicate 637 KB icon, oversized images used at 18 to 64 px | Replaces image assets. | Approve the new image files. |
| V-050 | Medium | `LandingFeatures` animation load and `Math.random()` in render | Visible animation changes. |  |
| V-053 | Medium | Unused packages: `resend`, `@supabase/auth-helpers-nextjs`, `html2canvas` (plus type-major mismatch and stale README) | Package removal needs approval. | Approve the uninstall. |
| V-054 | Medium | Toast: two UIs, three timers, timer restart and never cleared | Toast now shows above modals. |  |
| V-058 | Medium | Live Supabase schema not reviewed: RLS, Storage policies, FKs, indexes, constraints, Realtime, triggers all unverified | Needs the owner to run SQL. | Run `docs/superpowers/audit/schema-export.sql` in the Supabase SQL editor and provide the result. |
| V-059 | Medium | No automated test suite | New dev dependencies. | Approve the test tooling. |
| V-064 | Low | Any valid access token can delete the account; the "type DELETE" check is browser-only | Optional UX and security trade-off. |  |
| V-065 | Low | `supabase/README.md` and `README.md` describe things that do not exist; no baseline migration | Owner action required | Supply the exported schema (V-058). |
| V-068 | Low | `types/bookmark.ts` does not match the real schema; Supabase client untyped | Owner action required | Schema export (V-058); approve generating types (tooling). |
| V-069 | Low | Schema smells visible from code: derived and redundant columns, semantic mismatches, write-only table | Schema redesign choices. | Provide the schema (V-058); decide. |
| V-070 | Low | `ixEngine` is unfinished: dead output, junk tags, orphaned importance vocabulary | Product decision on auto priority and tags. |  |
| V-071 | Low | Search ignores `description` and `url`, runs un-memoised and un-debounced | Visible search behaviour. |  |
| V-072 | Low | Sort and View menus can stack open (React `stopPropagation` blocks the document click handler) | Small visible change. |  |
| V-073 | Low | Greeting falls back to the owner's name for users without a name | Visible copy change. |  |
| V-076 | Low | Thumbnail branches and action buttons duplicated across card layouts | Visible change on moodboard hover. |  |
| V-079 | Low | Add/edit modal shows "New Bookmark" copy in edit mode; no submit pending state; `editPriority` can be `""` | Visible copy decision. |  |
| V-080 | Low | Four near-empty dashboard route pages each remount the container (state lost, refetch, resubscribe) | Visible state-persistence change. |  |
| V-082 | Low | `LoadingLogo` pulse probably runs once; `set-state-in-effect`; variants recreated each render | Small visible change. |  |
| V-083 | Low | Scrollbars are hidden globally | Visible UI change. |  |
| V-085 | Low | Minimal SEO and metadata: no `metadataBase`, OG/Twitter, viewport, robots, sitemap, `/auth` noindex | New asset and public metadata. |  |
| V-086 | Low | Landing CTA shows no pending state while the returning-user check runs (no timeout) | Small visible change. |  |
| V-087 | Low | Style and structure inconsistencies: quotes, semicolons, indent, import paths, `ThemeContext` location, needless `"use client"`, `push` vs `replace` | Prettier is a new dev dependency; style choice; Back behaviour. | Approve Prettier and the style. |
| V-088 | Low | No security headers or cache headers; Google favicons fetched on every landing view | CSP can break pages; needs review. |  |
| V-089 | Low | `isDeletedAccountError` depends on English error text and has a redundant clause | Behaviour change (more sessions are recognised as deleted accounts). |  |
| V-090 | Low | ThemeProvider hydration: initial state differs server/client and an extra animation frame shows the loader | Visible first-paint change. |  |
| V-091 | Low | Analytics window start keeps the current time of day, so the first bar is slightly low | Visible number change. |  |
| V-092 | Low | PDF export clips on narrow viewports, includes the button, and fails silently | Visible PDF change. |  |
| V-093 | Low | Analytics consistency: `priority === 3` magic number, archived counted, `COLORS` count, toast timer never cleared | Product decision on counting archived. |  |
| V-095 | Low | Bundle and code splitting not optimised: recharts statically imported, landing and dashboard are client-only | Visible loading placeholder; optional analyzer package. |  |
| V-096 | Medium | `complaints.user_id` FK has no `ON DELETE` rule | DB change and a data-retention choice. | Choose CASCADE or SET NULL, then run the migration. |
| V-097 | Medium | `bookmarks.user_id` has no FK, is nullable and has no default | DB change; orphan rows need a ruling. | Run the read-only orphan count, decide, then run the migration. |
| V-098 | Medium | Webhook secret and URL in the trigger function body | Secret handling (D1 and D2 already decided); needs the owner's hands. | Enable or confirm `supabase_vault`, create the two Vault secrets in the dashboard UI, run the function migration, rotate the Vercel env var. |
| V-099 | Low | `bookmarks` column contract is loose | DB change; legacy category mapping is a product call. | Run the read-only data SQL, approve the mapping, run the migration. |
| V-100 | Low | `bookmarks.visit_count` is a dead column | Destructive DB change. | Confirm the drop. |
| V-101 | Low | `update_updated_at` has a mutable `search_path` | DB change. | Run the `alter function`. |
| V-103 | Low | Indexes unverified | DB change. | Run the index SQL if no index exists. |
| V-104 | Medium | Supabase Auth URL configuration not reviewed | Auth configuration change. | Review and tighten the Site URL and redirect allow-list, and share what it contained. |

82 of 104 entries need a ruling or an owner action: 74 from the audit and 8 from the gap review. V-102 is code-only and changes nothing visible.

## 4. Brief coverage

Legend: V-IDs cover the bullet; "No issue found" gives the evidence; "Not checked yet" needs the live schema or a runtime.

### Frontend

| Brief bullet | Coverage |
|---|---|
| Component structure and reusability | V-011, V-055, V-054, V-056, V-075, V-076, V-049, V-080 |
| Duplicate components | V-055 (Sidebar vs MobileSidebar), V-054 (two toast UIs), V-076 (thumbnail ladder x3), V-049 (`RefinedCardVisualizer` vs `FilterSortVisualizer`), V-084 (two loaders), V-027 (three session bootstraps) |
| Unnecessary rendering | V-011 (remounting nested components), V-029 (unstable context value), V-041 (per-card listeners, no memo), V-050 (landing re-renders, `Math.random` in render), V-054 (toast timer restart) |
| State management | V-008 (shared `mediaFile`), V-029, V-033 (optimistic ids), V-057 (theme state in three places), V-080 (state lost per route), V-030 |
| Props and data flow | V-080, V-057 (user fetched twice instead of passed down), V-075, V-052 (`as` casts, `mode` string) |
| API and Supabase calls | V-031, V-039, V-042, V-040, V-028, V-018, V-022, V-009; full call map is in `docs/superpowers/PROJECT_OVERVIEW.md` |
| Loading and error handling | V-030, V-040, V-026, V-028, V-079, V-082, V-092 |
| Unnecessary client-side processing | V-031 (all filtering client-side over the full vault), V-071 (search recomputed every render), V-042 (client aggregation), V-038 |
| Large components to modularize | V-075 (`BookmarkContainer.tsx` 1025 lines), V-049 (`LandingFeatures.tsx` 1156 lines), V-011 (`BookmarkCard.tsx` 651 lines) |

### Backend

| Brief bullet | Coverage |
|---|---|
| API routes | V-002, V-005, V-013, V-014, V-015, V-016, V-063, V-066 |
| Server vs client responsibilities | V-009 (storage deletes from the browser), V-018 (complaint insert and mail decided client-side), V-022 (client-only guard), V-031 (client filtering), V-015 (dedupe flag writable by the client) |
| Authentication | V-002, V-013, V-022, V-023, V-024, V-025, V-064 |
| Authorization and session handling | V-039, V-022, V-023, V-036, V-064, V-027 |
| Business-logic duplication | V-021, V-027, V-056, V-057, V-055 |
| Error handling | V-016, V-066, V-040, V-014, V-063 |
| Data validation | V-002, V-004, V-018, V-034, V-035, V-037, V-063 |
| Middleware and server utilities | No `middleware.ts` or `proxy.ts` exists (checked at repo root), so the only guard is client-side: V-022. Server utilities: V-021, V-017 (in-memory locks), V-067, V-066. Gap review: the Bearer-token routes (`welcome`, `delete-account`) cannot be hit by CSRF, because they use no cookie auth. `send-email` and `account-status` accept cross-site `text/plain` POSTs, because `req.json()` ignores `Content-Type` (part of V-002 and V-013). No server code fetches user-supplied URLs, so there is no SSRF surface. |

### Code Quality

| Brief bullet | Coverage |
|---|---|
| Duplicate functions | V-021, V-055, V-056, V-094, V-057 |
| Repeated business logic | V-027, V-056, V-057 |
| Unused files | V-060, V-048 (`app/icon.png` duplicates `public/vaultix-icon.png`), V-007 and V-062 (`tailwind.config.ts` never loaded) |
| Dead code | V-049, V-060, V-061, V-062, V-070, V-084 |
| Unused imports and variables | V-061, V-049, V-051 (36 `no-unused-vars` warnings) |
| Redundant conditions | V-089, V-061 |
| Unnecessary abstractions | V-070 (unused `ImportanceBadge`/`ImportanceLevel` vocabulary), V-080 (four near-empty route pages), V-060 |
| Circular dependencies | No issue found: report 04 section 8 traced every import edge; all leaves (`supabaseClient`, `mailer`, `themePreferences`, `requestLocks`, `types/*`, `LoadingLogo`) import nothing from `app/` or `components/`. Only a layering oddity (components importing `app/ThemeContext`), tracked in V-087. |
| Naming | V-087, V-069 (DB naming). Components are PascalCase and lib files camelCase: fine. |
| Folder organization | V-087 (`ThemeContext` in `app/`), V-080, V-065 |

### Dependencies

| Brief bullet | Coverage |
|---|---|
| Unused | V-053 (`resend`, `@supabase/auth-helpers-nextjs`, `html2canvas`) |
| Duplicate or overlapping | V-053 (html2canvas vs html-to-image; resend vs nodemailer) |
| Outdated | V-003 (full `npm outdated` list and the security-relevant bumps) |
| Heavy | V-095 (recharts about 364 KB chunk, 7.6 MB installed), V-003; `jspdf` and `html-to-image` are already lazy (no issue) |

### Database

| Brief bullet | Coverage |
|---|---|
| Duplicate tables | No issue found (live schema, DECISIONS.md §2): `public` has exactly two tables, `bookmarks` and `complaints`, and no enums. |
| Overlapping tables | No issue found: the two tables have distinct purposes (DECISIONS.md §2). |
| Unused tables | No unused table. `complaints` is write-only from the app by design: insert-only policy, no code reads it, and the owner reads it in the dashboard (V-069, V-018). |
| Redundant columns | V-069 (`domain`, `category`, `complaints.user_email`, `priority`), V-068, V-100 (`visit_count` is dead), V-101 (`updated_at` is maintained but never read) |
| Naming | V-069 (`description` vs `body`, `media_url` holds a URL) |
| Consolidation candidates | V-069 |
| Unnecessary or duplicate schemas | No issue found in `public` (DECISIONS.md §2). The Supabase-managed schemas (`auth`, `storage`, `extensions`, `net`, `vault`) were not audited. |
| Misplaced objects | `public.notify_vaultix_account_deleted` (the trigger function for `auth.users`) and `public.update_updated_at` live in `public`. That is acceptable: trigger functions cannot be called through PostgREST RPC. The trigger function holds a secret (V-098). Whether `vaultix_account_deleted_email_trigger` exists on `auth.users` is still unknown (see GAP-REVIEW.md). |
| Foreign keys | Live facts: `complaints.user_id → auth.users` with NO ACTION (V-096); `bookmarks.user_id` has no FK (V-097). V-005 and V-020 are revised to match. |
| Missing relationships | V-097 (`bookmarks.user_id` has no FK, is nullable and has no default), V-020 |
| Redundant relationships | No issue found: only one FK exists in `public` (DECISIONS.md §2). |
| Referential integrity | V-096, V-097, V-005, V-020, V-009 (storage objects vs rows; the orphan count SQL is in GAP-REVIEW.md) |
| Unnecessary joins | No issue found: the code uses no joins and no `.rpc(`; every query is single-table (report 03 section 5). |
| Missing, duplicate or unused indexes | V-103 (wanted: `bookmarks (user_id, created_at desc)` and `complaints (user_id)`), V-031, V-042. The existing indexes are still unknown and need `pg_indexes` (see GAP-REVIEW.md). |
| Functions | V-006 (Confirmed: three-part `extensions.net.http_post`), V-098 (secret and old host in the body), V-101 (`update_updated_at` has a mutable `search_path`), V-001. `rls_auto_enable` is Supabase-provided: no issue. |
| Triggers | `update_bookmarks_updated_at` exists (DECISIONS.md §2; V-101). Whether `vaultix_account_deleted_email_trigger` exists on `auth.users` is still unknown (see GAP-REVIEW.md). If it exists, it currently blocks every admin deletion (V-006). |
| Views and materialized views | No issue found: there are none in `public` (DECISIONS.md §2 lists only two tables), and the code references none. |
| Enums | No issue found: none in `public` (DECISIONS.md §2). |
| Sequences | No issue found: both primary keys are `uuid`, and no sequence-backed column is listed. |
| Extensions | `plpgsql`, `pg_net` 0.19.5 (installed in schema `extensions`; its functions live in schema `net`), `pg_stat_statements`, `pgcrypto`, `uuid-ossp`. V-006 covers the wrong call name. `supabase_vault` is not in the list, so confirm it before V-098. `pgcrypto` and `uuid-ossp` may be unused (`gen_random_uuid()` is core); that is harmless. |
| Constraints | V-099 (`created_at` nullable, no `priority` check since `importance_check` was dropped, a `'General'` default, blank titles allowed), V-018 (complaint length and status), V-097 (owner column), V-034, V-068 |
| Policies | `complaints`: one INSERT policy, Confirmed (V-018). `bookmarks` and `storage.objects`: still unknown (V-039, V-036). |

### RLS

`complaints` RLS is now known: enabled, with one INSERT policy `with check (auth.uid() = user_id)`. `bookmarks` and `storage.objects` policies are still unknown. The exact read-only SQL is in `GAP-REVIEW.md`.

| Brief bullet | Coverage |
|---|---|
| User isolation | `complaints`: isolated (no SELECT, UPDATE or DELETE policy, so users cannot read their rows back). `bookmarks`: still unknown; see V-039, V-102 (Realtime), V-097 (owner set by the client), V-036 (flat bucket). |
| Auth requirements | A `complaints` INSERT requires a JWT (`auth.uid()` must equal `user_id`). `bookmarks`: unknown (V-039). |
| Authorization conditions | V-018 (Confirmed: `status` and `user_email` unconstrained), V-039 (silent zero-row updates), V-097 (INSERT `with check` unknown), V-103 (the `(select auth.uid())` form) |
| Correct tables | Both `public` tables are in scope, and the `rls_auto_enable` event trigger enables RLS on any new table. `complaints` RLS enabled: Confirmed. `bookmarks` RLS enabled: unknown. Storage `media`: unknown. |
| Duplicate or conflicting policies | `complaints`: none (one policy). `bookmarks` and `storage.objects`: unknown. |
| Vulnerabilities | V-039, V-102, V-097, V-036, V-018, V-074 |

### Supabase Auth

| Brief bullet | Coverage |
|---|---|
| Auth flow | V-022, V-023, V-024, V-025, V-026, V-027, V-086, V-104 (Site URL and redirect allow-list) |
| Profile management | V-028 (errors ignored), V-052 and V-040 (preferences stored in metadata), V-045 (profile form a11y) |
| Auth-to-profile relationship | No issue found in code: there is no `profiles` table in any query; profile data lives in `auth.users.user_metadata` (`full_name`, `name`, theme, view, sort, `welcome_sent`). No `profiles` table exists (DECISIONS.md §2: only `bookmarks` and `complaints`). User deletion is blocked by V-006 and V-096. |
| Session handling | V-022, V-023, V-024, V-027, V-029, V-089 |
| Metadata usage | V-015 (`welcome_sent` in user-writable `user_metadata`), V-016 (`app_metadata` flag rollback), V-052 (unvalidated preference values), V-004 (`full_name` rendered into email HTML) |
| Duplicate user records | Not checked yet: needs live schema or Auth dashboard. No code path creates users other than Supabase Google OAuth; duplicate identities (email and Google) need a dashboard check (V-058). |

### Performance

| Brief bullet | Coverage |
|---|---|
| Initial load | V-012, V-047, V-095, V-048 |
| Bundle size | V-095, V-053, V-003 |
| Unnecessary JS | V-049, V-050, V-053, V-095 |
| Rendering | V-011, V-041, V-050, V-029 |
| Expensive computations | V-050, V-041, V-071, V-042 |
| DB query performance | V-031, V-042, V-103 (indexes), V-102 (refetches triggered by other users' Realtime events) |
| Network requests | V-012, V-042, V-041 (per-card media, Google favicons), V-088, V-057 (duplicate `getUser`) |
| Images and assets | V-048, V-041, V-012 |
| Lazy loading | V-041, V-050, V-095 |
| Code splitting | V-095, V-050 |
| Caching | V-047 (no static HTML), V-088 (no cache headers), V-012 (`/ex2.mp4` revalidates every visit) |
| Memory | V-081 (AudioContext leak), V-077 (blob URLs) |
| Unnecessary API calls | V-042, V-057, V-029 (repeat `getUser` per theme change), V-031 |

### Security

| Brief bullet | Coverage |
|---|---|
| Env vars | V-067 (unchecked `!`), V-019 (recipient hard-coded). No issue in `.env.example`: it lists all six variables the code reads (report 04 section 9). |
| Service-role exposure | No issue found: `SUPABASE_SERVICE_ROLE_KEY` is read only in three files under `app/api/` (account-status, welcome, delete-account); no client component or `NEXT_PUBLIC_*` references it (reports 01 and 03). Duplicated admin clients: V-021. |
| Public vs private credentials | V-001 (webhook secret in a public repo), V-098 (the same secret in the live function body). The anon key is public by design, and only `NEXT_PUBLIC_*` values reach the client. Gap review: a grep of `.next/static` for `SERVICE_ROLE`, `GMAIL_PASS`, `GMAIL_USER`, `WEBHOOK_SECRET` and `service_role`, plus a grep for the owner's address, found nothing in the client bundle. |
| Authentication and authorization | V-002, V-013, V-022, V-023, V-064, V-039, V-104. Open redirects: no issue found in code. `redirectTo` is built from `window.location.origin`, and every `router.replace` or `location.href` target is a fixed path; the allow-list itself is V-104. `dangerouslySetInnerHTML`: one use, at `app/layout.tsx:28`, a static theme script with no user data: no issue. |
| RLS coverage | V-018 (`complaints`, Confirmed), V-039, V-102, V-097, V-036 (`bookmarks` and Storage still need `pg_policies`) |
| Input validation | V-002, V-004, V-018, V-035, V-037, V-063 |
| Endpoint protection | V-002, V-013, V-063, V-088, V-017 |
| Sensitive data exposure | V-001, V-098, V-019, V-074 (rows printed to the console), V-102 (DELETE ids, and other users' rows over Realtime if RLS is loose), V-036 (public bucket with guessable `slug-xxxx.ext` names), V-024 (tokens in the URL), V-041 (hostnames sent to Google favicons). Server logs: the routes log Supabase error objects, not request bodies; no PII in logs found beyond V-074. |
| Error leakage | V-016 (raw Auth error to the UI). Other routes return generic messages (reports 03). |
| Dependency vulnerabilities | V-003 |

### Testing

There is no test suite (V-059). `package.json` has no `test` or `typecheck` script.

| Can be verified today | Cannot be verified today |
|---|---|
| `npm run lint` (currently exit 1, 111 problems: V-051) | Any behaviour at runtime without the owner starting the dev server |
| `npx tsc --noEmit` (clean) | Auth flows end to end (Google OAuth, deleted-account recovery, PKCE change) |
| `npm run build` (passes; confirms route table and static vs dynamic) | Email sending (real Gmail SMTP, needs the owner) |
| `npm audit --omit=dev` and `npm outdated` | Webhook flow (Supabase cannot call `http://localhost:3000`; needs a public URL) |
| `git grep` evidence for dead code, duplicates, secrets | `bookmarks` RLS, Storage policies, indexes (FKs and the Realtime publication are now known, DECISIONS.md §2) |
| UI flows via the `vaultix-ui-check` agent (Chrome) once the owner starts `npm run dev` | Regressions in logic with no unit tests (V-059): `ixEngine`, media paths, analytics windowing |
| Read-only SQL from `schema-export.sql` run by the owner | Lighthouse and performance traces unless the app is running |

## 5. Proposed fix phases

Each phase is meant to be one or a few reviewed commits on `codebase-cleanup`, one concern per commit. Nothing below has been implemented. After every phase run `npm run lint`, `npx tsc --noEmit`, `npm run build`, and note what was not checked.

| Phase | Goal | V-IDs | Verification approach |
|---|---|---|---|
| 0 | Owner-only urgent actions (no code) | V-001 and V-098 (rotate the webhook secret: the new value goes into Supabase Vault through the dashboard UI and into Vercel, back to back, and never into SQL), V-019 (confirm `vault-ix-ten.vercel.app` is still the owner's alias), V-104 (review the Auth URL configuration), V-058 (run the remaining read-only queries in `GAP-REVIEW.md`; this unlocks phase 8). Approvals for V-003, V-053 and V-002 are already given (D5, D7, D8). | Owner confirms each step. SQL that prints no secret: `select prosrc like '%vault.decrypted_secrets%' from pg_proc where proname='notify_vaultix_account_deleted'`. The old secret gets 401 from `/api/auth/account-deleted`. |
| 1 | Security | V-002, V-004, V-063, V-013, V-015, V-016, V-018, V-035, V-037, V-039, V-064, V-003, V-088, V-024, V-074, V-102 | lint, tsc, build; `curl` against the dev server the owner starts (401 without token, escaped output, validation errors); `npm audit --omit=dev` count drops; ui-check feedback form, account page and sign-in; owner confirms real emails (CLAUDE.md: never send mail unasked). V-024 and V-088 get their own preview-deployment test. |
| 2 | Data-integrity bugs | V-008, V-009, V-005, V-034, V-033, V-031, V-014, V-040 | lint, tsc, build; ui-check create, edit-replace and delete with media; owner runs read-only SQL comparing `bookmarks.media_url` with bucket objects and counts rows after a test-account deletion; failure paths tested with the network offline. |
| 3 | Functional and accessibility bugs | V-007, V-010, V-022, V-023, V-025, V-026, V-028, V-029, V-030, V-032, V-038, V-012, V-072, V-073, V-078, V-079, V-082, V-083, V-084, V-086, V-089, V-091, V-092, V-093, V-043, V-044, V-045, V-046, V-081, V-085 | ui-check per flow at desktop and 390 px in both themes (and both OS themes for V-007); keyboard-only runs for the a11y items; visible changes listed under "Needs owner decision" are approved first. |
| 4 | Dead code and dependency removal | V-060, V-061, V-062, V-049, V-070, V-053 | `git grep` for each name before deleting; lint warning count drops; tsc; build; `npm ls` and `npm audit` after the uninstall; ui-check landing and the PDF export. |
| 5 | Duplication and refactoring | V-021, V-056, V-027, V-057, V-055, V-054, V-011, V-076, V-075, V-080, V-094, V-066, V-087 (non-style parts), V-017 | Behaviour-preserving: lint, tsc, build, and before/after ui-check of every affected flow; owner sends one of each email after V-021. Do V-056 before V-009's final form and V-075 last. |
| 6 | Performance | V-047, V-048, V-041, V-042, V-050, V-095, V-071, V-077, V-090 | Lighthouse and Network panel before and after (landing at 1440 and 390 px, a seeded vault of 100 items); build route table shows `/` and `/auth` static; ui-check theme load for flashes. |
| 7 | Types and lint to zero | V-051, V-052, V-067, V-068 (types part), V-087 (Prettier, style-only commit last) | `npm run lint` exits 0, `tsc --noEmit` clean, build passes. |
| 8 | Database changes (live facts in DECISIONS.md; remaining unknowns in GAP-REVIEW.md) | V-058 (remaining review), V-096, V-097, V-098, V-006, V-020, V-099, V-100, V-101, V-103, V-036, V-039 (policy side), V-018 (constraints and insert trigger), V-017 (if a DB lock), V-031 (index), V-068, V-069, V-065 | Owner runs each migration by hand (the repo never says a migration "ran"); read-only SQL before and after (`pg_policies`, `pg_constraint`, `pg_indexes`, `pg_publication_tables`, `net._http_response`); test with a second user and a throwaway account. |
| 9 | Test harness (optional, needs approval) | V-059 | `npm test` passes; start with pure-function tests (`ixEngine`, media helpers, `escapeHtml`, `isDeletedAccountError`, analytics window). |

Ordering notes (gap review): in phase 8, run the read-only data checks first. Then V-097 and V-096 (FKs with cascade). Then V-098 with V-006 (Vault plus the fixed trigger), together with V-020's storage cleanup. Then V-099 to V-101 and V-103. V-005's route reorder (phase 2) must wait for V-096 and V-097, or use the single-transaction SQL function instead. V-068's type alignment comes after V-097, V-099 and V-100 settle nullability. Earlier notes: V-056 and V-021 are prerequisites for V-009, V-035 and V-004 respectively, so land the shared helper first inside the same phase. V-011 (card hoisting) precedes V-041 and V-076. V-007 (dark variant) should land before any other visual work so both themes are judged against the correct baseline.

## 6. Findings

Ordered by severity (Critical, High, Medium, Low), then by area (security and backend first, then auth, bookmarks, frontend, quality). Size: S under 1 h, M a few hours, L a day or more.

<a id="v-001"></a>
### V-001 | Webhook secret and production URL committed in SQL in a PUBLIC repo
- **Severity:** Critical
- **Category:** security (secrets)
- **Area:** Backend / SQL migration
- **Status:** Confirmed (file is tracked, repo is public). Whether the committed value equals the live Vercel value: Suspected
- **Sections:** Security, Backend, DB-Objects
- **Sources:** API-02, CC-01
- **Size:** S
- **Where:** `supabase/migrations/20260401_send_deleted_account_email.sql:24,27`; `supabase/README.md:7-8`; git history (commit `31ecb86`, v1.3)
- **Problem:** The header secret `x-vaultix-webhook-secret` and the host `https://vault-ix-ten.vercel.app/api/auth/account-deleted` are literals in a tracked migration, and the GitHub repo is public. Anyone holding the secret can `POST /api/auth/account-deleted` with an arbitrary `email` and `fullName` and make the VaultIX Gmail account send a "Your account has been permanently deleted" mail (with attacker HTML, see V-004) to any address. Even if the committed value differs from the live one, a credential-shaped value sits in public git history. `supabase/README.md` tells the owner to "replace the placeholder" but the SQL has none, so the real value will be pasted into a committed file again. The rule `.claude/rules/supabase-data.md` forbids this. (Secret value deliberately not reproduced here.)
- **Root cause:** Secret and URL hard-coded in committed SQL; docs refer to placeholders that do not exist.
- **Fix (proposed):** Rotate `ACCOUNT_DELETE_WEBHOOK_SECRET` (Vercel env and the live Postgres function). Replace both literals in the migration with `<APP_URL>` / `<WEBHOOK_SECRET>` placeholders (or read from `vault.decrypted_secrets`). Fix `supabase/README.md`. A history rewrite is optional once the old value is dead.
- **Risk of fix:** No UI change. Between rotating the Vercel env and re-creating the Postgres function the webhook returns 401, so an admin deletion in that window sends no mail. Do both steps back to back.
- **Verify:** `git grep -n "webhook_secret" -- supabase` shows only placeholders. Owner: `select prosrc from pg_proc where proname='notify_vaultix_account_deleted'` shows the new value; the old value now gets 401 from the route.
- **Decision:** Needs owner approval (secret rotation, edit of a committed migration).
- **Owner action:** Rotate the secret in Vercel and re-create the function in the Supabase SQL editor with the new value; confirm which deployment host is live (see V-019); decide on history rewrite.
- **Revised 25 Nov 2026 (gap review):** The proposed fix and verification contradicted D1 and D2. Re-creating the function "with the new value" puts the rotated secret back into `pg_proc.prosrc` and the SQL editor history, and `select prosrc` to "show the new value" prints the secret. New fix: the migration in the repo carries no literal at all (not even a placeholder to fill in by hand), and the live function reads the secret and the URL from Supabase Vault (V-098). The owner creates the Vault secrets in the dashboard UI, then rotates the Vercel env var back to back. New verification, which never prints the secret: `select prosrc like '%vault.decrypted_secrets%' from pg_proc where proname='notify_vaultix_account_deleted'` returns `true`, and `git grep -n "x-vaultix-webhook-secret" -- supabase` shows only the header name. The live host is now known (vaultix-sk.vercel.app, D2), and the live function still posts to `vault-ix-ten.vercel.app` (V-019).

<a id="v-002"></a>
### V-002 | `/api/send-email` is unauthenticated and injects raw input into an email to the owner
- **Severity:** Critical
- **Category:** security (abuse, injection)
- **Area:** Backend / API
- **Status:** Confirmed
- **Sections:** Security, Backend
- **Sources:** API-01, CC-02
- **Size:** M
- **Where:** `app/api/send-email/route.ts:12-14,17-20,51-58,63,81`; only caller `app/dashboard/account/page.tsx:179`
- **Problem:** The handler reads `{subject, body, userEmail, userName}` from the JSON body with no `Authorization` check, no type or length validation, no rate limit. Values are interpolated unescaped into HTML (including `href="mailto:${userEmail}"`), `replyTo` is attacker-controlled, and the recipient is the owner's personal Gmail hard-coded at line 18. Anyone on the internet can send phishing-styled HTML from the trusted VaultIX Gmail sender to the owner, or loop requests until the shared Gmail quota (about 500/day for consumer Gmail) is exhausted, which also stops the welcome and account-deleted mails (same `GMAIL_USER`).
- **Root cause:** The route was written as a client-side notifier and never authenticated or escaped.
- **Fix (proposed):** Require a Bearer token verified server-side (shared helper, see V-021); take name and email from the verified user, not the body; validate types and lengths; `escapeHtml` every dynamic value; rate-limit per user in a durable store (in-memory is useless on Vercel, see V-017). Better: drop the route and send the owner mail server-side after a server-side complaint insert.
- **Risk of fix:** The account page must send the `Authorization` header or feedback emails stop. The owner mail would carry the verified email, not the editable form value (visible content change, intended). Reply-To behaviour unchanged for honest users.
- **Verify:** lint, `tsc --noEmit`, build. `curl -X POST /api/send-email` without a token returns 401 (owner starts the dev server). ui-check: account page feedback flow still shows "Report submitted" and the mail arrives (owner confirms; real email).
- **Decision:** Behaviour change (auth required, sender data source, optional new recipient env var).
- **Owner action:** Approve the new env var for the recipient (or use `GMAIL_USER`); approve a rate-limit store if one needs a table or package.
- **Revised 25 Nov 2026 (gap review):** D7 settles the recipient: add `FEEDBACK_TO_EMAIL` (placeholder in `.env.example`, real value in Vercel). The only open approval is the rate-limit store. Note also that `req.json()` parses the body whatever the `Content-Type`, so any website can fire this route with a `text/plain` cross-site POST that needs no CORS preflight. Requiring a Bearer token closes that too.

<a id="v-003"></a>
### V-003 | Production dependencies with known vulnerabilities (2 critical)
- **Severity:** High
- **Category:** dependencies, security
- **Area:** Dependencies
- **Status:** Confirmed (`npm audit --omit=dev`: 14 vulnerabilities, 6 moderate, 6 high, 2 critical)
- **Sections:** Dependencies, Security
- **Sources:** CC-03
- **Size:** M
- **Where:** `package.json`, `package-lock.json`
- **Problem:** Critical: `next` 16.1.6 (server-component DoS, middleware/proxy bypass, null-origin CSRF, image-optimizer DoS, cache poisoning; fixed in 16.4.6, non-major) and `jspdf` <=4.2.0 (PDF object injection, HTML injection; fixed in 4.2.1). High: `nodemailer` (SMTP/CRLF injection, allow-list bypass; advisories reach <=9.1.0, only 10.x clears all), `ws`, `nanoid`, `postcss`, `sharp`, `source-map-js` (transitive). Moderate: `dompurify` (via jspdf), `fflate`, `baseline-browser-mapping`, `uuid`, `svix`, `resend` (the last three vanish when `resend` is removed, V-053). `npm outdated`: supabase-js 2.95.3 to 2.119.2, framer-motion 12.34 to 12.43, recharts 3.7 to 3.11, tailwindcss and @tailwindcss/postcss 4.1.18 to 4.3.5, jspdf 4.2.0 to 4.2.1, nodemailer 8.0.1 to 8.0.11, next 16.1.6 to 16.4.6. Majors available (not recommended now): eslint 10, framer-motion 14, nodemailer 10, typescript 7, @types/node 26.
- **Root cause:** Dependencies not updated since the lockfile was created.
- **Fix (proposed):** Bump `next` to 16.4.x and `jspdf` to 4.2.1; remove `resend` (V-053); `npm audit fix` for the transitive ones; decide separately on nodemailer 8.0.11 vs the 10.x major.
- **Risk of fix:** A Next minor bump can change build or runtime behaviour; a jsPDF bump can change the exported PDF; nodemailer 10 is a major (API and SMTP behaviour). No intended UI change.
- **Verify:** `npm audit --omit=dev` count drops; lint, `tsc --noEmit`, build; ui-check the analytics "Generate Report" PDF; owner checks a welcome mail still sends.
- **Decision:** Package changes need owner approval (CLAUDE.md).
- **Owner action:** Approve each package change and the nodemailer decision.
- **Revised 25 Nov 2026 (gap review):** The fix said "remove `resend` (V-053)". D8 keeps `resend` (a later task moves email to it), so its moderate `svix`/`uuid` advisories stay until then. Do not count them as fixed by this cleanup. D5 approves the `next`, `jspdf` and `nodemailer` security upgrades.

<a id="v-004"></a>
### V-004 | User-controlled text interpolated unescaped into four email templates
- **Severity:** High
- **Category:** security (HTML injection)
- **Area:** Backend / email
- **Status:** Confirmed
- **Sections:** Security, Backend
- **Sources:** API-03, CC-32
- **Size:** S
- **Where:** `app/api/send-email/route.ts:51-58`; `app/api/auth/welcome/route.ts:54,82-83`; `lib/accountEmails.ts:46`; `app/api/auth/account-deleted/route.ts:42`
- **Problem:** `Hi ${userName}!`, `Hi ${name},` and the subject use values from request bodies or from `user_metadata.full_name`, which the signed-in user can edit (`account/page.tsx:94`, `auth/page.tsx:136`) with no sanitising. No `escapeHtml` exists in the repo, which violates `.claude/rules/api-routes.md`. Alone the impact is self-injection into the user's own inbox; combined with V-001 or V-002 an attacker controls both recipient and markup from the trusted sender. (CC-32 also noted that the `welcome_sent` flag is user-writable: that half is tracked in V-015.)
- **Root cause:** Template literals with raw interpolation, in three copies of the template (V-021).
- **Fix (proposed):** One `escapeHtml()` applied to every dynamic value in a shared `lib/emailTemplates.ts`; strip CR/LF from subject and header values.
- **Risk of fix:** Names containing `&`, `<`, `>` or quotes now render as literal characters instead of markup. Otherwise the emails are unchanged.
- **Verify:** lint, tsc, build; render each template with a name like `<b>x</b> & "y"` in a scratch script and compare; owner confirms one real mail.
- **Decision:** Low-impact visible change in email text for unusual names.

<a id="v-005"></a>
### V-005 | `delete-account` is not atomic: files and rows are destroyed before the auth delete can fail
- **Severity:** High
- **Category:** data-integrity
- **Area:** Backend / API
- **Status:** Confirmed (ordering); the 1000-row cap value is Suspected
- **Sections:** Backend, DB-Relationships, Security
- **Sources:** API-04, API-12, CC-19
- **Size:** M
- **Where:** `app/api/delete-account/route.ts:42,74-99,91,101,116,131,134,137`
- **Problem:** Order is: remove storage objects (91), delete `complaints` (101), delete `bookmarks` (116), and only then `auth.admin.deleteUser` (131). If the Auth Admin call fails or is rate-limited, the user sees "Auth deletion failed", is still signed in, and every bookmark and media file is already gone; only the metadata flag is rolled back. The initial `bookmarks` SELECT of `media_url` ignores `error` (line 74) and has no pagination, so an error or a vault beyond PostgREST `max-rows` (default 1000) leaves public media objects orphaned after the account is gone. Storage errors are non-fatal (95-97). `user.email!` (42) is undefined for users without an email.
- **Root cause:** Destructive steps ordered data-first, auth-last, no transaction, unchecked results.
- **Fix (proposed):** Let FK `ON DELETE CASCADE` remove rows (needs schema, V-058/V-020), delete the auth user first, then best-effort storage cleanup with paging and logged failures; or do rows plus auth in one Postgres function. Check the SELECT error; guard `user.email`.
- **Risk of fix:** Changes failure behaviour only (nothing is lost on a failed delete). If FKs do not cascade, deleting the auth user first would fail with an FK error, so this depends on the live schema. No UI change.
- **Verify:** lint, tsc, build; SQL check of FKs and `ON DELETE` action; owner runs a deletion on a throwaway account and compares bucket objects and table rows afterwards (`select count(*)` by `user_id`, bucket listing).
- **Decision:** Behaviour and DB change.
- **Owner action:** Provide or approve the FK cascade SQL; test deletion with a throwaway account.
- **Revised 25 Nov 2026 (gap review):** The live schema settles the dependency. `complaints.user_id` is `NO ACTION` (V-096) and `bookmarks.user_id` has no FK (V-097). With today's schema, "delete the auth user first" fails for anyone with feedback and orphans everyone's bookmarks. Order of work: land the V-096 and V-097 migrations first, then reorder this route. An alternative that needs no cascade: one `security definer` SQL function, run with the service role, that deletes complaints, bookmarks and the `auth.users` row in one transaction. Storage cleanup then runs afterwards and is retryable. Also note that the current manual order is the only reason in-app deletion works at all under `NO ACTION`.

<a id="v-006"></a>
### V-006 | Admin-deletion trigger may error and block user deletes (`extensions.net.http_post`, no exception handler)
- **Severity:** High
- **Category:** bug, reliability (SQL)
- **Area:** Database / migration
- **Status:** Confirmed (live body, DECISIONS.md §2; see revision note)
- **Sections:** DB-Objects, Backend
- **Sources:** API-05, API-06
- **Size:** S
- **Where:** `supabase/migrations/20260401_send_deleted_account_email.sql:6,14-42,23,45-49`
- **Problem:** The function calls `perform extensions.net.http_post(...)` while `pg_net` normally exposes `net.http_post`; a three-part name parses as `database.schema.function` and Postgres rejects a database part that is not the current database. There is no `exception when others` block, and the trigger is `after delete ... for each row` on `auth.users`, so any failure in the notification (bad name, missing extension, queue problem) rolls back the same transaction and an email-only concern stops the admin from deleting a user. The call is fire-and-forget and `pg_net` does not retry a 500 from the route.
- **Root cause:** Unverified function name; no failure isolation in the trigger.
- **Fix (proposed):** Call `net.http_post(...)` (after confirming the extension schema) and wrap the `perform` in `begin ... exception when others then raise warning ... end;`. Ship as a new migration, not an edit of history.
- **Risk of fix:** No UI change. Notification failures stop blocking deletes (intended). Must be run by hand by the owner.
- **Verify:** `select prosrc from pg_proc where proname='notify_vaultix_account_deleted'`; delete a throwaway user in the dashboard and read `net._http_response`.
- **Decision:** DB change.
- **Owner action:** Run the verification SQL and the corrected migration in the Supabase SQL editor.
- **Revised 25 Nov 2026 (gap review):** Status changes from Suspected to **Confirmed**. DECISIONS.md §2 shows the live body calls `extensions.net.http_post(...)`. PL/pgSQL accepts it at `create` time and fails only when the line runs ("cross-database references are not implemented"). So every dashboard or Admin-API deletion of a user who has an email and no skip flag errors and is rolled back. Admin deletion has never worked since this trigger was installed, so this path has produced no orphaned data and sent no emails yet (V-020). In-app deletion is unaffected because it sets the skip flag first. Users with feedback are blocked a second time by V-096. Severity stays High (the owner cannot delete users outside the app). Fix update: combine with V-098. The new function reads the URL and secret from Vault (D1, D2), calls `net.http_post`, and wraps the call in `exception when others then raise warning`. The verification must not print `prosrc` (it holds the secret until V-098 lands). Use the boolean checks in V-098.

<a id="v-007"></a>
### V-007 | Tailwind `dark:` utilities follow the OS setting, not the in-app theme
- **Severity:** High
- **Category:** bug (theme)
- **Area:** Frontend / config
- **Status:** Confirmed (code and compiled CSS); visible effect depends on OS setting
- **Sections:** Frontend, Code Quality
- **Sources:** LA-01, CC-04
- **Size:** S
- **Where:** `app/globals.css:1`, `tailwind.config.ts:4`; `dark:` uses in `app/auth/page.tsx` (17), `components/Sidebar.tsx:58,59,83,140,156` (7), `app/dashboard/analytics/page.tsx` (10), `BookmarkCard.tsx`, `BookmarkContainer.tsx` (1 each); 33 distinct classes
- **Problem:** Tailwind 4.1.18 ignores `tailwind.config.ts` unless `@config` loads it, and `globals.css` has no `@custom-variant dark`. Compiled CSS wraps `dark:` utilities in `@media (prefers-color-scheme:dark)`. The app themes through the `.dark` class and CSS variables, so a light-OS user sees a light auth page (`bg-slate-50`) on dark variables, and a dark-OS user who picked light gets dark borders and hovers on light surfaces.
- **Root cause:** v3 to v4 migration left the dark-mode switch unconfigured.
- **Fix (proposed):** Add `@custom-variant dark (&:where(.dark, .dark *));` to `app/globals.css` and delete `tailwind.config.ts`.
- **Risk of fix:** Visible change: it fixes the mismatch, so pages will look different for users whose OS and app themes differ. Own commit, owner review.
- **Verify:** build; compiled CSS no longer wraps `dark:` in `prefers-color-scheme`; ui-check auth, sidebar, analytics in app-dark and app-light under both OS settings at desktop and 390 px.
- **Decision:** Visible UI change.

<a id="v-008"></a>
### V-008 | One shared `mediaFile` state is never reset when the modal closes
- **Severity:** High
- **Category:** bug
- **Area:** Frontend / bookmarks
- **Status:** Confirmed
- **Sections:** Frontend
- **Sources:** DB-01
- **Size:** S
- **Where:** `components/BookmarkContainer.tsx:51,286-301,337,458,492,526,881,920-925`
- **Problem:** Add and edit share one `mediaFile` state, reset only after a successful add (301) or edit (526). The close handler (881) calls `setIsAddOpen(false); setEditingBookmark(null)` only, and the file input is uncontrolled. Open "New Bookmark", pick `big.pdf`, close with X, then add a link-only bookmark: the input looks empty but `big.pdf` is uploaded and the row becomes `Media+URL`. On edit, `isMedia` (458) and the replace branch (492) trigger and delete the bookmark's existing media. A failed edit also keeps the file.
- **Root cause:** State not tied to modal lifetime.
- **Fix (proposed):** One `closeModal()` that resets `mediaFile` (and the input) on open and close, or separate add and edit file state.
- **Risk of fix:** Behaviour only changes in the buggy path. No visible change.
- **Verify:** lint, tsc, build; ui-check: pick a file, close, add link-only, confirm no media; repeat on edit.
- **Decision:** Behaviour change (a stray file is no longer uploaded; bug fix).

<a id="v-009"></a>
### V-009 | Storage and row mutations are not ordered or compensated (edit, delete, failed insert)
- **Severity:** High
- **Category:** data-integrity
- **Area:** Frontend / bookmarks (client-side storage ops)
- **Status:** Confirmed
- **Sections:** Frontend, Backend, Security
- **Sources:** DB-02, DB-03, DB-06, OOS-01, CC-05
- **Size:** M
- **Where:** `components/BookmarkContainer.tsx:343-375` (create), `386-406` (delete; `remove` at 393 not awaited, row delete 397, restore 401), `492-535` (edit; old remove 499, upload 509, update 516)
- **Problem:** Edit removes the old object first, then uploads, then updates the row: if the upload or update fails the old file is gone while the row still points at it (broken thumbnail forever; rollback restores UI only) and a new object may be orphaned. Delete fires `storage.remove` un-awaited before the row delete and never reads its error: if the row delete fails the restored bookmark has a dead `media_url`; if `remove` fails (policy) the file is orphaned while the toast says "Bookmark deleted" (violates the CLAUDE.md rule). Create uploads first, and when the insert fails only the optimistic row is removed, leaving the uploaded file in the bucket forever.
- **Root cause:** Destructive step ordered before steps that can fail; no compensation; results ignored.
- **Fix (proposed):** Edit: upload new, update row, then remove old; on update failure remove the new object. Delete: delete row first, then `await remove` and surface or log errors. Create: on insert failure remove the just-uploaded object. Put these in `lib/mediaStorage.ts` (V-056); ideally move deletion to a server route.
- **Risk of fix:** No intended UI change. Ordering means a failed step can leave an orphan in the bucket instead of a broken row (preferred); storage policy for delete is not visible (V-036).
- **Verify:** lint, tsc, build; ui-check create, edit-replace and delete with media; SQL: bucket objects vs `bookmarks.media_url` orphan comparison (owner, read-only).
- **Decision:** Behaviour change in failure paths (which orphan is preferred) and possible server route.
- **Owner action:** Approval only if a server route is chosen.

<a id="v-010"></a>
### V-010 | Card derives media type from keywords, not from the stored file; link and thumbnail precedence wrong
- **Severity:** High
- **Category:** bug
- **Area:** Frontend / BookmarkCard
- **Status:** Confirmed (code reading, not runtime)
- **Sections:** Frontend
- **Sources:** DB-04, DB-15, DB-17
- **Size:** M
- **Where:** `components/BookmarkCard.tsx:40-70` (`mediaType` at 65-66, `getVideoThumbnail` gate at 40-57), `91-95`, `263`, `313-317`, `346-356`, `371`, `383-387`, `404`
- **Problem:** `mediaType` is decided by `url.endsWith('.pdf') || title.includes('pdf') || cat.includes('pdf') || title.includes('insights') || title.includes('book')` and similar for video; the extension or MIME of the uploaded `media_url` is never inspected. An uploaded `report.pdf` titled "Q3 Report" is `generic`, renders as `<img src=...pdf>`, errors and falls back to a placeholder (the v1.8 thumbnail feature does not work); an image titled "Notebook" is routed as a PDF; each failed `<img>` of a video starts downloading it. With both URL and media attached, the overlay and "View Media" prefer `url` over `media_url`, so the uploaded PDF is never shown. The YouTube/Vimeo thumbnail code is gated on category containing "media" and then `media_url` wins, so it is unreachable for rows created by this app; a plain YouTube link gets only a favicon.
- **Root cause:** Type inferred from free text and category instead of the stored file; `url` preferred over `media_url` in media paths.
- **Fix (proposed):** Derive `mediaType` from the `media_url` extension (or a new `media_type` column, DB change); prefer `media_url` for media viewing and thumbnails, `url` for the link action; drop the category gate for YouTube/Vimeo or delete the branch.
- **Risk of fix:** Visible change: uploaded PDFs/videos get real thumbnails, title-based misclassification disappears, YouTube links may gain thumbnails. A `media_type` column would need a migration.
- **Verify:** lint, tsc, build; ui-check: upload pdf, video, image; YouTube link; URL plus media; all four view types at desktop and 390 px.
- **Decision:** Visible UI change.
- **Owner action:** Only if a `media_type` column is chosen (SQL).

<a id="v-011"></a>
### V-011 | `BookmarkCard` defines components inside its render, remounting iframes and videos on every parent render
- **Severity:** High
- **Category:** performance, bug
- **Area:** Frontend / BookmarkCard
- **Status:** Confirmed (25 lint errors `react-hooks/static-components`)
- **Sections:** Frontend, Performance, Code Quality
- **Sources:** DB-05, CC-06
- **Size:** M
- **Where:** `components/BookmarkCard.tsx:107,124,130,174,187,220,230,258` (definitions), lint hits at 395-649; missing `"use client"` at top
- **Problem:** `PriorityStars`, `CategoryBadge`, `ActionButtons`, `ActionFooter`, `MediaPlaceholder`, `VideoPreview`, `PdfPreview` and `MediaTheatreOverlay` are declared in the render body, so each render creates new component types and React unmounts and remounts their subtrees. `BookmarkCard` is not memoised and `BookmarkContainer` re-renders on every search keystroke, toast and realtime event, so every `PdfPreview` iframe reloads its PDF, every `VideoPreview` reloads, and a playing theatre `<video autoPlay>` restarts when a toast appears. `AnimatePresence` in the overlay never plays exit (component returns `null` first at 259).
- **Root cause:** Nested component definitions.
- **Fix (proposed):** Hoist each to module scope with props (or call as plain render functions), wrap the card in `React.memo` (also needs a stable `onEdit` from the container), add `"use client"`.
- **Risk of fix:** Intended: no visible change except iframes and videos no longer reload and the overlay exit animation starts to play (small visible change). Prop-passing mistakes could break actions.
- **Verify:** `npm run lint` shows 0 `static-components` errors; tsc, build; ui-check card, list, headlines, moodboard; type in search while a PDF card is visible and confirm it does not reload.
- **Decision:** Small visible change (overlay exit animation).

<a id="v-012"></a>
### V-012 | Hero video mounted twice (6.4 MB source) and both copies are unmuted
- **Severity:** High
- **Category:** performance, bug
- **Area:** Frontend / landing
- **Status:** Confirmed (structure); download behaviour and audible echo Suspected
- **Sections:** Frontend, Performance
- **Sources:** LA-02, LA-13, CC-35
- **Size:** M
- **Where:** `app/page.tsx:309-336,405-432` (two `<video autoPlay preload="auto">`), `81-97,104-127` (`handleInteraction`), `public/ex2.mp4` (6,439,748 bytes)
- **Problem:** Desktop and mobile layouts are both rendered and switched by `hidden md:flex` / `md:hidden` only. `display:none` does not stop `preload="auto"` plus `autoplay` from fetching and decoding, so every visitor (including 4G mobile) pays 6.4 MB, possibly two range requests and two decoders; no `poster`, no smaller or WebM variant; the loading overlay (2.5 s fallback) is gated on this video. `handleInteraction` unmutes and plays BOTH elements, so on desktop the hidden mobile track also plays (echo / +6 dB, and routed through a GainNode on touch laptops). `/ex2.mp4` also revalidates on every visit (Vercel default `max-age=0`).
- **Root cause:** Both layouts rendered and switched by CSS only; heavy source file.
- **Fix (proposed):** Render one `<video>` chosen via `matchMedia`; add `poster`; re-encode (target under 1.5 MB, optional mobile `<source media>`, `preload="metadata"` on mobile); unmute only the visible element; add cache headers after renaming with a content hash (V-088).
- **Risk of fix:** Visible change: video quality or length if re-encoded, loader timing, audio behaviour. Needs a new asset from the owner.
- **Verify:** Network panel shows one video request at 1440 px and at 390 px; Lighthouse before/after; ui-check landing hero, unmute once, no echo; lint, tsc, build.
- **Decision:** Visible UI and audio change.
- **Owner action:** Supply or approve the re-encoded video and poster.

<a id="v-013"></a>
### V-013 | `/api/auth/account-status` is a public user-existence oracle spending service-role calls
- **Severity:** Medium
- **Category:** security (enumeration, abuse)
- **Area:** Backend / API and client helper
- **Status:** Confirmed
- **Sections:** Security, Backend, Supabase-Auth
- **Sources:** API-08, CC-28, LA-25
- **Size:** S-M
- **Where:** `app/api/auth/account-status/route.ts:5-6,10-29`; `lib/authSession.ts:131-153`; callers `app/page.tsx:281`, `app/auth/page.tsx:33`
- **Problem:** Unauthenticated `POST {userId}` runs `auth.admin.getUserById` for any string and answers `{exists:boolean}`; no rate limit, no UUID validation. Anyone can burn the shared Auth Admin budget used by the welcome and delete routes and probe UUIDs (low value, UUIDs are random). On the client, `validateStoredReturningUser` fails open on any non-OK or exception with no timeout/`AbortController`, so a hung request leaves the CTA unresponsive.
- **Root cause:** Public endpoint trusting a body-supplied id; no abuse controls.
- **Fix (proposed):** Validate UUID format before the admin call, add a client fetch timeout, rate-limit (durable store) or drop the endpoint in favour of the client `auth.getUser()` result.
- **Risk of fix:** UUID check and timeout are safe. Requiring a token would break the signed-out returning-user flow (no token exists), so that needs design. Rate limiting needs infra.
- **Verify:** lint, tsc, build; ui-check landing CTA for a returning user; curl with a non-UUID returns `exists:false` without an admin call.
- **Decision:** Behaviour change for the returning-user flow if auth or rate limits are added.

<a id="v-014"></a>
### V-014 | `account-status` reports `exists:false` on any Supabase error, clearing a real user's returning flag
- **Severity:** Medium
- **Category:** bug (error handling)
- **Area:** Backend / API
- **Status:** Confirmed
- **Sections:** Backend, Supabase-Auth
- **Sources:** API-09
- **Size:** S
- **Where:** `app/api/auth/account-status/route.ts:21-22,28`; `lib/authSession.ts:145`
- **Problem:** `if (error || !data.user) return {exists:false}` while the outer `catch` returns `{exists:true}`. A transient 5xx or rate limit in `error` is reported as "account deleted", so the client runs `clearReturningUser()` and treats a real user as new (one extra manual sign-in click).
- **Root cause:** Opposite failure directions for two error paths.
- **Fix (proposed):** Return `exists:false` only for a not-found error (404 / `user_not_found`); treat every other error as `exists:true`.
- **Risk of fix:** Behaviour only on error paths: a user whose lookup fails now proceeds to Google sign-in (correct).
- **Verify:** lint, tsc, build; curl with a random UUID returns `false`; simulated service error returns `true`.
- **Decision:** Behaviour change on error paths of the returning-user flow.

<a id="v-015"></a>
### V-015 | Welcome email: dedupe flag lives in user-writable `user_metadata`, mail sent before the flag is set
- **Severity:** Medium
- **Category:** reliability, abuse
- **Area:** Backend / API
- **Status:** Confirmed (cross-instance race Suspected)
- **Sections:** Backend, Supabase-Auth, Security
- **Sources:** API-13
- **Size:** S-M
- **Where:** `app/api/auth/welcome/route.ts:37-44,125-136`; `app/dashboard/account/page.tsx:94`; client guard `app/dashboard/layout.tsx:15,27-36`
- **Problem:** The mail is sent (125) before `welcome_sent` is written (128); a failed update is only logged and the route still returns success, so the client marks the tab "checked" and the next browser session sends another mail until the update succeeds. Two Vercel instances can both pass the check and both send (locks are per instance, V-017). Because `welcome_sent` is in `user_metadata`, a signed-in user can `updateUser({data:{welcome_sent:false}})` and re-trigger mail to their own address, burning Gmail quota. `user_metadata: {...user.user_metadata, welcome_sent:true}` spreads a stale snapshot and may overwrite a concurrent `theme_preference` write if GoTrue replaces instead of merges.
- **Root cause:** Client-writable flag, non-atomic send-then-flag.
- **Fix (proposed):** Store the flag in `app_metadata` (server-only), honour the old `user_metadata.welcome_sent` for existing users, set it before sending with a conditional update (or a DB row with a unique constraint).
- **Risk of fix:** If the old flag is ignored, existing users get a second welcome mail. Sends real email, so testing needs the owner.
- **Verify:** lint, tsc, build; owner signs in with a fresh test user (one mail), then runs `updateUser({data:{welcome_sent:false}})` from the console and confirms no second mail.
- **Decision:** Behaviour change in email dedupe.

<a id="v-016"></a>
### V-016 | `delete-account` rollback leaves the skip flag set; raw Auth error returned to the UI
- **Severity:** Medium
- **Category:** data-integrity, security (error leakage)
- **Area:** Backend / API and account page
- **Status:** Leak Confirmed; rollback behaviour Suspected (GoTrue merge semantics)
- **Sections:** Backend, Security, Supabase-Auth
- **Sources:** API-10, API-11
- **Size:** S
- **Where:** `app/api/delete-account/route.ts:14-22,45,56-64,108,123,134,137,155`; `app/dashboard/account/page.tsx:144-145`
- **Problem:** Rollback calls `updateUserById(userId, {app_metadata: originalAppMetadata})` where the original never contains `skip_account_deleted_email_webhook`; if GoTrue merges top-level keys the flag stays `true` after a failed self-delete, so a later admin deletion silently sends no mail. The outer `catch` (155) does not roll back at all. Separately line 137 returns `Auth deletion failed: ${deleteError.message}`, and the client shows `body.error` in a toast (rule: never return raw Supabase errors).
- **Root cause:** Incomplete rollback; error text passed through.
- **Fix (proposed):** Roll back with `{[FLAG]: null}` in a `finally`-style path; return a fixed message and log the real one.
- **Risk of fix:** The toast text on failure changes to a generic message.
- **Verify:** lint, tsc, build; owner forces a failed deletion on a test account and checks `raw_app_meta_data` with SQL.
- **Decision:** User-visible error text changes.

<a id="v-017"></a>
### V-017 | In-memory request locks give false assurance on Vercel
- **Severity:** Medium
- **Category:** reliability
- **Area:** Backend / server utilities
- **Status:** Confirmed (documented in `.claude/GOTCHAS.md`)
- **Sections:** Backend, Code Quality
- **Sources:** API-14
- **Size:** S-M
- **Where:** `lib/requestLocks.ts:1-23`; used at `welcome/route.ts:42`, `delete-account/route.ts:48`, `account-deleted/route.ts:45` (300 s TTL, released in `finally`, so it adds nothing)
- **Problem:** The lock is a `Map` on `globalThis`; each lambda has its own map and instances recycle, so locks only dedupe same-instance retries. Two near-simultaneous delete requests can both run flag-set and delete steps.
- **Root cause:** Process-local state used as a distributed lock.
- **Fix (proposed):** Make the operations idempotent, or use a DB unique constraint or advisory lock; otherwise label the helper clearly as best-effort.
- **Risk of fix:** A DB-based lock needs a table or function (owner SQL). Idempotency changes no UI.
- **Verify:** lint, tsc, build; concurrent-request test on a preview deployment.
- **Decision:** DB change if a DB lock is chosen.
- **Owner action:** Run the SQL for a lock table if chosen.

<a id="v-018"></a>
### V-018 | Feedback form: no length limit, no in-flight guard, client-controlled email and status
- **Severity:** Medium
- **Category:** security, bug (input validation)
- **Area:** Frontend / account page, DB (complaints)
- **Status:** Confirmed (form); RLS/constraint effect Suspected
- **Sections:** Frontend, Backend, RLS, Security
- **Sources:** API-15
- **Size:** S-M
- **Where:** `app/dashboard/account/page.tsx:161-197,168-174,179-188,357-373`
- **Problem:** Only a `.trim()` emptiness check (162); no `maxLength`; `user_email` comes from the editable input state (170) and `status:"pending"` is set by the client (173); the button has no `disabled` state; `res.ok` of `/api/send-email` is never read; the toast says "Report submitted" regardless. A double click inserts two rows and sends two mails; a user can file under another email or with megabyte bodies; `status` can be forged unless RLS or a column default prevents it.
- **Root cause:** Validation and trust decisions made in the browser.
- **Fix (proposed):** `maxLength`, an `isSubmitting` guard, use the verified `user.email`, check `res.ok`, enforce length and status via DB constraints or a server route.
- **Risk of fix:** Visible: button disabled while submitting, text limits, email field no longer sets the complaint's email. DB constraints need SQL and live schema.
- **Verify:** lint, tsc, build; ui-check account page feedback at 390 px (double click yields one row); SQL: check complaint columns and policies.
- **Decision:** Visible UI and DB change.
- **Owner action:** Run any constraint or policy SQL.
- **Revised 25 Nov 2026 (gap review):** The RLS part is now **Confirmed**. `complaints` has one policy, INSERT `with check (auth.uid() = user_id)`. Nothing constrains `status` or `user_email`, so a user can file a complaint as `status:'resolved'` (hidden from a "pending" triage view) or under any email address (the owner may reply to a stranger). There are no SELECT, UPDATE or DELETE policies, and no code reads `complaints` (grep: the only references are the insert at `account/page.tsx:168` and the service-role delete in `delete-account`), so users cannot read or change rows afterwards. That part is fine. DB-side fix: a `before insert` trigger that sets `status := 'pending'` and `user_email := (select email from auth.users where id = auth.uid())`, or column-level grants (`revoke insert on public.complaints from authenticated; grant insert (user_id, subject, body) on public.complaints to authenticated;`), plus `check (char_length(subject) <= 200 and char_length(body) <= 5000)`. The code should stop sending `status` and `user_email`.

<a id="v-019"></a>
### V-019 | Owner's personal email hard-coded; webhook host in SQL differs from the documented production URL
- **Severity:** Medium
- **Category:** security / consistency (PII, stale URL)
- **Area:** Backend / SQL / docs
- **Status:** Confirmed (hard-coding); stale host Suspected
- **Sections:** Security, Backend, DB-Objects
- **Sources:** API-19
- **Size:** S
- **Where:** `app/api/send-email/route.ts:18`; migration SQL line 24; `README.md:99,104`; `CLAUDE.md` (production URL `https://vaultix-sk.vercel.app`)
- **Problem:** The owner's personal Gmail address sits in a public repo (permanent spam/phishing target). The SQL posts to `vault-ix-ten.vercel.app` while the README and CLAUDE.md say `vaultix-sk.vercel.app`; if `vault-ix-ten` is an older or unowned deployment the webhook secret is sent to it.
- **Root cause:** Hard-coded values, no env var for the recipient.
- **Fix (proposed):** Recipient from an env var (or `GMAIL_USER`); SQL host as a placeholder; confirm the live host and fix whichever doc is wrong.
- **Risk of fix:** None to UI. A new env var needs approval and a Vercel change.
- **Verify:** `git grep` for the address and host; owner reads the live function (`select prosrc ...`).
- **Decision:** New env var needs approval.
- **Owner action:** Confirm the real production host; add the env var in Vercel if approved.
- **Revised 25 Nov 2026 (gap review):** Stale host **Confirmed**. Production is vaultix-sk.vercel.app (D2), and the live function body still posts to `vault-ix-ten.vercel.app` (DECISIONS.md §2). Once V-006 is fixed, the deletion webhook and its secret would go to the old host. Fix update: "SQL host as a placeholder" is not enough for D2. The URL goes into Supabase Vault next to the secret (V-098), so a domain change is a Vault edit with no code or SQL change. The recipient env var is decided by D7 (`FEEDBACK_TO_EMAIL`). Also check that `vault-ix-ten.vercel.app` is still an alias of the owner's own Vercel project. If it was released, the current secret would be sent to whoever now owns that name.

<a id="v-020"></a>
### V-020 | Admin deletion path may leave bookmarks, complaints and media behind while the mail says everything was removed
- **Severity:** Medium
- **Category:** data-integrity
- **Area:** Database / SQL / email copy
- **Status:** Confirmed, latent (live FKs known; see revision note)
- **Sections:** DB-Relationships, DB-Objects, Backend
- **Sources:** API-20
- **Size:** M
- **Where:** `supabase/migrations/20260401_send_deleted_account_email.sql`; `lib/accountEmails.ts:47`
- **Problem:** The admin path only sends mail. The text says "All your bookmarks, files, and personal data have been removed". If `bookmarks.user_id` and `complaints.user_id` have no `ON DELETE CASCADE` (or no FK), an admin deletion either fails with an FK error or leaves rows and public media files. `delete-account` deletes manually, which hints that no cascade exists.
- **Root cause:** Cleanup depends on unknown FK behaviour; nothing in the repo covers storage in this path.
- **Fix (proposed):** Confirm the FKs; add `ON DELETE CASCADE`; add a storage cleanup (trigger on `storage.objects` or a periodic orphan sweep) or reword the email.
- **Risk of fix:** Cascade changes what an admin deletion destroys (intended). DB change by hand.
- **Verify:** SQL: `pg_constraint` for both tables; delete a throwaway user and count remaining rows and bucket objects.
- **Decision:** DB change and email copy.
- **Owner action:** Run the FK query and any migration.
- **Revised 25 Nov 2026 (gap review):** Status changes from Suspected to **Confirmed (latent)**. Live FKs: `bookmarks.user_id` has none (V-097), and `complaints.user_id` is `NO ACTION` (V-096). Today the admin path cannot leave data behind, because it always fails first (V-006 for everyone, V-096 again for users with feedback), so no false email has been sent. Fixing V-006 alone makes this live: users without feedback are deleted, their bookmarks and media stay, and the email says everything was removed. Severity stays Medium. V-006, V-096, V-097 and this entry must ship together, in this order: FKs with cascade, then storage cleanup (`storage.objects` has no link to `bookmarks`, so use a sweep or have the webhook route delete the user's media), then the fixed trigger.

<a id="v-021"></a>
### V-021 | Server-side duplication: three admin clients, three mail transporters, three email shells, two Bearer checks
- **Severity:** Medium
- **Category:** duplication
- **Area:** Backend / server utilities
- **Status:** Confirmed
- **Sections:** Backend, Code Quality
- **Sources:** API-18, CC-10
- **Size:** M
- **Where:** admin client `app/api/auth/account-status/route.ts:4`, `welcome/route.ts:15`, `delete-account/route.ts:8`; transporter `lib/mailer.ts:9` vs `welcome/route.ts:6`, `send-email/route.ts:4`; `from:` string `welcome:52`, `send-email:17`, `accountEmails.ts:79`; email shell `accountEmails.ts:17-71`, `welcome:55-125`, `send-email:21-75`; Bearer check `welcome:23-34`, `delete-account:26-39`; fallback names ("there" vs "Customer"), signature block
- **Problem:** Drift is already visible: accent `#9C27B0` in `send-email:44` vs `#8b5cf6` elsewhere, "there" vs "Customer" fallback names, transporters created at module load in two routes vs lazily in the shared one. The cleanup rule says admin clients belong in one server-only module.
- **Root cause:** Copy-paste growth, no shared server modules.
- **Fix (proposed):** `lib/supabaseAdmin.ts`, `lib/emailTemplates.ts` (shell plus `escapeHtml`, V-004), `getUserFromBearer(req)`, every route using `getMailTransporter()`; no new packages (`server-only` not installed).
- **Risk of fix:** Email output must stay identical; unifying the accent colour or fallback name is a visible change in the feedback and welcome mails.
- **Verify:** lint, tsc, build; owner sends one of each mail and compares to before.
- **Decision:** Accent colour and fallback name unification are visible choices.

<a id="v-022"></a>
### V-022 | Dashboard auth guard is client-only, shows the shell before validation, ignores `SIGNED_OUT`, and awaits Supabase calls inside `onAuthStateChange`
- **Severity:** Medium
- **Category:** security / reliability
- **Area:** Frontend / dashboard layout, session handling
- **Status:** Guard gap Confirmed; deadlock Suspected (documented supabase-js risk, not reproduced)
- **Sections:** Supabase-Auth, Security, Frontend, Backend
- **Sources:** API-21, DB-20
- **Size:** M
- **Where:** `app/dashboard/layout.tsx:122-157,124-153,175-193` (callback `async`, awaits `getUser` at 132, `runWelcome` at 153; only `INITIAL_SESSION` handled at 125); no `middleware.ts`/`proxy.ts` at repo root
- **Problem:** The guard runs after render: `children` mount immediately, so a signed-out visitor sees the dashboard shell and `BookmarkContainer` fires requests until the redirect. `SIGNED_OUT` in another tab or a refresh failure never redirects the open tab. supabase-js documents that awaiting other Supabase calls inside this callback can deadlock the auth client (intermittent hangs on first load, welcome request never sent). Data safety rests entirely on RLS (V-039).
- **Root cause:** Client-side guard with narrow event handling and async work inside the auth callback.
- **Fix (proposed):** Gate rendering of `children` on a verified session, handle `SIGNED_OUT`, defer `getUser`/welcome work out of the callback (`setTimeout` or an effect). A server-side guard would need cookie sessions (`@supabase/ssr`, a new package) because the session lives in `localStorage`.
- **Risk of fix:** Visible: signed-out visitors see a loader instead of the shell; first-load timing and welcome-mail timing change.
- **Verify:** lint, tsc, build; ui-check: sign in, sign out in a second tab (first tab redirects), signed-out visit to `/dashboard`, first load repeated several times.
- **Decision:** Behaviour change (guard and load sequence).

<a id="v-023"></a>
### V-023 | Sign-out revokes ALL sessions (global scope) and keeps returning-user flags
- **Severity:** Medium
- **Category:** security / UX
- **Area:** Frontend / auth helper
- **Status:** Confirmed (default scope verified in `GoTrueClient.js:1575`)
- **Sections:** Supabase-Auth, Security
- **Sources:** LA-05
- **Size:** S
- **Where:** `lib/authSession.ts:75-76` (`supabase.auth.signOut()`; line 52 already uses `{scope:"local"}`); `components/Sidebar.tsx:41-47`, `MobileSidebar.tsx:43`
- **Problem:** Sign out on the laptop logs the phone out too. `signOutGracefully` does not call `clearReturningUser()`, so on a shared machine the next visitor clicking "Open Your Vault" is sent to Google OAuth with the previous Google session and no account chooser.
- **Root cause:** Default scope plus flags kept after an explicit sign-out.
- **Fix (proposed):** `signOut({scope:"local"})` unless global is intended (document it); clear returning-user flags on explicit sign-out; optionally `prompt: "select_account"`.
- **Risk of fix:** Visible behaviour: other devices stay signed in; after sign-out "Open Your Vault" goes to `/auth` instead of auto-starting Google; account chooser may appear.
- **Verify:** lint, tsc, build; ui-check sign-out then CTA; two browsers signed in, sign out in one.
- **Decision:** Sign-in behaviour change.

<a id="v-024"></a>
### V-024 | Supabase client uses the implicit OAuth flow (tokens in the URL fragment)
- **Severity:** Medium
- **Category:** security
- **Area:** Frontend / auth config
- **Status:** Confirmed
- **Sections:** Supabase-Auth, Security
- **Sources:** LA-06
- **Size:** S (high test cost)
- **Where:** `lib/supabaseClient.ts:5` (`createClient(url, key)` with no `auth` options; default `flowType:'implicit'`)
- **Problem:** Google OAuth returns `access_token` and `refresh_token` in the URL fragment of `/`, `/auth`, `/dashboard`, so they land in browser history and are readable by any script on the page. PKCE is the recommended flow for new apps.
- **Root cause:** Client created with defaults.
- **Fix (proposed):** `createClient(url, key, {auth:{flowType:"pkce"}})` after checking the Supabase redirect allowlist.
- **Risk of fix:** High: a wrong redirect configuration breaks sign-in for everyone; the `/auth` and `/` code paths that read the session after redirect must be re-tested.
- **Verify:** Test sign-in end to end on a Vercel preview with the owner; lint, tsc, build.
- **Decision:** Sign-in flow change.
- **Owner action:** Confirm Supabase Auth redirect URLs allow the code exchange; approve release timing.

<a id="v-025"></a>
### V-025 | `/auth` auto-starts Google OAuth on every visit for returning users (possible redirect loop, no account chooser)
- **Severity:** Medium
- **Category:** bug
- **Area:** Frontend / auth page
- **Status:** Suspected (needs OAuth runtime)
- **Sections:** Supabase-Auth, Frontend
- **Sources:** LA-04
- **Size:** S
- **Where:** `app/auth/page.tsx:32-41,92-94`
- **Problem:** With no session and `isReturningUser()` the effect calls `beginReturningUserLogin` unconditionally. Nothing reads the OAuth error return (`error_description` in query or hash). A user who cancels at Google, or an error redirect to `/auth`, re-runs the effect and immediately restarts OAuth, with no error UI. After sign-out (flags kept, V-023) merely visiting `/auth` re-signs the user in.
- **Root cause:** Auto-login has no loop guard or error awareness.
- **Fix (proposed):** Skip auto-login when the URL carries `error`/`error_description` or after one attempt (sessionStorage flag); show the error.
- **Risk of fix:** Visible: an error message appears and the auto redirect stops after a failure.
- **Verify:** lint, tsc, build; ui-check cancel at Google; returning-user visit to `/auth`.
- **Decision:** Sign-in behaviour change.

<a id="v-026"></a>
### V-026 | OAuth start failure leaves the full-screen loader up forever
- **Severity:** Medium
- **Category:** bug (error handling)
- **Area:** Frontend / landing and auth pages
- **Status:** Confirmed; bfcache variant Suspected
- **Sections:** Frontend, Supabase-Auth
- **Sources:** LA-03
- **Size:** S
- **Where:** `app/page.tsx:287-289`; `app/auth/page.tsx:38-40,116-119`; `lib/authSession.ts:156-161`
- **Problem:** `startGoogleSignIn` returns the raw `signInWithOAuth` promise, which resolves `{error}` instead of throwing; callers never read it and never reset `isAuthStarting` / `isAuthTransitioning`. Provider disabled or offline leaves the fixed `z-[9999]` `LoadingLogo` overlay forever. Browser Back from Google can restore `true` from bfcache (no `pageshow` handler).
- **Root cause:** Error result ignored; no reset path.
- **Fix (proposed):** Return or throw the error, reset the flag and show a message; reset on `pageshow` when `persisted`.
- **Risk of fix:** Visible: an error message replaces the stuck loader.
- **Verify:** lint, tsc, build; ui-check with the network blocked; Back from the Google page.
- **Decision:** Visible error state.

<a id="v-027"></a>
### V-027 | Session validation logic copy-pasted into three places and landing redirects before validation
- **Severity:** Medium
- **Category:** duplication, bug
- **Area:** Frontend / auth flow
- **Status:** Confirmed
- **Sections:** Supabase-Auth, Code Quality, Frontend
- **Sources:** LA-16, CC-15
- **Size:** M
- **Where:** `app/page.tsx:151-200,185-193`; `app/auth/page.tsx:53-110`; `app/dashboard/layout.tsx:122-157`; shorter variants `BookmarkContainer.tsx:106-136`, `analytics/page.tsx:72`
- **Problem:** The `getSession -> getUser -> recoverFromAuthError -> clearLocalAuthSession -> clearReturningUser` ladder exists in three files and already diverges (toast vs redirect). On landing, the `onAuthStateChange` handler redirects to `/dashboard` and calls `markReturningUser` for ANY session before `getUser()` validates it, so a user with a stale JWT of a deleted account bounces `/` to `/dashboard` to `/` and is briefly flagged returning.
- **Root cause:** No shared "resolve validated session" helper.
- **Fix (proposed):** One `resolveValidatedSession()` in `lib/authSession.ts` returning `{user}` or `{recovered, deleted}`; callers keep their own side effects; the landing listener reacts only to SIGNED_IN/SIGNED_OUT.
- **Risk of fix:** Auth-critical: subtle sequencing changes can break sign-in or deleted-account recovery. No intended UI change; the stale-JWT bounce disappears.
- **Verify:** lint, tsc, build; ui-check: fresh sign-in, returning-user auto sign-in, deleted-account recovery (toast on landing, redirect on `/auth`).
- **Decision:** Auth-flow refactor, owner review.

<a id="v-028"></a>
### V-028 | Profile and email update errors ignored: UI says success when the update failed
- **Severity:** Medium
- **Category:** bug (error handling)
- **Area:** Frontend / account page
- **Status:** Confirmed
- **Sections:** Frontend, Supabase-Auth
- **Sources:** API-16
- **Size:** S
- **Where:** `app/dashboard/account/page.tsx:93-102`
- **Problem:** `await supabase.auth.updateUser({data})` and `updateUser({email})` return `{error}` instead of throwing, and the code only has `try/catch`. A failed update still shows "Profile updated successfully" / "Confirmation email sent". The local `email` state keeps the unconfirmed value and is later used as `user_email` in complaints (V-018).
- **Root cause:** supabase-js error result not inspected.
- **Fix (proposed):** Destructure `{error}` from each call, toast the error, revert local state.
- **Risk of fix:** Visible: error toasts appear where success was wrongly shown.
- **Verify:** lint, tsc, build; ui-check account page, offline save and a duplicate-email change.
- **Decision:** Visible error toast.

<a id="v-029"></a>
### V-029 | Unstable ThemeContext functions re-subscribe the dashboard auth listener and can revert a just-chosen default theme
- **Severity:** Medium
- **Category:** bug (re-render, race)
- **Area:** Frontend / theme
- **Status:** Re-subscription Confirmed; theme revert Suspected
- **Sections:** Frontend, Supabase-Auth, Performance
- **Sources:** LA-07
- **Size:** S-M
- **Where:** `app/ThemeContext.tsx:27-79` (value object at 79; the report cited lines 413-446, which do not exist, the file is 90 lines); `app/dashboard/layout.tsx` effect deps `[isHydrated, router, syncThemeFromAccount]` (~140-170); `app/dashboard/account/page.tsx:108-118`
- **Problem:** `setTheme`, `toggleTheme`, `setDefaultTheme`, `syncThemeFromAccount`, `resetThemeToDefault` are recreated each render and the `value` object is new each render. Every theme change re-renders the provider, gives `syncThemeFromAccount` a new identity, tears down and re-subscribes `onAuthStateChange`, which re-emits `INITIAL_SESSION`: another `getUser()` call and `syncThemeFromAccount(old theme_preference)`. In `account/page.tsx` `applyDefaultTheme(t)` runs before `updateUser` completes, so the re-emitted session may still carry the old value and revert the choice locally while the server holds the new one.
- **Root cause:** Unmemoised context API plus an effect keyed on it plus side effects in the `INITIAL_SESSION` handler.
- **Fix (proposed):** `useCallback` the functions and `useMemo` the value; make `SessionBootstrap` depend on a stable ref.
- **Risk of fix:** Low; fixes an intermittent revert. Theme is behaviour-sensitive, so check both themes.
- **Verify:** lint, tsc, build; ui-check: toggle theme repeatedly, change the account default theme, reload (network log shows no repeat `getUser` per toggle).

<a id="v-030"></a>
### V-030 | Bookmarks page can stay on the loading logo forever after a transient `getUser` failure
- **Severity:** Medium
- **Category:** bug (error handling)
- **Area:** Frontend / BookmarkContainer
- **Status:** Confirmed
- **Sections:** Frontend
- **Sources:** DB-07
- **Size:** S
- **Where:** `components/BookmarkContainer.tsx:46,103-141,113,136-138,146-149`
- **Problem:** `isLoading` starts `true` and is cleared only inside `fetchBookmarks`, which runs only when `user` is set. A `getUser` error without recovery, a null user, or the swallowed `catch (err) { // Ignore }` leaves `user` null, so a network blip means a permanent loader with no error and no retry.
- **Root cause:** Loading state coupled to a successful auth call; errors swallowed.
- **Fix (proposed):** Add an error state with a retry button; set `isLoading` false on every exit path; log the swallowed error.
- **Risk of fix:** Visible: a new error state with a retry button.
- **Verify:** lint, tsc, build; ui-check with the network offline on load.
- **Decision:** New visible error UI.

<a id="v-031"></a>
### V-031 | Bookmarks are loaded with `select("*")`, no pagination, on every route change; rows beyond the API cap vanish silently
- **Severity:** Medium
- **Category:** performance, data-integrity
- **Area:** Frontend / data fetching
- **Status:** Confirmed (code); cap value Suspected (PostgREST `max-rows`, default 1000)
- **Sections:** Frontend, Performance, DB-Indexes, Backend
- **Sources:** DB-08
- **Size:** M
- **Where:** `components/BookmarkContainer.tsx:229-232,541-568`; `app/dashboard/analytics/page.tsx:88-91`
- **Problem:** `.select("*").order("created_at", {ascending:false})` with no `.range()`/`.limit()` or column list. Each of the four dashboard routes mounts a new container and downloads the whole vault with `description`, `tags`, `media_url` even for the headline view. Beyond the project's `max-rows` older bookmarks silently disappear from the UI and from search with no error. Archived, priority, category and search are all client-side filters over that list.
- **Root cause:** No pagination, over-fetch, filtering done client-side.
- **Fix (proposed):** Select needed columns, paginate with `.range` or infinite scroll, push archived, priority, category and search filters into the query; add an index such as `(user_id, created_at)` (V-058).
- **Risk of fix:** Visible: loading pattern (infinite scroll or page controls); server-side search changes matching semantics.
- **Verify:** lint, tsc, build; ui-check with a seeded vault above 1000 rows; network panel payload size; SQL: `explain` on the query.
- **Decision:** Visible UI and data-loading change.
- **Owner action:** Index SQL if approved; confirm PostgREST `max-rows` setting.

<a id="v-032"></a>
### V-032 | Categories page: the filter cannot be cleared and `Media+URL` bookmarks can never be selected
- **Severity:** Medium
- **Category:** bug
- **Area:** Frontend / BookmarkContainer
- **Status:** Confirmed
- **Sections:** Frontend
- **Sources:** DB-09
- **Size:** S
- **Where:** `components/BookmarkContainer.tsx:565,757-768`
- **Problem:** `["URL","Media"].map(...)` renders only two buttons; the label expression can never print "All"; `categoryFilter` starts `"All"` and has no way back; filtering is exact equality. Once a user clicks URL or Media they cannot return to all, and `Media+URL` rows match neither button.
- **Root cause:** Incomplete filter UI.
- **Fix (proposed):** Add "All" and "Media+URL" options (or treat `Media+URL` as matching both).
- **Risk of fix:** Visible: new filter buttons.
- **Verify:** ui-check the Categories page: click URL, Media, back to All, with a Media+URL bookmark.
- **Decision:** Visible UI change (which options to show).

<a id="v-033"></a>
### V-033 | Optimistic (`opt-...`) bookmarks accept edit, archive and delete while the insert is still running
- **Severity:** Medium
- **Category:** race-condition
- **Area:** Frontend / BookmarkContainer
- **Status:** Suspected (depends on `id` column type)
- **Sections:** Frontend, DB-Tables
- **Sources:** DB-10
- **Size:** S
- **Where:** `components/BookmarkContainer.tsx:305,397,420-450,452-536`
- **Problem:** Edit, archive and delete send `.eq("id","opt-1732...")`. If `id` is a uuid, Postgres rejects the cast and the toast says "Archive failed" while `fetchBookmarks()` (430) replaces the list; a delete on an `opt-` row is removed locally, errors remotely, is re-added (401), and the insert then completes so the "deleted" item reappears.
- **Root cause:** Pending items are interactive.
- **Fix (proposed):** Disable actions on ids starting with `opt-` or queue them behind the insert.
- **Risk of fix:** Visible: card actions disabled briefly after create.
- **Verify:** ui-check: create a media bookmark and click archive immediately; confirm disabled or queued.
- **Decision:** Small visible change.

<a id="v-034"></a>
### V-034 | Edit has no validation and writes `url: ""` where create writes `null`
- **Severity:** Medium
- **Category:** bug, data-integrity
- **Area:** Frontend / BookmarkContainer
- **Status:** Confirmed
- **Sections:** Frontend, DB-Tables
- **Sources:** DB-11
- **Size:** S
- **Where:** `components/BookmarkContainer.tsx:286,452-477`
- **Problem:** `addBookmark` requires `title && (url || mediaFile)`; `updateBookmark` validates nothing, so a user can save an empty title with no URL or media, and editing a media-only bookmark writes `url: ""`, diverging from `url IS NULL` rows created by add.
- **Root cause:** Validation only on create; inconsistent null handling.
- **Fix (proposed):** One shared `validateAndNormalise()` for add and edit (trim, require title, `|| null`).
- **Risk of fix:** Visible: edit save is refused for an empty title. Existing `""` rows stay unless backfilled.
- **Verify:** lint, tsc, build; ui-check edit with empty title; SQL: `select count(*) from bookmarks where url = ''`.
- **Decision:** Visible validation behaviour.

<a id="v-035"></a>
### V-035 | Upload filename, type and size are not validated
- **Severity:** Medium
- **Category:** security, error-handling
- **Area:** Frontend / BookmarkContainer (Storage)
- **Status:** Confirmed
- **Sections:** Security, Frontend
- **Sources:** DB-12, OOS-02
- **Size:** S-M
- **Where:** `components/BookmarkContainer.tsx:338-343,504-509,922` (`accept="image/*,video/*,.pdf"` only)
- **Problem:** `ext = mediaFile.name.split(".").pop() || "bin"`; a file named `README` gets extension `README`; spaces, `?`, `#` or unicode in the extension break the public URL; any type or size can be uploaded (`accept` is advisory); no `contentType` or `upsert` options; the 4-char base36 suffix collides about 1 in 1.7M per slug and fails with a generic toast; large videos have no size cap or progress. `.claude/rules/supabase-data.md` requires validation.
- **Root cause:** Filename derived from user input, no checks.
- **Fix (proposed):** Allow-list extensions and MIME types, enforce a max size, name with `crypto.randomUUID()` plus a sanitised extension, set `contentType`.
- **Risk of fix:** Visible: oversized or unsupported files are refused with a message; file names in the bucket change format (the delete path parser must still work, V-056).
- **Verify:** lint, tsc, build; ui-check with a 200 MB file, a `.exe`, a file with no extension.
- **Decision:** Visible limits (which types, what max size).

<a id="v-036"></a>
### V-036 | Flat, public `media` bucket without per-user paths; Storage policies unknown
- **Severity:** Medium
- **Category:** security
- **Area:** Storage / RLS
- **Status:** Suspected (needs Storage policies)
- **Sections:** Security, RLS, Backend
- **Sources:** DB-13, CC-08
- **Size:** M
- **Where:** `components/BookmarkContainer.tsx:335-347,503-512`; public URL prefix `/storage/v1/object/public/media/`
- **Problem:** Objects go to the bucket root with no `user_id/` prefix and are read through `getPublicUrl`, so anyone with a URL can read private PDFs and images; URLs are `slug-of-title-xxxx.ext`, partly guessable from a known title. Without a per-user folder, Storage RLS cannot scope update and delete by path, so unless a policy checks `owner`, one signed-in user could delete another's object by name.
- **Root cause:** Flat namespace plus a public bucket.
- **Fix (proposed):** Path `${user.id}/${crypto.randomUUID()}.${ext}`, owner-scoped Storage policies, signed URLs (changes the stored `media_url` format and every consumer).
- **Risk of fix:** High: stored `media_url` values and thumbnails change; existing objects need migration; policies need SQL.
- **Verify:** SQL: `select * from pg_policies where schemaname='storage'`; try deleting another user's object with a second account (owner).
- **Decision:** Storage and DB change; visible effect on link sharing.
- **Owner action:** Provide the Storage policy export; run migrations.

<a id="v-037"></a>
### V-037 | Bookmark URLs are not validated; the media overlay iframes the raw value (`javascript:` self-XSS)
- **Severity:** Medium
- **Category:** security (self-XSS class)
- **Area:** Frontend / BookmarkCard
- **Status:** Confirmed
- **Sections:** Security, Frontend
- **Sources:** DB-14
- **Size:** S
- **Where:** `components/BookmarkCard.tsx:91-95,263,313-317,329`; `BookmarkContainer.tsx:286-361`
- **Problem:** URLs are saved unvalidated; the theatre overlay uses `finalMediaUrl` straight from `bookmark.url || bookmark.media_url` in an unsandboxed `<iframe src>`, unprefixed. A bookmark with "media" in its category, "pdf" in its title and url `javascript:...` renders an iframe that executes in the app origin. Self-XSS today (only the owner's data), stored XSS once any import or share path exists. `startsWith("http")` accepts `httpfoo` and mishandles `HTTP://`; `cardLink` is neutralised for `javascript:` only by accident.
- **Root cause:** No URL allow-list; two inconsistent normalisation paths.
- **Fix (proposed):** Validate with `new URL()`, allow only `http(s)`, normalise once in a helper, add `sandbox` to the iframe.
- **Risk of fix:** Visible: invalid URLs are refused at save; sandboxing may change some PDF embeds.
- **Verify:** lint, tsc, build; ui-check saving `javascript:alert(1)` and `HTTP://Example.com`; PDF overlay still renders.
- **Decision:** Visible validation.

<a id="v-038"></a>
### V-038 | `ixEngine` and the card mis-parse hostnames and match domains by substring
- **Severity:** Medium
- **Category:** bug
- **Area:** Frontend / lib
- **Status:** Confirmed
- **Sections:** Frontend, Code Quality
- **Sources:** DB-16
- **Size:** S
- **Where:** `lib/ixEngine.ts:8-12,15-37`; `components/BookmarkCard.tsx:77,101`
- **Problem:** `new URL(url)` throws for scheme-less input (`github.com/foo`), so `domain` is `""` and no tags or priority are derived while the card handles such URLs; `hostname.replace("www.","")` removes the first match anywhere (`awww.example.com` becomes `aexample.com`); `domain.includes("github")` matches `notgithub.io` and `github-phish.com`. The same `replace` bug is in the card.
- **Root cause:** Naive string handling, duplicated.
- **Fix (proposed):** One shared helper that prepends a scheme, uses `/^www\./`, and matches exact host or `endsWith("."+host)`.
- **Risk of fix:** Visible: priority and tags differ for scheme-less and look-alike domains; stored `domain` values for new rows change.
- **Verify:** lint, tsc, build; scratch checks with the example inputs; ui-check add `github.com/foo`.
- **Decision:** Behaviour change in derived priority and tags.

<a id="v-039"></a>
### V-039 | Bookmark access relies only on RLS: no `user_id` filter and no affected-rows check
- **Severity:** Medium
- **Category:** security
- **Area:** Frontend data access / RLS
- **Status:** Suspected (needs RLS policies)
- **Sections:** RLS, Security, Frontend
- **Sources:** DB-18
- **Size:** S
- **Where:** `components/BookmarkContainer.tsx:229-232,397,426,442,516-522`; contrast `analytics/page.tsx:90` (`.eq("user_id")`)
- **Problem:** The container fetch has no `.eq("user_id", user.id)` and update/delete have no `.select()` or count check. If RLS on `bookmarks` is missing or loosened, every user's rows load and are editable (`.eq("id")` is not a boundary, per CLAUDE.md). If RLS filters an update or delete to zero rows, PostgREST returns no error, so the UI shows "archived/deleted" while nothing changed until a refetch or Realtime event reverts it.
- **Root cause:** Reliance on RLS with no verification; inconsistent scoping between callers.
- **Fix (proposed):** Add `.eq("user_id", user.id)` as defence in depth and `.select("id")` to confirm rows changed; verify the policies from the schema export.
- **Risk of fix:** Visible only where RLS blocks silently (now an error toast).
- **Verify:** SQL: `select * from pg_policies where tablename='bookmarks'`; with a second user, try to read, update, delete the first user's row by id.
- **Owner action:** Run the schema export and share it (V-058).
- **Revised 25 Nov 2026 (gap review):** This is still Suspected: `bookmarks` RLS is the one fact DECISIONS.md does not have. The severity is now explicitly conditional. If the read-only check (`select policyname, cmd, roles, qual, with_check from pg_policies where schemaname='public' and tablename='bookmarks';` plus `select relrowsecurity from pg_class where oid='public.bookmarks'::regclass;`) shows RLS off, or any of SELECT, INSERT, UPDATE or DELETE without an `auth.uid() = user_id` condition, this becomes **Critical**. The same hole then also feeds Realtime (V-102), and lets one user plant rows in another's vault (V-097, which makes V-037 cross-user XSS). Keep Medium until the policies are seen.

<a id="v-040"></a>
### V-040 | BookmarkContainer error handling and rollback are inconsistent; failed archive or delete triggers a full-screen refetch
- **Severity:** Medium
- **Category:** error-handling
- **Area:** Frontend / BookmarkContainer
- **Status:** Confirmed
- **Sections:** Frontend, Supabase-Auth
- **Sources:** DB-19, DB-32
- **Size:** S-M
- **Where:** `components/BookmarkContainer.tsx:216-223,226-243,236-239,268-279,402,420-450,430,446`
- **Problem:** `fetchBookmarks` errors only reach `console.error`. `auth.updateUser` for view and sort preference returns `{error}` that is ignored (217, 273). `archiveBookmark` and `unarchiveBookmark` have no `try/catch`, so a thrown network error is an unhandled rejection with no rollback (offline archive shows archived, diverges until reload). `catch (err: any)` then `err.name` fails for non-objects. After a failed delete, archive or unarchive, `fetchBookmarks()` toggles `isLoading` and replaces the whole list with the loading logo although a local revert would do.
- **Root cause:** Inconsistent error handling; refetch used as rollback.
- **Fix (proposed):** `try/catch`, check `{error}`, toast, roll back from a saved copy; refetch without toggling `isLoading`.
- **Risk of fix:** Visible: error toasts on offline failures; no more loader flash.
- **Verify:** lint, tsc, build; ui-check archive and delete with the network offline.
- **Decision:** Visible error toasts.

<a id="v-041"></a>
### V-041 | Bookmark list is expensive per card: full-size images, per-card resize listeners, per-card `whileInView`, no lazy loading
- **Severity:** Medium
- **Category:** performance
- **Area:** Frontend / BookmarkCard and container
- **Status:** Confirmed
- **Sections:** Performance, Frontend
- **Sources:** DB-23, CC-22
- **Size:** M
- **Where:** `components/BookmarkCard.tsx:25-34,29-34,82,107-137,222,232-237,365-382,371,476`; `components/BookmarkContainer.tsx:815-831` (inline `onEdit` at 823-829); `app/page.tsx:255`
- **Problem:** Each card adds its own `resize` listener (100 bookmarks means 100 listeners; rules prefer `matchMedia`); on mobile each card runs 3 `whileInView` observers; `<img src={media_url}>` loads the full-size upload as a thumbnail with no `loading="lazy"` in cards and list; `PdfPreview` loads a whole PDF in an iframe per card and a `<video>` per card; the list is unvirtualised and unmemoised and the inline `onEdit` lambda defeats memoisation. Favicons come from `www.google.com/s2/favicons`, sending every saved hostname to Google. A vault of 100+ items loads dozens of multi-MB assets at once.
- **Root cause:** No thumbnails, no lazy loading, per-card listeners.
- **Fix (proposed):** Thumbnails or Storage image transforms, `loading="lazy"`, one shared `useIsMobile` (`matchMedia`) in `lib/`, memoise cards, self-host or proxy favicons.
- **Risk of fix:** Visible: thumbnails load progressively; favicon source change may alter icons; image transforms need Supabase plan support.
- **Verify:** lint, tsc, build; Lighthouse and Network panel on a seeded vault of 100 items at 390 px; ui-check all view types.
- **Decision:** Visible loading behaviour; possible Supabase feature or plan.

<a id="v-042"></a>
### V-042 | Analytics fetches all rows twice on mount and refetches everything on every realtime event
- **Severity:** Medium
- **Category:** performance
- **Area:** Frontend / analytics page
- **Status:** Confirmed
- **Sections:** Performance, Frontend, DB-Indexes
- **Sources:** API-17
- **Size:** S
- **Where:** `app/dashboard/analytics/page.tsx:39-41,87-90,179-197` (lint `exhaustive-deps` at 41 and 197; also related to CC-34, tracked in V-050)
- **Problem:** Two effects each call `fetchAnalyticsData()` on mount; each runs `select("*")` of all rows; the Realtime handler (`analytics-sync`, no `user_id` filter) re-runs the whole fetch on every INSERT/UPDATE/DELETE with no debounce, so importing N bookmarks triggers N further full reads. Only `created_at`, `priority`, `category`, `is_archived` are used.
- **Root cause:** Duplicate effects, over-fetch, no debounce.
- **Fix (proposed):** One effect, select only needed columns, debounce the callback, filter the channel by `user_id`, or aggregate in SQL (RPC/view).
- **Risk of fix:** No visible change. An RPC or view would be a DB change.
- **Verify:** lint (the two `exhaustive-deps` warnings go), tsc, build; Network panel shows one request per page open.

<a id="v-043"></a>
### V-043 | Add/edit and delete modals and the toolbar lack dialog semantics, labels and keyboard support
- **Severity:** Medium
- **Category:** a11y
- **Area:** Frontend / BookmarkContainer
- **Status:** Confirmed
- **Sections:** Frontend
- **Sources:** DB-21
- **Size:** M
- **Where:** `components/BookmarkContainer.tsx:635-640,646-681,706-712,741,837-971,880-885,891-957,974-1014`
- **Problem:** Modals have no `role="dialog"`/`aria-modal`, no Escape handler, no focus trap or initial focus; `<label>`s have no `htmlFor` and inputs no `id`; the close button is a bare `✕`; the search input has no label; Sort/View lack `aria-expanded`/`aria-haspopup`; the theme toggle and star buttons rely on `title`; no `<form>`, so Enter does not submit.
- **Root cause:** Hand-rolled modal markup.
- **Fix (proposed):** One shared accessible `Modal` (dialog role, focus trap, Esc) and a `<form onSubmit>` with associated labels.
- **Risk of fix:** Enter now submits and Esc closes (behaviour); visual layout should not change.
- **Verify:** lint, tsc, build; keyboard-only run through add, edit, delete; ui-check at 390 px in both themes.
- **Decision:** Keyboard behaviour change (Enter, Esc).

<a id="v-044"></a>
### V-044 | Bookmark card actions are invisible to keyboard and touch tablets; clickable divs and unlabeled controls
- **Severity:** Medium
- **Category:** a11y
- **Area:** Frontend / BookmarkCard
- **Status:** Confirmed
- **Sections:** Frontend
- **Sources:** DB-22
- **Size:** M
- **Where:** `components/BookmarkCard.tsx:136,141-167,180,232,301-306,363,368,373,392,398,406,419,474-477,497,503,518,543,548,580,615,622`
- **Problem:** Actions use `isMobile ? '' : 'opacity-0 group-hover:opacity-100'` with no `group-focus-within`, so keyboard users tab to invisible Edit/Archive/Delete and touch devices wider than 768 px (tablets) cannot reach them; many click targets are `<div onClick>`; icon buttons use only `title`; the theatre close button has no `aria-label`; the overlay has no `role="dialog"`; images use `alt="media"`/`alt="logo"`; the PDF iframe has no `title`.
- **Root cause:** Hover-only affordances and div click targets.
- **Fix (proposed):** `<button>`/`<a>`, `group-focus-within:opacity-100`, `aria-label`s, dialog semantics, empty alt for decorative images.
- **Risk of fix:** Visible: actions show on focus; tablets get reachable controls.
- **Verify:** lint, tsc, build; keyboard tab through cards; ui-check at 768 to 1024 px.
- **Decision:** Visible change on focus and tablet.

<a id="v-045"></a>
### V-045 | Landing hero and auth form accessibility (no mute control, no reduced-motion, hidden h1, unlabeled inputs, loader semantics)
- **Severity:** Medium
- **Category:** a11y
- **Area:** Frontend / landing and auth
- **Status:** Confirmed
- **Sections:** Frontend
- **Sources:** LA-14, LA-19
- **Size:** M
- **Where:** `app/page.tsx:147-148,296-532,447,465,522,540`; `app/auth/page.tsx:226-237,242-248`; `components/LoadingLogo.tsx:74-77`
- **Problem:** Audio unmute is wired only to `click`/`touchstart` on the section with the hint "Tap anywhere"; there is no mute button or keyboard path; no `prefers-reduced-motion` handling anywhere despite autoplay video, infinite bobbing arrows and blur transitions (project rule requires it); the only `<h1>` is in the `md:hidden` block so on desktop it is `display:none`; the toast has no `role="status"`. On `/auth` the `<label>`s have no `htmlFor`, the input has no `id`/`name`/`autoComplete`/`maxLength`, there is no `<form>`, and `LoadingLogo`'s overlay has no `role="status"`/`aria-live` and does not trap focus.
- **Root cause:** Accessibility not designed in.
- **Fix (proposed):** A real mute/unmute `<button aria-pressed>`, `useReducedMotion` to skip autoplay and animations, a visible or `sr-only` `<h1>` at all widths, `role="status"` on toast and loader, associated labels, `<form onSubmit>`, `maxLength`.
- **Risk of fix:** Visible: new mute button and reduced-motion variants; Enter submits the profile form.
- **Verify:** lint, tsc, build; ui-check landing and `/auth` at 1440 and 390 px; OS reduced-motion on; screen-reader spot check.
- **Decision:** Visible UI change (mute button).

<a id="v-046"></a>
### V-046 | Footer: 16 dead `href="#"` links, unlabeled social icons, low-contrast text
- **Severity:** Medium
- **Category:** a11y, UX
- **Area:** Frontend / Footer
- **Status:** Confirmed
- **Sections:** Frontend
- **Sources:** LA-15
- **Size:** S
- **Where:** `components/Footer.tsx:273-281,292-318,334-335`; hero hint `app/page.tsx:465,522`
- **Problem:** All 16 anchors are `href="#"` (Product, Developers, Support, Privacy Policy, Terms of Service, three social icons); the three social anchors are icon-only without `aria-label`; text colours `text-white/20` and `/30` on `#030303` give about 1.7:1 and 2.5:1 contrast against the 4.5:1 minimum; Privacy and Terms pages do not exist.
- **Root cause:** Placeholder footer never finished.
- **Fix (proposed):** Remove or implement the links, add `aria-label`s, raise opacity to 60% or more.
- **Risk of fix:** Visible: links removed or changed, text brighter.
- **Verify:** ui-check landing footer at 1440 and 390 px; contrast check.
- **Decision:** Visible content decision (which links stay).

<a id="v-047"></a>
### V-047 | `force-dynamic` on the root layout makes every route dynamic (and hides a `useSearchParams` Suspense issue)
- **Severity:** Medium
- **Category:** performance, architecture
- **Area:** Frontend / config
- **Status:** Confirmed (build route table shows every page dynamic, only `/icon.png` static)
- **Sections:** Performance, Frontend
- **Sources:** LA-08, CC-13
- **Size:** S
- **Where:** `app/layout.tsx:5`; `app/auth/page.tsx:8,28-29`; `app/ThemeContext.tsx:27`
- **Problem:** `/`, `/auth` and the dashboard shell are client components with no server data but are rendered per request, with no CDN-cached HTML and a serverless invocation per hit. `/auth` calls `useSearchParams()` with no `<Suspense>`, which `force-dynamic` masks; removing the export later breaks the build. `ThemeContext` reads storage inside a `useState` initializer, a possible mismatch under static prerender.
- **Root cause:** Global opt-out instead of per-route.
- **Fix (proposed):** Remove it from the root layout, add `<Suspense>` around the `useSearchParams` consumer, rebuild and confirm `/` and `/auth` become static; keep dynamic only where needed.
- **Risk of fix:** Behaviour: HTML is cached and the theme hydration path changes; watch for flashes.
- **Verify:** `npm run build` route table shows `o` (static) for `/` and `/auth`; ui-check theme load, deleted-account toast, returning-user flow.
- **Decision:** Behaviour-sensitive, owner review.

<a id="v-048"></a>
### V-048 | Icon and image assets: 404ing SVG favicon, duplicate 637 KB icon, oversized images used at 18 to 64 px
- **Severity:** Medium
- **Category:** bug, performance
- **Area:** Frontend / assets
- **Status:** Confirmed
- **Sections:** Performance, Frontend, Code Quality
- **Sources:** LA-09, CC-14, LA-33
- **Size:** S
- **Where:** `app/layout.tsx:11-15`; `app/icon.png` and `public/vaultix-icon.png` (byte-identical, 636,842 bytes); `public/robot-user.png` (278 KB); `components/Footer.tsx:21-22`; `components/LandingFeatures.tsx:883,927,1022,1038,1066`; `components/BookmarkCard.tsx:80`
- **Problem:** `metadata.icons` lists `/vaultix-icon.svg`, which does not exist (404 on every page); the favicon and apple-touch icon are a 636 KB PNG, declared twice (`app/icon.png` file convention plus metadata gives duplicate `<link rel="icon">`); raw `<img>` renders the 636 KB icon and the 278 KB robot image at 18 to 64 px with `alt="favicon"`; `Footer` optimises through `next/image` but the original stays large.
- **Root cause:** Stale metadata, unsized source images.
- **Fix (proposed):** Remove the SVG entry, keep one icon mechanism, export 32/180/512 px versions, shrink the master to about 256 to 512 px, resize `robot-user.png`, empty `alt` for decorative images.
- **Risk of fix:** Low; icon appearance should stay identical. Replaces committed binary files.
- **Verify:** Network panel: no 404 and smaller transfers; ui-check landing and favicon; build.
- **Decision:** Replaces image assets.
- **Owner action:** Approve the new image files.

<a id="v-049"></a>
### V-049 | `LandingFeatures.tsx`: about 310 of 1156 lines are dead code (12 unused components, 9 unused imports, dead prop, duplicate visualizer)
- **Severity:** Medium
- **Category:** dead-code
- **Area:** Frontend / landing
- **Status:** Confirmed (grep and ESLint)
- **Sections:** Code Quality, Frontend, Performance
- **Sources:** LA-10, CC-12
- **Size:** S (delete) / L (split into `components/landing/*`)
- **Where:** `components/LandingFeatures.tsx` (unused components at 453, 457, 615, 620, 657, 693, 713, 731, 870, 875, 965, 1009; `icon` at 245 and the `icon={...}` props at 89/100/109/119; imports `useState, Lock, Zap, ChevronRight, Users, Send, Fingerprint, Activity, Key`)
- **Problem:** `AtmosphericOrbVisualizer`, `AtmosphericVisualizer`, `MultiDeviceSyncVisualizer`, `SyncGridVisualizer`, `RadarSearchVisualizer`, `BrainVisualizer`, `SyncVisualizer`, `SearchVisualizer`, `UniversalStoreVisual`, `RefinedCardVisualizer`, `FindFasterVisual`, `FileCascade` are defined but never rendered (comments say "DEPRECATED"); 11 of 23 helpers actually render; `RefinedCardVisualizer` is about 90% identical to the live `FilterSortVisualizer`.
- **Root cause:** Design iterations left in place.
- **Fix (proposed):** Grep each name, then delete the functions, imports and dead prop; later split the live visualizers into `components/landing/*`.
- **Risk of fix:** None visible if truly unused. The split is a larger refactor.
- **Verify:** lint (about 21 warnings drop), tsc, build; ui-check landing before/after screenshots.

<a id="v-050"></a>
### V-050 | `LandingFeatures` animation load and `Math.random()` in render
- **Severity:** Medium
- **Category:** performance, bug
- **Area:** Frontend / landing
- **Status:** Confirmed (structure); frame cost Suspected
- **Sections:** Performance, Frontend
- **Sources:** LA-12, CC-34
- **Size:** M
- **Where:** `components/LandingFeatures.tsx:541-542,856-861`; `app/page.tsx:530` (static import)
- **Problem:** 46 `repeat: Infinity` framer animations and 11 `blur-[...]` layers (up to `blur-[160px]` on 700 px orbs, plus `backdrop-blur-3xl`) in one client component; framer does not pause off-screen animations. `LandingFeatures` is not memoised and gets a new `handleOpenVault` on each landing re-render, so all children re-render; `UniversalVaultVisual` and `NeuralCubeVisualizer` call `Math.random()` in render (8 `react-hooks/purity` lint errors), producing new keyframes and restarting animations with a visible jump. Janky scroll and battery drain on low-end mobile.
- **Root cause:** Heavy always-on animation, unstable props, impure render.
- **Fix (proposed):** `next/dynamic` for `LandingFeatures`, `React.memo` plus `useCallback`, random values computed once in `useMemo`/`useState`, pause with `useInView` or `useReducedMotion`, smaller blur radii.
- **Risk of fix:** Visible: animation look and timing change slightly; lazy-loaded section may pop in.
- **Verify:** lint (purity errors go), tsc, build; Lighthouse and a performance trace on mobile emulation; ui-check landing scroll at 1440 and 390 px.
- **Decision:** Visible animation changes.

<a id="v-051"></a>
### V-051 | `npm run lint` fails: 111 problems (58 errors, 53 warnings)
- **Severity:** Medium
- **Category:** toolchain
- **Area:** Code quality / repo-wide
- **Status:** Confirmed (exit 1)
- **Sections:** Code Quality, Testing-gap
- **Sources:** LA-18, CC-07
- **Size:** M-L
- **Where:** repo-wide; breakdown from report 04 section 1
- **Problem:** Errors: 25 `react-hooks/static-components` (`BookmarkCard.tsx`, V-011), 23 `no-explicit-any` (V-052), 8 `react-hooks/purity` (`LandingFeatures.tsx:541,542,856,859,861`, V-050), 2 `react-hooks/set-state-in-effect` (`LoadingLogo.tsx:17`, `ChromaKeyVideo.tsx:119`). Warnings include 36 `no-unused-vars`, 8 `no-img-element`, 2 `exhaustive-deps` (`analytics/page.tsx:41,197`), 1 `no-unused-expressions` (`BookmarkContainer.tsx:936`). CLAUDE.md defines "verified" as lint, tsc and build passing, so lint cannot currently gate any work. `tsc --noEmit` and `next build` pass (Next 16 does not lint during build), so production is unaffected.
- **Root cause:** Lint never enforced; newer React Compiler rules were enabled by Next 16 presets.
- **Fix (proposed):** In order: unused imports and vars; `any`; hoist components; compute random values once; derive state instead of effect `setState`. Target `npm run lint` exit 0.
- **Risk of fix:** Mostly none; the hoisting and effect changes can alter behaviour (see V-011, V-050, V-082).
- **Verify:** `npm run lint` prints no problems; tsc; build.

<a id="v-052"></a>
### V-052 | Explicit `any`, nullable `as` casts and unvalidated metadata preferences
- **Severity:** Medium
- **Category:** type-safety
- **Area:** Code quality / types
- **Status:** Confirmed
- **Sections:** Code Quality, Frontend, Supabase-Auth
- **Sources:** CC-18, DB-30
- **Size:** M
- **Where:** `any`: `send-email/route.ts:81`; `analytics/page.tsx:28,105,136,160`; `app/page.tsx:50,51,58,59,113`; `AnalyticsChart.tsx:19,38,83`; `BookmarkContainer.tsx:130-134,164,186,208,236,264,370,664,693,828,936`; `LandingFeatures.tsx:245,293`; `LoadingLogo.tsx:46`. Casts: `BookmarkCard.tsx:97,101,263-396,329,354,395,402,414,489,491,605,612`; `delete-account/route.ts:45,88`
- **Problem:** 23 `any` (all lint errors) and `as string` casts that hide nullability (`media_url`, `cardLink`). User-metadata preferences are applied unvalidated (`setViewMode(meta.view_preference)`, `setSortBy(...)`, `setTheme(meta.theme_preference)`), so a stale value such as `"grid2"` falls through to the moodboard grid class; `mode?: string` instead of a union.
- **Root cause:** No union types or guards; loose typing.
- **Fix (proposed):** `ViewMode`/`SortMode` unions with `isViewMode()`/`isSortBy()` guards, `catch (err: unknown)`, typed analytics and chart data, typed props for `HybridRefinedSection`/`BentoCard`, a `MediaElement` type or WeakMap, compute `href: string` once, mode as a union.
- **Risk of fix:** Type-only except invalid stored preferences now fall back to defaults (tiny behaviour change).
- **Verify:** `tsc --noEmit`, lint (23 errors drop), build.

<a id="v-053"></a>
### V-053 | Unused packages: `resend`, `@supabase/auth-helpers-nextjs`, `html2canvas` (plus type-major mismatch and stale README)
- **Severity:** Medium
- **Category:** dependencies
- **Area:** Dependencies
- **Status:** Confirmed (zero imports by grep)
- **Sections:** Dependencies, Security, Code Quality
- **Sources:** LA-30, API-27, CC-09
- **Size:** S
- **Where:** `package.json:11,14,19`; `package-lock.json:1315` (auth-helpers "no longer supported"); `README.md:33`
- **Problem:** `resend` (^6.9.3) and the deprecated `@supabase/auth-helpers-nextjs` (^0.15.0) have no imports in `app`, `components`, `lib`, `types`; `html2canvas` (^1.4.1) has no direct import (the PDF export uses `html-to-image`) but stays installed through jspdf's `optionalDependencies`; `resend` pulls vulnerable `svix`/`uuid`; `@types/nodemailer ^7` does not match `nodemailer ^8`; README line 33 still advertises html2canvas. Overlaps: html2canvas vs html-to-image; resend vs nodemailer.
- **Root cause:** Abandoned experiments left in `package.json`.
- **Fix (proposed):** `npm uninstall resend @supabase/auth-helpers-nextjs html2canvas`, align `@types/nodemailer`, fix README.
- **Risk of fix:** None at runtime if truly unused; verify the PDF export, which may touch html2canvas through jspdf.
- **Verify:** `npm ls`, lint, tsc, build; ui-check "Generate Report"; `npm audit` count drops.
- **Decision:** Package removal needs approval.
- **Owner action:** Approve the uninstall.
- **Revised 25 Nov 2026 (gap review):** D8 keeps `resend`, so the fix becomes `npm uninstall @supabase/auth-helpers-nextjs html2canvas` only (D5), plus aligning `@types/nodemailer` and fixing the README. `resend` stays unused until the separate Resend task. Do not remove it, and do not count its `svix`/`uuid` advisories as fixed (V-003). D5 also confirms that `jspdf`, `html-to-image` and `nodemailer` stay.

<a id="v-054"></a>
### V-054 | Toast: two UIs, three timers, timer restart and never cleared
- **Severity:** Medium
- **Category:** duplication, bug
- **Area:** Frontend / Toast
- **Status:** Confirmed
- **Sections:** Frontend, Code Quality
- **Sources:** CC-17, DB-39
- **Size:** M
- **Where:** `components/Toast.tsx:17-34`; `components/BookmarkContainer.tsx:72-82,1016-1022`; `app/dashboard/account/page.tsx:54-58,443-456`
- **Problem:** `BookmarkContainer` and `Toast` run two independent 3 s timers; `onClose={() => setToast(null)}` is new each render so `Toast`'s effect (`[onClose]`) restarts its timer on every parent render; `toastTimerRef` is never cleared on unmount; the account page has its own inline toast UI (3.5 s) whose timeout is never cleared, so a second toast is dismissed early by the first timer; no `role="status"`; `z-50` is below the modals (`z-[100]`/`z-[120]`) so toasts hide behind open modals; the close `✕` has no `aria-label`.
- **Root cause:** No single toast owner.
- **Fix (proposed):** `useToast()` with one timer ref, `Toast` with a position prop, `useCallback` for `onClose`, `role="status"`, raise `z-index`.
- **Risk of fix:** Visible: toast stacking above modals; keep each page's visuals identical.
- **Verify:** lint, tsc, build; ui-check toasts on bookmarks and account pages, including with a modal open.
- **Decision:** Toast now shows above modals.

<a id="v-055"></a>
### V-055 | `Sidebar` and `MobileSidebar` duplicate nav data, active-link logic and logout; both always mounted; unlabeled icon buttons
- **Severity:** Medium
- **Category:** duplication, a11y
- **Area:** Frontend / navigation
- **Status:** Confirmed
- **Sections:** Frontend, Code Quality
- **Sources:** CC-16, DB-33
- **Size:** S-M
- **Where:** `components/Sidebar.tsx:32-47,75-77,81-86,92-94,117-124`; `components/MobileSidebar.tsx:31-46,73-81,87-89`; `components/MobileHeader.tsx:19-24`; `app/dashboard/layout.tsx`
- **Problem:** `navItems`, the active-link test and `handleLogout` are copied verbatim; both mount `LoadingLogo`; the layout renders both (the desktop one hidden by CSS) so both are always mounted; collapse, close and menu buttons have no `aria-label`; the collapsed sidebar hides link text so icon-only links have no accessible name; the drawer has no dialog role, Esc handler or focus trap.
- **Root cause:** Copy-paste of a layout variant.
- **Fix (proposed):** `lib/navItems.ts` (data plus `isActive`) and a `useLogout()` hook; add `aria-label`s and `aria-current="page"`; keep both layouts' markup.
- **Risk of fix:** Low; logout path is shared with V-023.
- **Verify:** lint, tsc, build; ui-check nav and logout on desktop and the 390 px drawer.

<a id="v-056"></a>
### V-056 | Media helpers duplicated: path parsing, file naming, priority mapping, upload block
- **Severity:** Medium
- **Category:** duplication
- **Area:** Frontend and API
- **Status:** Confirmed
- **Sections:** Code Quality, Frontend, Backend
- **Sources:** CC-11, DB-25
- **Size:** S-M
- **Where:** `components/BookmarkContainer.tsx:317-325,335-341,338-348,389-393,463-475,495-499,503-513`; `app/api/delete-account/route.ts:80-88`
- **Problem:** The `/storage/v1/object/public/media/` prefix and slicing exist three times; filename generation (slug plus `Math.random().toString(36)`) twice; an identical `importance` to `priority` IIFE is pasted into add and edit; the upload block is duplicated; `ix.importance as string` cast twice (319, 469).
- **Root cause:** Copy-paste in add and edit paths.
- **Fix (proposed):** `lib/mediaStorage.ts` (`MEDIA_PUBLIC_PREFIX`, `getMediaPathFromUrl`, `buildMediaFileName`, `uploadMedia`) and `priorityFromImportance()`; move all three callers in the same task. Prerequisite for V-009 and V-035.
- **Risk of fix:** None visible if behaviour-identical.
- **Verify:** lint, tsc, build; ui-check create, edit, delete with media.

<a id="v-057"></a>
### V-057 | Theme and preference handling duplicated; container validates the user a second time
- **Severity:** Medium
- **Category:** duplication
- **Area:** Frontend / theme and dashboard
- **Status:** Confirmed
- **Sections:** Code Quality, Frontend, Performance
- **Sources:** LA-17, CC-23, DB-35
- **Size:** S-M
- **Where:** `app/layout.tsx:30-52`; `lib/themePreferences.ts:4-7`; `components/BookmarkContainer.tsx:103-141,116-127,122-124`; `app/dashboard/layout.tsx:122-157`; `app/page.tsx:255`
- **Problem:** Theme key names and the "session > default > legacy > dark" resolution (plus legacy migration) exist in the inline script, in `themePreferences.ts` and as raw `localStorage` literals in `BookmarkContainer`. The container and the layout both call `getUser()` (two network validations per load) and both apply `theme_preference`; the container's raw write bypasses `persistDefaultTheme` and the `isTheme` check. Mobile detection also exists as `innerWidth < 768`, a card resize listener, touch sniffing and CSS `md:` (see V-041).
- **Root cause:** No single owner for theme and user state.
- **Fix (proposed):** Build the inline script from the exported constants; expose `user` from the layout via context; remove theme handling from the container; `useIsMobile` hook.
- **Risk of fix:** Theme is behaviour-sensitive; test both themes.
- **Verify:** lint, tsc, build; ui-check theme persistence across reload, toggle, account default; Network panel shows one `getUser` per load.

<a id="v-058"></a>
### V-058 | Live Supabase schema not reviewed: RLS, Storage policies, FKs, indexes, constraints, Realtime, triggers all unverified
- **Severity:** Medium
- **Category:** database / security (umbrella)
- **Area:** Database
- **Status:** Suspected, needs schema (owner supplies the export)
- **Sections:** RLS, DB-Tables, DB-Schemas, DB-Relationships, DB-Indexes, DB-Objects, Security
- **Sources:** none (derived from report 03 section 2.2, items 1 to 11, and the missing `schema.json`)
- **Size:** M
- **Where:** `docs/superpowers/audit/schema-export.sql` (the query to run); `supabase/` holds only one migration
- **Problem:** Nothing about the live database could be audited. Unknown: RLS enabled and exact policies on `bookmarks` and `complaints` (can a user insert a complaint with another `user_id` or `status:"resolved"`, or update `user_id` on a bookmark?); policies on bucket `media`; FKs `bookmarks.user_id` and `complaints.user_id` to `auth.users` and their `ON DELETE`; column types, defaults, NOT NULL, lengths, `created_at`/`updated_at` defaults and any `updated_at` trigger, `tags` type, `priority` check; indexes (at least `bookmarks(user_id)` and `(user_id, created_at)`); Realtime publication membership and replica identity; other tables, views, functions and triggers (a `profiles` table? other `auth.users` triggers?); the live body of `notify_vaultix_account_deleted` and whether its secret and URL equal the repo; Vercel secret vs SQL secret; PostgREST `max-rows`; GoTrue merge semantics for `updateUserById`.
- **Root cause:** No schema in the repo (`README.md:46` claims one exists in `supabase/`).
- **Fix (proposed):** Owner runs the export query read-only and shares the output; then audit and record findings as new V entries.
- **Risk of fix:** None (read-only export).
- **Verify:** The export covers all 11 items; each is then checked against the listed policies and constraints.
- **Decision:** Needs the owner to run SQL.
- **Owner action:** Run `docs/superpowers/audit/schema-export.sql` in the Supabase SQL editor and provide the result.
- **Revised 25 Nov 2026 (gap review):** This is partly resolved by DECISIONS.md §2. Now known: only two tables in `public` (no duplicate, overlapping or unused tables), all columns and nullability, both FKs (V-096, V-097), the `complaints` policy (V-018), the functions (V-006, V-098, V-101), the extensions, and the publication membership (V-102). Still unknown, so this entry stays Medium and open: `bookmarks` RLS (V-039, the most important), `media` bucket settings and `storage.objects` policies (V-036), indexes (V-103), the `created_at` default (V-099), whether trigger `vaultix_account_deleted_email_trigger` exists on `auth.users`, whether `supabase_vault` is enabled (V-098), stored `category` and `priority` values (V-099), orphan rows and objects (V-097), the Auth URL configuration (V-104), and the PostgREST `max-rows` setting (V-031). The exact read-only SQL for each is in `GAP-REVIEW.md`. Warning: `schema-export.sql` includes function bodies, so its output contains the webhook secret until V-098 lands. Redact it before sharing, or use the narrower queries in `GAP-REVIEW.md`.

<a id="v-059"></a>
### V-059 | No automated test suite
- **Severity:** Medium
- **Category:** testing
- **Area:** Repo-wide
- **Status:** Confirmed
- **Sections:** Testing-gap, Code Quality
- **Sources:** none (CLAUDE.md and `package.json` scripts)
- **Size:** L
- **Where:** `package.json` scripts (`dev`, `build`, `start`, `lint` only); no test files
- **Problem:** "Verified" means lint plus `tsc --noEmit` plus build plus manual `vaultix-ui-check` runs. Business logic with real failure modes (`ixEngine`, media path parsing, email escaping, analytics windowing, auth recovery matching) has no regression net, and every fix in this audit is checked by hand.
- **Root cause:** Tests never introduced.
- **Fix (proposed):** Start with pure-function unit tests (ixEngine, mediaStorage helpers, `escapeHtml`, `isDeletedAccountError`, analytics window) and one end-to-end smoke path; add a `typecheck` script.
- **Risk of fix:** None to behaviour. New dev dependencies (test runner, optional Playwright) need approval.
- **Verify:** `npm test` passes in CI or locally.
- **Decision:** New dev dependencies.
- **Owner action:** Approve the test tooling.

<a id="v-060"></a>
### V-060 | Dead component files: two 0-byte components, `ChromaKeyVideo`, `ImportanceBadge`
- **Severity:** Low
- **Category:** dead-code
- **Area:** Frontend / components
- **Status:** Confirmed (grep, `wc -c`)
- **Sections:** Code Quality
- **Sources:** LA-11, CC-20
- **Size:** S
- **Where:** `components/CategoryFilter.tsx` (0 bytes), `components/SearchBar.tsx` (0 bytes), `components/ChromaKeyVideo.tsx` (165 lines), `components/ImportanceBadge.tsx` (21 lines)
- **Problem:** No importer, dynamic import or string reference for any of the four. `ChromaKeyVideo` also contains a `className` that renders the string `"undefined"` when omitted, a never-removed `error` listener, a per-frame `setCurrentOpacity` (re-render at about 60 fps) and the lint error `set-state-in-effect` at line 119.
- **Root cause:** Abandoned experiments.
- **Fix (proposed):** Delete the four files.
- **Risk of fix:** None; unused.
- **Verify:** `git grep` for each name returns nothing; lint (one error gone), tsc, build.

<a id="v-061"></a>
### V-061 | Unused imports, dead branches and stale comments in BookmarkContainer, BookmarkCard and analytics
- **Severity:** Low
- **Category:** dead-code
- **Area:** Frontend
- **Status:** Confirmed
- **Sections:** Code Quality
- **Sources:** DB-29, API-25
- **Size:** S
- **Where:** `components/BookmarkContainer.tsx:3-4,11,13-21,136,585-593,590,766`; `components/BookmarkCard.tsx:97`; `app/dashboard/analytics/page.tsx:7-16,296`
- **Problem:** Unused imports `Suspense`, `useSearchParams`, `Clock`, `ArrowUp`, `ArrowDown`, `AArrowUp`, `AArrowDown`, `Eye`, `Globe`, `ShieldCheck`, `Search`; `next/navigation` imported twice; unreachable `case "analytics"`; dead `cat === "Media" ? "Media" : "All"` branch; unused `mediaLink`; unused `catch (err)`; stale comment "footer removed for space consolidation into header".
- **Root cause:** Leftovers from earlier iterations.
- **Fix (proposed):** Delete them.
- **Risk of fix:** None.
- **Verify:** lint warnings drop, tsc, build.

<a id="v-062"></a>
### V-062 | Dead CSS, classes, config and unused exports
- **Severity:** Low
- **Category:** dead-code
- **Area:** Frontend / lib / config
- **Status:** Confirmed
- **Sections:** Code Quality
- **Sources:** LA-22, CC-21
- **Size:** S
- **Where:** `app/globals.css` (`@keyframes pulse-slow`, `.animate-pulse-slow`, `--accent`, `--accent-secondary`, `--color-themeAccent`); `tailwind.config.ts`; `components/LoadingLogo.tsx:75`; `components/LandingFeatures.tsx:479,1132,1143`; `lib/authSession.ts:30,116` (`markDeletedAccountNotice`, `getLastReturningUserId`); `lib/themePreferences.ts:4,5` (`DEFAULT_THEME_KEY`, `SESSION_THEME_KEY`); `app/ThemeContext.tsx` (`resetThemeToDefault`, no caller); `types/bookmark.ts:5` (`ImportanceLevel`)
- **Problem:** The keyframe and variables have no users; `tailwind.config.ts` is not loaded (V-007); `animate-in fade-in` needs the uninstalled `tailwindcss-animate`, so the fade never runs; `shadow-glow` and `shadow-pulse` are undefined; the listed exports are internal-only or unused.
- **Root cause:** Dead leftovers after the Tailwind 4 migration and refactors.
- **Fix (proposed):** Delete unused CSS, classes, config and `ImportanceLevel`; drop `export` on internal helpers; replace `animate-in` with framer or a keyframe.
- **Risk of fix:** Replacing `animate-in` makes a never-running fade actually run (tiny visible change); the rest is none.
- **Verify:** `git grep` each name; lint, tsc, build; ui-check loader.

<a id="v-063"></a>
### V-063 | `account-deleted` webhook: non-constant-time secret compare and unvalidated body
- **Severity:** Low
- **Category:** security, error-handling
- **Area:** Backend / API
- **Status:** Confirmed
- **Sections:** Security, Backend
- **Sources:** API-07, CC-29, API-22
- **Size:** S
- **Where:** `app/api/auth/account-deleted/route.ts:25,29-43`
- **Problem:** `req.headers.get("x-vaultix-webhook-secret") !== webhookSecret` is not constant-time (rule file requires it; network timing exploitation is impractical). `payload = await req.json()` then `payload.email?.trim()` with no outer `try/catch` or type check: JSON `null` or `{"email":5}` throws and bypasses the route's error shape; `userId` is used unvalidated in the lock key. Needs a valid secret, so impact is low once V-001 is fixed. Reports rated this Medium or Low; Low chosen because the endpoint is secret-gated.
- **Root cause:** Quick implementation without hardening.
- **Fix (proposed):** `crypto.timingSafeEqual` on equal-length buffers (hash both with SHA-256 first); parse as `unknown`, validate string types and lengths, wrap in `try/catch`.
- **Risk of fix:** None for valid callers (the Postgres trigger).
- **Verify:** lint, tsc, build; curl with wrong secret, null body and numeric email returns 401/400 with the route's JSON shape.

<a id="v-064"></a>
### V-064 | Any valid access token can delete the account; the "type DELETE" check is browser-only
- **Severity:** Low
- **Category:** security
- **Area:** Backend / API
- **Status:** Confirmed
- **Sections:** Security, Backend, Supabase-Auth
- **Sources:** API-29
- **Size:** S-M
- **Where:** `app/api/delete-account/route.ts:26-39,129`; `app/dashboard/account/page.tsx:129`
- **Problem:** A stolen or leaked access token (1 h life) permanently deletes the account without re-authentication; irreversible.
- **Root cause:** Confirmation enforced only client-side.
- **Fix (proposed):** Optionally require recent re-auth or a server-checked confirmation token.
- **Risk of fix:** Visible: an extra confirmation step.
- **Verify:** ui-check delete-account flow; curl with a token only and no confirmation is refused.
- **Decision:** Optional UX and security trade-off.

<a id="v-065"></a>
### V-065 | `supabase/README.md` and `README.md` describe things that do not exist; no baseline migration
- **Severity:** Low
- **Category:** documentation / consistency
- **Area:** Database / docs
- **Status:** Confirmed
- **Sections:** DB-Schemas, DB-Objects, Code Quality
- **Sources:** API-28
- **Size:** S-M
- **Where:** `supabase/README.md:5-9`; `README.md:46`; `supabase/migrations/`
- **Problem:** The README tells the owner to replace placeholders that the SQL does not contain, omits enabling `pg_net`, RLS, bucket policies and FKs; `README.md:46` claims the schema is in `supabase/` but only one trigger migration exists, so tables, RLS and bucket policies cannot be reproduced.
- **Root cause:** Schema managed in the dashboard, docs not updated.
- **Fix (proposed):** Add a baseline schema export (tables, RLS, bucket policy) after V-058 and correct the README steps.
- **Risk of fix:** None.
- **Verify:** A fresh Supabase project can be set up from the repo (owner's judgement).
- **Owner action:** Supply the exported schema (V-058).

<a id="v-066"></a>
### V-066 | API routes handle errors and runtime inconsistently
- **Severity:** Low
- **Category:** consistency
- **Area:** Backend / API
- **Status:** Confirmed
- **Sections:** Backend, Code Quality
- **Sources:** CC-27
- **Size:** S-M
- **Where:** `app/api/**/route.ts` (only `account-deleted` sets `runtime = "nodejs"`; `account-status` replies 200 `exists:true` on error; `welcome` returns `{success:true}` for "already in progress"; `delete-account` returns 409; `send-email` has `catch (err: any)`)
- **Problem:** Status codes, error shapes, logging and runtime declaration differ per route.
- **Root cause:** Routes written one at a time.
- **Fix (proposed):** A shared `jsonError(status, message)` helper, consistent 4xx for bad input and consistent logging, `runtime = "nodejs"` on every route using nodemailer or the service key.
- **Risk of fix:** Clients that depend on a status code (for example `account-status`) must be checked.
- **Verify:** lint, tsc, build; curl each route's error path.

<a id="v-067"></a>
### V-067 | Env vars asserted with `!` and `user.email!`, no startup validation
- **Severity:** Low
- **Category:** type-safety, reliability
- **Area:** Backend and client libs
- **Status:** Confirmed
- **Sections:** Code Quality, Security, Backend
- **Sources:** LA-27, API-26, CC-30
- **Size:** S
- **Where:** `lib/supabaseClient.ts:3-5`; `account-status/route.ts:5-6`; `welcome/route.ts:16-17,48`; `delete-account/route.ts:9-10,42`; `components/LandingFeatures.tsx:245,293,307`; `app/page.tsx:50-59,113`
- **Problem:** A missing env var gives an opaque "supabaseUrl is required" at import (also during SSR of every client page) or a cold-start failure instead of a clear 500; `user.email` is null for phone or anonymous users so `sendMail` gets `to: undefined`. (The `any` parts are tracked in V-052.)
- **Root cause:** Unchecked non-null assertions.
- **Fix (proposed):** One `requireEnv(name)` helper throwing a clear message, used by `supabaseClient.ts` and the admin module; guard `user.email`.
- **Risk of fix:** None; failures become clearer.
- **Verify:** lint, tsc, build; start with an env var unset (owner) and read the message.

<a id="v-068"></a>
### V-068 | `types/bookmark.ts` does not match the real schema; Supabase client untyped
- **Severity:** Low
- **Category:** type-safety
- **Area:** Types / DB
- **Status:** Confirmed against live columns (see revision note)
- **Sections:** DB-Tables, Code Quality
- **Sources:** DB-42
- **Size:** M
- **Where:** `types/bookmark.ts:5-22`; `components/BookmarkContainer.tsx:235`
- **Problem:** `ImportanceLevel` is unused; `priority?: number | null` accepts 0/99 though the UI assumes 1 to 3; `description`, `domain`, `category`, `is_archived`, `created_at` are optional although the code always writes them (so consumers need `?.`/`?? 0`); `updated_at` is declared but never used; no insert/update type, so `.from("bookmarks")` is untyped and `data` is assigned directly to `Bookmark[]`.
- **Root cause:** Type hand-written, no generated Supabase types.
- **Fix (proposed):** Align the type with the real schema and type the client with generated types (after V-058).
- **Risk of fix:** Type-only; may surface new tsc errors to fix.
- **Verify:** `tsc --noEmit`, lint, build.
- **Owner action:** Schema export (V-058); approve generating types (tooling).
- **Revised 25 Nov 2026 (gap review):** Status changes from Suspected to **Confirmed** against the live columns. `user_id: string` is nullable in the DB (`string | null` until V-097 adds NOT NULL). `description`, `domain`, `category`, `tags`, `is_archived`, `created_at`, `updated_at` and `media_url` are all nullable (`T | null`, not `T | undefined`). `url` matches. `visit_count` is missing from the type (V-100). `ImportanceLevel` is unused, and the DB `importance` column it modelled has been dropped. Align the type after the V-097, V-099 and V-100 migrations decide nullability, so it is changed once.

<a id="v-069"></a>
### V-069 | Schema smells visible from code: derived and redundant columns, semantic mismatches, write-only table
- **Severity:** Low
- **Category:** database design
- **Area:** Database
- **Status:** Confirmed for the live tables and columns (see revision note); redesign choices open
- **Sections:** DB-Tables, DB-Schemas
- **Sources:** none (report 03 section 2.3 and report 02 section 2.1)
- **Size:** M
- **Where:** `bookmarks.domain`, `bookmarks.priority`, `bookmarks.category`, `bookmarks.media_url`, `complaints.user_email`, `complaints.body` vs `bookmarks.description`; `components/BookmarkContainer.tsx:315,357,459`; `lib/ixEngine.ts`
- **Problem:** `complaints.user_email` duplicates `auth.users.email` and comes from editable form state; `bookmarks.domain` is derived from `url` and the card recomputes it; `priority` is derived from `ix.importance` when "Auto"; `bookmarks.category` stores a media kind (`URL`/`Media`/`Media+URL`, redundant with `url`/`media_url` presence) while the real ix category (Development, Learning, Career, Documentation, General) is computed and discarded, so the "Category Split" chart has at most 3 buckets plus "Uncategorized" though `COLORS` has 4; `media_url` stores a full public URL rather than a path, forcing URL parsing in three places; `description` vs `body` naming; `tags` is written and searched but never shown; the app never reads `complaints` (write-only from the app, the owner presumably reads it in the dashboard); `updated_at` exists in the type only. No second table is used by the code, so duplicate or overlapping tables cannot be judged without the schema.
- **Root cause:** Organic schema growth.
- **Fix (proposed):** Decide per column whether to drop, derive or rename (for example store a storage path instead of a full URL, or a `media_type`); consolidate after seeing the live schema.
- **Risk of fix:** High; every change is a migration plus code change and existing rows.
- **Verify:** SQL comparison of live columns vs this list; code grep for each column.
- **Decision:** Schema redesign choices.
- **Owner action:** Provide the schema (V-058); decide.
- **Revised 25 Nov 2026 (gap review):** Status changes to **Confirmed** for what the live schema shows. `public` has exactly two tables, so there are no duplicate or overlapping tables. The `importance` column is gone, and `priority` (default 1) replaced it. `category` defaults to `'General'`, a value the app never writes (V-099). `visit_count` is dead (V-100). `complaints` is write-only from the app (no SELECT policy and no code read), so the owner reads it in the dashboard. That is by design and not a smell. Severity stays Low.

<a id="v-070"></a>
### V-070 | `ixEngine` is unfinished: dead output, junk tags, orphaned importance vocabulary
- **Severity:** Low
- **Category:** dead-code, consistency
- **Area:** Frontend / lib
- **Status:** Confirmed
- **Sections:** Code Quality, Frontend
- **Sources:** DB-24
- **Size:** S
- **Where:** `lib/ixEngine.ts:3-4,17-52`; `components/BookmarkContainer.tsx:317-325,463-475`
- **Problem:** `importance` can only be `"High"` or `"Medium"` (`Critical`, `Low`, `Vaulted` never assigned) and is cast with `as string`; `ix.category` is returned but unused; tags are `title.split(" ").slice(0,3)` so punctuation, case, empty strings from double spaces and stop-words become tags (`""`, `"The"`) and are never displayed; searching "the" matches nearly everything; three importance notions exist (DB `priority` 1 to 3, the 5-value ix label, `ImportanceLevel`).
- **Root cause:** Unfinished engine and orphaned types.
- **Fix (proposed):** Decide the engine's role (drop `category`/`importance` or use them), filter and lowercase tags.
- **Risk of fix:** Visible: priority "Auto" mapping and search matches change.
- **Verify:** scratch cases; ui-check add and search.
- **Decision:** Product decision on auto priority and tags.

<a id="v-071"></a>
### V-071 | Search ignores `description` and `url`, runs un-memoised and un-debounced
- **Severity:** Low
- **Category:** consistency, performance
- **Area:** Frontend / BookmarkContainer
- **Status:** Confirmed
- **Sections:** Frontend, Performance
- **Sources:** DB-26
- **Size:** S
- **Where:** `components/BookmarkContainer.tsx:541-548,637`
- **Problem:** Search checks `title`, `domain`, `category`, `tags` only (placeholder says "title, domain, tags"), so a word from the notes finds nothing; filtering recomputes on every render over the full list.
- **Root cause:** Narrow predicate, no memo.
- **Fix (proposed):** Include `description` and `url`, wrap in `useMemo`, or search server-side with `ilike`.
- **Risk of fix:** Visible: more results for the same query.
- **Verify:** ui-check search by a description word.
- **Decision:** Visible search behaviour.

<a id="v-072"></a>
### V-072 | Sort and View menus can stack open (React `stopPropagation` blocks the document click handler)
- **Severity:** Low
- **Category:** bug
- **Area:** Frontend / BookmarkContainer
- **Status:** Confirmed (by event semantics)
- **Sections:** Frontend
- **Sources:** DB-27
- **Size:** S
- **Where:** `components/BookmarkContainer.tsx:246-258,647,676`
- **Problem:** The outside-click handler is a native `document` listener, but the trigger buttons call React `e.stopPropagation()`, which stops the event at the React root, so opening View while Sort is open leaves both open.
- **Root cause:** Mixed native and React event handling.
- **Fix (proposed):** Drop `stopPropagation` and close on `pointerdown` outside via refs.
- **Risk of fix:** Visible: menus now close each other.
- **Verify:** ui-check open Sort then View.
- **Decision:** Small visible change.

<a id="v-073"></a>
### V-073 | Greeting falls back to the owner's name for users without a name
- **Severity:** Low
- **Category:** consistency
- **Area:** Frontend / BookmarkContainer
- **Status:** Confirmed
- **Sections:** Frontend
- **Sources:** DB-28
- **Size:** S
- **Where:** `components/BookmarkContainer.tsx:606`
- **Problem:** `full_name || name || "Sravan Kumar"`: any user whose metadata lacks a name is greeted with the owner's name.
- **Root cause:** Hard-coded fallback.
- **Fix (proposed):** Neutral word or the email's local part.
- **Risk of fix:** Visible: greeting text changes for such users.
- **Verify:** ui-check with a user without metadata name.
- **Decision:** Visible copy change.

<a id="v-074"></a>
### V-074 | Production `console.log` of Realtime payloads; Realtime channel unfiltered; weak optimistic-row matching
- **Severity:** Low
- **Category:** security / consistency
- **Area:** Frontend / BookmarkContainer
- **Status:** Confirmed (logs); DELETE-event id traffic Suspected (Supabase documents it)
- **Sections:** Security, Frontend, Code Quality
- **Sources:** DB-31, OOS-03, CC-24
- **Size:** S
- **Where:** `components/BookmarkContainer.tsx:151-195,161,172-176,194`
- **Problem:** `console.log("Realtime event received:", payload)` prints full bookmark rows (title, url, notes) to the production console, and a status log; the channel has a static name and no `filter`, and DELETE payloads carry only the primary key and are not RLS-filtered, so every user's deleted ids reach every client (traffic and an id leak); INSERT de-duplication matches an optimistic row by `title` and `url`, so two quick identical creates swap the wrong row. (The swallowed `catch` at line 136 that CC-24 also noted is tracked in V-030.) No TODO, FIXME or commented-out code blocks were found.
- **Root cause:** Debug logging left in; unfiltered subscription.
- **Fix (proposed):** Delete the logs, add `filter: user_id=eq.<id>`, match optimistic rows by a client-generated id.
- **Risk of fix:** None visible; filter requires the right replica identity (V-058).
- **Verify:** console is silent; two-tab test of realtime sync; `git grep console.log` empty.
- **Revised 25 Nov 2026 (gap review):** The live schema confirms `bookmarks` is in `supabase_realtime`. The cross-user part of this entry (unfiltered channel, handlers that accept any `user_id`, analytics refetching on other users' deletes) moved to V-102 (Medium). This entry keeps the logging and optimistic-matching parts at Low. Ship the two together.

<a id="v-075"></a>
### V-075 | `BookmarkContainer.tsx` is a 1025-line component doing everything
- **Severity:** Low
- **Category:** architecture
- **Area:** Frontend / BookmarkContainer
- **Status:** Confirmed
- **Sections:** Frontend, Code Quality
- **Sources:** DB-36
- **Size:** L
- **Where:** `components/BookmarkContainer.tsx`
- **Problem:** Data layer, auth, preferences, filter and sort, header, controls, sub-filters, list, add/edit modal (about 135 lines of JSX) and delete modal in one component; hard to change safely and root of several other findings.
- **Root cause:** Organic growth.
- **Fix (proposed):** Split into `useBookmarks()` (fetch, realtime, CRUD), `BookmarkFormModal`, `DeleteConfirmModal`, `BookmarkToolbar`, `lib/media.ts`. Do after V-008, V-009, V-056.
- **Risk of fix:** Behaviour-preserving refactor of the core screen; regressions possible without tests (V-059).
- **Verify:** lint, tsc, build; full ui-check of every bookmark flow in both themes at 390 px.

<a id="v-076"></a>
### V-076 | Thumbnail branches and action buttons duplicated across card layouts
- **Severity:** Low
- **Category:** duplication
- **Area:** Frontend / BookmarkCard
- **Status:** Confirmed
- **Sections:** Frontend, Code Quality
- **Sources:** DB-37
- **Size:** M
- **Where:** `components/BookmarkCard.tsx:365-425,475-500,579-626,421,429,632,644`
- **Problem:** The image, video, pdf, placeholder ladder and the identical 8-line `onError` handler are written three times; in moodboard `ActionButtons` render at top-right (632) and again in the desktop hover panel (644), so two sets show on hover; in `cards` two mutually exclusive absolutely-positioned `ActionButtons` blocks exist (421 and 429).
- **Root cause:** Copy-paste per layout.
- **Fix (proposed):** One `<MediaThumb variant>` component and a single actions slot.
- **Risk of fix:** Visible: the doubled moodboard buttons collapse to one set.
- **Verify:** ui-check all four view types, hover and touch, both themes.
- **Decision:** Visible change on moodboard hover.

<a id="v-077"></a>
### V-077 | Optimistic blob URLs are never revoked
- **Severity:** Low
- **Category:** memory leak
- **Area:** Frontend / BookmarkContainer
- **Status:** Confirmed
- **Sections:** Performance, Frontend
- **Sources:** DB-38
- **Size:** S
- **Where:** `components/BookmarkContainer.tsx:316`
- **Problem:** `URL.createObjectURL(mediaFile)` is never `URL.revokeObjectURL`ed, leaking the blob and file for the page lifetime per create.
- **Root cause:** Missing cleanup.
- **Fix (proposed):** Revoke when the optimistic row is replaced or rolled back.
- **Risk of fix:** None.
- **Verify:** create several media bookmarks and check memory in DevTools; lint, tsc.

<a id="v-078"></a>
### V-078 | After replacing media on edit, the card keeps the old thumbnail until a Realtime update
- **Severity:** Low
- **Category:** bug
- **Area:** Frontend / BookmarkContainer
- **Status:** Suspected (depends on Realtime publication)
- **Sections:** Frontend, DB-Objects
- **Sources:** DB-40
- **Size:** S
- **Where:** `components/BookmarkContainer.tsx:483-484,516-527`
- **Problem:** The optimistic merge omits `media_url` and the success path never sets the new one in state; if `bookmarks` is not in the Realtime publication the stale (deleted) thumbnail persists until reload.
- **Root cause:** State not updated with the final URL.
- **Fix (proposed):** `setBookmarks` with the final `mediaUrl` after the update succeeds.
- **Risk of fix:** Visible: new thumbnail appears at once.
- **Verify:** ui-check edit-replace media; SQL: `select * from pg_publication_tables`.

<a id="v-079"></a>
### V-079 | Add/edit modal shows "New Bookmark" copy in edit mode; no submit pending state; `editPriority` can be `""`
- **Severity:** Low
- **Category:** consistency (UX)
- **Area:** Frontend / BookmarkContainer
- **Status:** Confirmed
- **Sections:** Frontend
- **Sources:** DB-41
- **Size:** S
- **Where:** `components/BookmarkContainer.tsx:846-872,285-301,960-965`
- **Problem:** The left panel always says "New Bookmark" and marketing copy even when editing; submit has no pending or disabled state; the add modal closes before the upload starts so a failure appears only as a toast and large uploads show no progress; `editPriority` initial `""` has no matching `<option>`.
- **Root cause:** One modal reused without mode-specific UI.
- **Fix (proposed):** State-specific copy, a pending state on submit.
- **Risk of fix:** Visible copy and button state.
- **Verify:** ui-check add and edit.
- **Decision:** Visible copy decision.

<a id="v-080"></a>
### V-080 | Four near-empty dashboard route pages each remount the container (state lost, refetch, resubscribe)
- **Severity:** Low
- **Category:** architecture
- **Area:** Frontend / dashboard routes
- **Status:** Confirmed
- **Sections:** Frontend, Code Quality, Performance
- **Sources:** DB-34
- **Size:** M
- **Where:** `app/dashboard/page.tsx:3`, `archived/page.tsx`, `categories/page.tsx`, `priority/page.tsx`
- **Problem:** Each renders `<BookmarkContainer mode=...>`; `page.tsx` uses a relative import while the others use `@/`; three have an unnecessary `"use client"` and `priority/page.tsx` has none (proves it is not needed). Each navigation remounts the container, losing search and sort state, re-calling `getUser`, re-subscribing Realtime and refetching all rows (V-031); `mode` is a loose string.
- **Root cause:** One component parameterised by a string, mounted per route.
- **Fix (proposed):** Lift data and subscription into the layout (context) or use route params with server-side filtering; make `mode` a union.
- **Risk of fix:** Visible: search and sort state persist across tabs.
- **Verify:** lint, tsc, build; ui-check navigating All, Archived, Categories, Priority.
- **Decision:** Visible state-persistence change.

<a id="v-081"></a>
### V-081 | Landing page leaks and wasted work: AudioContext never closed, toast timer, permanent rAF loop, non-passive touch listener, no cancel guard
- **Severity:** Low
- **Category:** bug, memory
- **Area:** Frontend / landing
- **Status:** Confirmed (code)
- **Sections:** Frontend, Performance
- **Sources:** LA-20
- **Size:** S-M
- **Where:** `app/page.tsx:115,139-141,148,195-203,209-272,255,50-59`
- **Problem:** The `AudioContext` created at line 115 is never `close()`d in cleanup (leaks a context and MediaElementSource per mount on touch devices; browsers cap live contexts); the 4200 ms toast timeout is never cleared; the rAF loop runs for the page lifetime and reads `window.innerWidth` each frame; `touchstart` is not `{passive:true}` and touch devices fire both `touchstart` and `click`, so `handleInteraction` runs twice; `getSession().then(...)` has no cancellation guard and can navigate or set state after unmount; `(video as any).__audioConnected` expando instead of a `WeakMap`.
- **Root cause:** Missing cleanup.
- **Fix (proposed):** Close the context in cleanup, track the timer in a ref, drive the CTA from `timeupdate`/`ended`, stop the loop when done, `passive:true`, a `cancelled` flag, a `WeakMap`.
- **Risk of fix:** CTA timing and audio fade logic touched; verify visually.
- **Verify:** lint, tsc, build; Lighthouse "non-passive listener" gone; ui-check CTA reveal and unmute at 1440 and 390 px.

<a id="v-082"></a>
### V-082 | `LoadingLogo` pulse probably runs once; `set-state-in-effect`; variants recreated each render
- **Severity:** Low
- **Category:** bug, type-safety
- **Area:** Frontend / LoadingLogo
- **Status:** Partly Suspected (needs a visual check)
- **Sections:** Frontend, Code Quality
- **Sources:** LA-21
- **Size:** S
- **Where:** `components/LoadingLogo.tsx:17,25-31,46-48`
- **Problem:** `repeat: Infinity` is on the parent variant that animates no values, so the child pulse likely runs once (about 1.4 s) and the letters then rest at `opacity: 0.3` during a long load; `ease: "easeInOut" as any`; variant objects and `letters` recreated each render; `setShow(false)` in an effect is a lint error.
- **Root cause:** Misplaced transition config.
- **Fix (proposed):** Put `repeat: Infinity` in the child transition, `as const`, hoist constants, derive `show` instead of state.
- **Risk of fix:** Visible: the loader keeps pulsing.
- **Verify:** ui-check a slow load; lint error gone.
- **Decision:** Small visible change.

<a id="v-083"></a>
### V-083 | Scrollbars are hidden globally
- **Severity:** Low
- **Category:** a11y
- **Area:** Frontend / CSS
- **Status:** Confirmed
- **Sections:** Frontend
- **Sources:** LA-23
- **Size:** S
- **Where:** `app/globals.css:73-84` (the report cited 317-327; the file has 119 lines)
- **Problem:** `html, body { scrollbar-width: none; -ms-overflow-style: none }` plus `::-webkit-scrollbar { display:none }`: no scroll indicator or draggable scrollbar anywhere on desktop, including the very long landing page.
- **Root cause:** Global rule where `.hide-scrollbar` already exists for opt-in.
- **Fix (proposed):** Remove the global rule.
- **Risk of fix:** Visible: scrollbars appear on desktop; may affect layout width.
- **Verify:** ui-check desktop pages and modals in both themes.
- **Decision:** Visible UI change.

<a id="v-084"></a>
### V-084 | Landing renders two loaders and mobile/desktop video handlers differ
- **Severity:** Low
- **Category:** duplication, consistency
- **Area:** Frontend / landing
- **Status:** Confirmed
- **Sections:** Frontend, Code Quality
- **Sources:** LA-24
- **Size:** S
- **Where:** `app/page.tsx:298,548-559,324-331,420-426,330,425,33`
- **Problem:** `LoadingLogo` appears as a fixed overlay (298) and as an inline copy in `absolute inset-0` of `<main>` (555) that is as tall as the page, so it centres far below the viewport (dead); desktop `onCanPlay` calls `setIsVideoLoaded(true)` but mobile does not; the overlay covers the page while scrolling; `videoKey` from `Date.now()`/`Math.random()` is a pointless constant key.
- **Root cause:** Layout duplicated for two breakpoints.
- **Fix (proposed):** One loader, a shared `onVideoReady`, drop `videoKey` (do together with V-012).
- **Risk of fix:** Loader timing on mobile may change.
- **Verify:** ui-check landing load on 1440 and 390 px.

<a id="v-085"></a>
### V-085 | Minimal SEO and metadata: no `metadataBase`, OG/Twitter, viewport, robots, sitemap, `/auth` noindex
- **Severity:** Low
- **Category:** SEO
- **Area:** Frontend / metadata
- **Status:** Confirmed
- **Sections:** Frontend
- **Sources:** LA-26
- **Size:** S-M
- **Where:** `app/layout.tsx:8-17`; `app/auth/page.tsx` (client component, cannot export metadata)
- **Problem:** Static `title` and description only; the hero copy lives in a video and the `h1` is hidden on desktop (V-045).
- **Root cause:** Metadata never built out.
- **Fix (proposed):** `metadataBase`, OG/Twitter image, `robots.ts`, per-route metadata via small server wrappers, `/auth` noindex.
- **Risk of fix:** Link previews change; needs an OG image asset.
- **Verify:** build; view-source on `/`; social preview tool.
- **Decision:** New asset and public metadata.

<a id="v-086"></a>
### V-086 | Landing CTA shows no pending state while the returning-user check runs (no timeout)
- **Severity:** Low
- **Category:** bug (UX)
- **Area:** Frontend / landing
- **Status:** Confirmed
- **Sections:** Frontend, Supabase-Auth
- **Sources:** LA-28
- **Size:** S
- **Where:** `app/page.tsx:274-294`
- **Problem:** `await validateStoredReturningUser()` (network, no timeout) runs before `setIsAuthStarting(true)`, so on a slow API the button looks dead and repeated clicks launch several validations and OAuth redirects.
- **Root cause:** Pending flag set too late.
- **Fix (proposed):** Set the pending flag first, disable the button, add a timeout (see V-013).
- **Risk of fix:** Visible: button disabled immediately.
- **Verify:** ui-check with a throttled network.
- **Decision:** Small visible change.

<a id="v-087"></a>
### V-087 | Style and structure inconsistencies: quotes, semicolons, indent, import paths, `ThemeContext` location, needless `"use client"`, `push` vs `replace`
- **Severity:** Low
- **Category:** consistency, folder organisation
- **Area:** Repo-wide
- **Status:** Confirmed
- **Sections:** Code Quality, Frontend
- **Sources:** LA-29, CC-25, CC-26
- **Size:** M
- **Where:** semicolon files `app/page.tsx`, `app/auth/page.tsx`, `ChromaKeyVideo.tsx`, `BookmarkCard.tsx`, `LandingFeatures.tsx`, `app/layout.tsx`, `send-email/route.ts`, `Footer.tsx`; `app/dashboard/account/page.tsx` (4-space indent); `app/dashboard/page.tsx:3`; `app/layout.tsx:3`; `app/ThemeContext.tsx` (imported by `BookmarkContainer.tsx:31`); `components/Footer.tsx:1`; `app/auth/page.tsx:155`; `tsconfig.json:20` (`baseUrl` redundant; the report cited line 407), `allowJs` with no JS files; `app/page.tsx:22,186`; `app/auth/page.tsx:98`
- **Problem:** No Prettier config or `.editorconfig`; mixed semicolons, quotes and indent; relative vs `@/` imports; a context provider lives in `app/` and `components/` imports it; `Footer` and three dashboard pages have a needless `"use client"` while `BookmarkCard` uses hooks without one; `handleCreateAccount` uses `router.push("/dashboard")` so Back returns to `/auth?profile=1` (use `replace`); `import { default as LandingFeatures }`; unused `event` param; a shadowed `session` name.
- **Root cause:** No formatter or conventions enforced.
- **Fix (proposed):** Owner picks the style (majority is no semicolons, double quotes, 2 spaces); switch to `@/`; move `ThemeContext` to `components/` or `lib/` and update CLAUDE.md; drop needless directives and add one to `BookmarkCard`; `router.replace` after profile creation; style-only commit last.
- **Risk of fix:** Large mechanical diff; `router.replace` changes Back behaviour (visible).
- **Verify:** lint, tsc, build; ui-check profile creation then Back.
- **Decision:** Prettier is a new dev dependency; style choice; Back behaviour.
- **Owner action:** Approve Prettier and the style.

<a id="v-088"></a>
### V-088 | No security headers or cache headers; Google favicons fetched on every landing view
- **Severity:** Low
- **Category:** security, performance (config)
- **Area:** Config
- **Status:** Suspected (needs response headers)
- **Sections:** Security, Performance
- **Sources:** LA-31, CC-31
- **Size:** S-M
- **Where:** `next.config.ts:3-5` (empty); `components/LandingFeatures.tsx:891,1030` (`www.google.com/s2/favicons`); `package.json` (no `engines`); `tsconfig.json` (no `noUnusedLocals`)
- **Problem:** No `headers()` for CSP, `X-Content-Type-Options`, `Referrer-Policy`, `frame-ancestors`/`X-Frame-Options`, `Permissions-Policy`, and none for caching `/ex2.mp4` and images; the inline theme script and Google favicon requests need CSP allowances; landing demo cards call a third party on every view.
- **Root cause:** Empty config.
- **Fix (proposed):** `headers()` with security headers and a CSP (nonce or hash for the inline script), long immutable cache for content-hashed assets, self-host demo favicons, add `engines.node`, consider `noUnusedLocals`.
- **Risk of fix:** A strict CSP can break the inline theme script, Google favicons and video; visible if it blocks assets.
- **Verify:** response headers via DevTools; ui-check all pages for console CSP errors; build.
- **Decision:** CSP can break pages; needs review.

<a id="v-089"></a>
### V-089 | `isDeletedAccountError` depends on English error text and has a redundant clause
- **Severity:** Low
- **Category:** bug, redundant condition
- **Area:** Frontend / auth helper
- **Status:** Confirmed
- **Sections:** Supabase-Auth, Code Quality
- **Sources:** LA-32
- **Size:** S
- **Where:** `lib/authSession.ts:7-28`
- **Problem:** The first clause (`includes("user from sub claim in jwt does not exist")`) is a strict subset of the second; both rely on English text, so a Supabase wording change silently disables deleted-account recovery and leaves the user with a dead session.
- **Root cause:** String matching only.
- **Fix (proposed):** Also match `error.code`/`status` (`user_not_found`, 403) and drop the redundant clause.
- **Risk of fix:** Could recover sessions in cases that previously did not (intended).
- **Verify:** scratch cases for both messages and codes; ui-check deleted-account recovery.
- **Decision:** Behaviour change (more sessions are recognised as deleted accounts).

<a id="v-090"></a>
### V-090 | ThemeProvider hydration: initial state differs server/client and an extra animation frame shows the loader
- **Severity:** Low
- **Category:** hydration (benign today)
- **Area:** Frontend / theme
- **Status:** Confirmed (code); not an active bug
- **Sections:** Frontend, Performance
- **Sources:** LA-34
- **Size:** S
- **Where:** `app/ThemeContext.tsx:27-31` (the report cited 94-103; the file has 90 lines)
- **Problem:** `useState(() => resolveStoredTheme())` returns `"dark"` on the server and the stored theme on the client; `isHydrated` flips true only after a `requestAnimationFrame`, so the dashboard shows `LoadingLogo` for one extra frame on every load; a new consumer rendering `theme` outside the `isHydrated` gate would cause a hydration mismatch.
- **Root cause:** Storage read during render plus an rAF gate.
- **Fix (proposed):** Initialise `"dark"` on both sides, read storage in an effect (or from `document.documentElement.dataset.theme`), drop the rAF.
- **Risk of fix:** Theme and first-paint behaviour; the loader flash disappears (visible).
- **Verify:** ui-check hard reload in both themes; no hydration warnings.
- **Decision:** Visible first-paint change.

<a id="v-091"></a>
### V-091 | Analytics window start keeps the current time of day, so the first bar is slightly low
- **Severity:** Low
- **Category:** bug
- **Area:** Frontend / analytics
- **Status:** Confirmed
- **Sections:** Frontend
- **Sources:** API-23
- **Size:** S
- **Where:** `app/dashboard/analytics/page.tsx:131-133`
- **Problem:** `windowStart.setDate(...)` keeps the time of day, so bookmarks created earlier that day on the first bucket day are excluded from `recent` and the chart; the first bar and the Growth stat are slightly low.
- **Root cause:** Missing midnight normalisation.
- **Fix (proposed):** `windowStart.setHours(0,0,0,0)`.
- **Risk of fix:** Visible: numbers in the first bucket and Growth change slightly.
- **Verify:** lint, tsc, build; ui-check analytics with a bookmark created that morning.
- **Decision:** Visible number change.

<a id="v-092"></a>
### V-092 | PDF export clips on narrow viewports, includes the button, and fails silently
- **Severity:** Low
- **Category:** bug
- **Area:** Frontend / analytics
- **Status:** Suspected
- **Sections:** Frontend
- **Sources:** API-24
- **Size:** S-M
- **Where:** `app/dashboard/analytics/page.tsx:43-68`
- **Problem:** The dashboard is captured as one image on one A4 page scaled to page width; the node includes the "Generate Report" button; on narrow viewports height exceeds 297 mm and the PDF clips; errors only reach `console.error`.
- **Root cause:** Single-image export, no error UI.
- **Fix (proposed):** Paginate or fit to page, hide the button with the `filter` option, show an error toast.
- **Risk of fix:** Visible: PDF layout changes.
- **Verify:** ui-check export at 1440 px and 390 px; open the PDF.
- **Decision:** Visible PDF change.

<a id="v-093"></a>
### V-093 | Analytics consistency: `priority === 3` magic number, archived counted, `COLORS` count, toast timer never cleared
- **Severity:** Low
- **Category:** consistency
- **Area:** Frontend / analytics and account
- **Status:** Confirmed
- **Sections:** Frontend, Code Quality
- **Sources:** API-30
- **Size:** S
- **Where:** `app/dashboard/analytics/page.tsx:101,233-235`; `components/AnalyticsChart.tsx`; `app/dashboard/account/page.tsx:58`
- **Problem:** `priority === 3` is a magic number; "Total Assets" includes archived bookmarks (`is_archived` ignored); `COLORS` has 4 entries for categories that are only `URL`/`Media`/`Media+URL`/`Uncategorized` (see V-069); the account `setTimeout` toast timer is never cleared.
- **Root cause:** Unspecified metrics.
- **Fix (proposed):** Shared constant, decide whether archived counts, clean the timer in an effect (see V-054).
- **Risk of fix:** Visible: totals change if archived are excluded.
- **Verify:** ui-check analytics with an archived bookmark.
- **Decision:** Product decision on counting archived.
- **Revised 25 Nov 2026 (gap review):** Checked against the schema. `priority === 3` does match the code's meaning: the add and edit forms label 3 "High Priority", and Auto maps `High`/`Critical` to 3. So the metric is right; only the magic number is an issue. Two caveats now known: legacy rows from before the `importance` → `priority` change may all hold the default 1, and `priority` has no CHECK (V-099). Analytics also mishandles a null `created_at` (V-099).

<a id="v-094"></a>
### V-094 | Date formatting duplicated
- **Severity:** Low
- **Category:** duplication
- **Area:** Frontend
- **Status:** Confirmed
- **Sections:** Code Quality
- **Sources:** CC-33
- **Size:** S
- **Where:** `app/dashboard/analytics/page.tsx:140,147` (identical options); `components/BookmarkCard.tsx:99`
- **Problem:** Same formatting options repeated in three places.
- **Root cause:** No shared helper.
- **Fix (proposed):** `lib/formatDate.ts`.
- **Risk of fix:** None if output is identical.
- **Verify:** lint, tsc, build; ui-check dates.

<a id="v-095"></a>
### V-095 | Bundle and code splitting not optimised: recharts statically imported, landing and dashboard are client-only
- **Severity:** Low
- **Category:** performance
- **Area:** Frontend / build
- **Status:** Confirmed (chunk sizes); impact Suspected
- **Sections:** Performance, Frontend, Dependencies
- **Sources:** none (report 04 sections 1 and 2)
- **Size:** M
- **Where:** `components/AnalyticsChart.tsx:15`; `app/dashboard/analytics/page.tsx`; `app/page.tsx:530`; `.next/static/chunks` (about 364 KB recharts chunk, 418 KB jspdf chunk lazy-loaded, 198 KB html2canvas chunk; three about 311 KB supabase chunks possibly stale from earlier builds)
- **Problem:** `recharts` (7.6 MB installed, about 364 KB chunk) is not dynamically imported by the analytics page; landing and dashboard pages are client components, so most JS ships on first load; `LandingFeatures` is statically imported (V-050). Turbopack's route table prints no First Load JS column, so exact per-route cost was not measured. `jspdf` and `html-to-image` are already lazy.
- **Root cause:** No code splitting beyond the PDF libraries.
- **Fix (proposed):** `next/dynamic` for `AnalyticsChart` and `LandingFeatures`; measure with a bundle analyzer (a new dev tool needs approval) or Lighthouse.
- **Risk of fix:** Visible: a brief placeholder before charts render.
- **Verify:** build chunk sizes before/after; Lighthouse; ui-check analytics.
- **Decision:** Visible loading placeholder; optional analyzer package.

### Gap-review findings (added 25 Nov 2026)

V-096 to V-104 come from the gap review. It checked the audit against every source file and against the live-schema facts in `DECISIONS.md` §2. They are not ordered by severity like the entries above. Source ID for all of them: none (gap review).

<a id="v-096"></a>
### V-096 | `complaints.user_id` FK has no `ON DELETE` rule: deleting any user who filed feedback fails outside the app
- **Severity:** Medium
- **Category:** data-integrity, reliability
- **Area:** Database / FK; account deletion
- **Status:** Confirmed (live schema: FK `complaints.user_id → auth.users(id)` with no `ON DELETE` clause, so `NO ACTION`)
- **Sections:** DB-Relationships, Backend, Supabase-Auth
- **Sources:** none (gap review, DECISIONS.md §3.1)
- **Size:** S
- **Where:** DB object `public.complaints` FK on `user_id`; `app/api/delete-account/route.ts:101-114` (deletes complaints before `deleteUser` at 131)
- **Problem:** `NO ACTION` makes any `delete from auth.users` fail with a foreign-key violation while the user still has a `complaints` row. The in-app path works only because `delete-account` deletes the user's complaints first (101) and only then calls `auth.admin.deleteUser` (131). Every other path fails: deletion from the Supabase dashboard (Authentication → Users → Delete), the Admin API from a script, or a future version of `delete-account` reordered as V-005 proposes ("delete the auth user first, let FKs cascade"). Scenario: a user files feedback, later emails the owner asking to be deleted, and the owner clicks Delete in the dashboard. The delete errors (and it would error anyway today because of V-006). There is also a small race in the in-app path: a complaint inserted from a second tab between line 101 and line 131 makes `deleteUser` fail after the bookmarks and media are already gone (V-005).
- **Root cause:** The FK was created without choosing a delete rule.
- **Fix (proposed):** Choose a rule. `ON DELETE CASCADE` deletes the feedback with the account, which matches the deletion email's wording. `ON DELETE SET NULL` keeps anonymised feedback (`user_email` must then be cleared too, or it still identifies the person). Migration sketch: `alter table public.complaints drop constraint <fk_name>, add constraint complaints_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade;`. Get the real constraint name from `pg_constraint` first. Then simplify `delete-account` (V-005).
- **Risk of fix:** CASCADE permanently deletes a deleted user's feedback (intended under the email's promise). There is no UI change. The owner runs it by hand.
- **Verify:** Read-only: `select conname, pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.complaints'::regclass and contype = 'f';` shows `ON DELETE CASCADE` (or `SET NULL`). Then delete a throwaway user who has one complaint from the dashboard (after V-006 is fixed), and confirm it succeeds and leaves no complaint row.
- **Decision:** DB change and a data-retention choice (cascade or set null).
- **Owner action:** Choose CASCADE or SET NULL, then run the migration in the SQL editor.

<a id="v-097"></a>
### V-097 | `bookmarks.user_id` has no FK, is nullable and has no default: no cascade, orphans possible, ownership set by the client
- **Severity:** Medium
- **Category:** data-integrity, security
- **Area:** Database / `public.bookmarks`
- **Status:** Confirmed (live schema: `user_id uuid NULL`, no FK, no default listed). Whether the INSERT policy checks `auth.uid() = user_id`: Suspected (RLS on `bookmarks` still unknown)
- **Sections:** DB-Relationships, DB-Tables, RLS, Security
- **Sources:** none (gap review, DECISIONS.md §3.2)
- **Size:** M
- **Where:** DB object `public.bookmarks.user_id`; client insert `components/BookmarkContainer.tsx:350-362` (sends `user_id: user.id`); `app/api/delete-account/route.ts:74-77,116-119`
- **Problem:** (1) Without an FK, deleting an auth user never removes their bookmarks. Once V-006 is fixed and admin deletion starts working, every dashboard deletion leaves the user's rows behind (titles, URLs, notes) and their public media files. The deletion email still says "All your bookmarks, files, and personal data have been removed" (V-020). (2) Because the column is nullable, rows with no owner can exist (inserted by the service role, the dashboard or a bad import). RLS hides them from every user and `delete-account` never matches them, so they live forever. (3) There is no `default auth.uid()`, so ownership comes from the browser. If the INSERT policy lacks `with check (auth.uid() = user_id)`, a signed-in user can plant a row in another user's vault. Combined with V-037 (the overlay iframes the raw `url`, so a `javascript:` value runs script), that turns self-XSS into stored cross-user XSS.
- **Root cause:** The table was created in the dashboard without an FK, NOT NULL or default on the owner column.
- **Fix (proposed):** Do this after a read-only data check (orphans and nulls, see Verify). Delete or reassign the orphans. Then: `alter table public.bookmarks alter column user_id set default auth.uid(), alter column user_id set not null, add constraint bookmarks_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade;`. Confirm the INSERT and UPDATE policies have `with check ((select auth.uid()) = user_id)`. Storage objects still need their own cleanup (V-020, V-005).
- **Risk of fix:** `SET NOT NULL` and the FK fail if orphan rows exist, so clean them first. CASCADE changes what an admin deletion destroys (intended). Run it as a migration by hand.
- **Verify:** Read-only: `select count(*) filter (where user_id is null) as null_owner, count(*) filter (where user_id is not null and not exists (select 1 from auth.users u where u.id = b.user_id)) as orphaned from public.bookmarks b;` After the migration: `pg_get_constraintdef` shows `ON DELETE CASCADE`, and a second test user cannot insert a row with the first user's `user_id` (expect an RLS error).
- **Decision:** DB change; orphan rows need a delete-or-keep ruling.
- **Owner action:** Run the read-only count, decide on the orphans, then run the migration.

<a id="v-098"></a>
### V-098 | Webhook secret and URL sit in the trigger function body, readable by anyone with database or dashboard access
- **Severity:** Medium
- **Category:** security (secrets)
- **Area:** Database / function `public.notify_vaultix_account_deleted`
- **Status:** Confirmed (DECISIONS.md §2: the live body contains the secret and the old host `vault-ix-ten.vercel.app`)
- **Sections:** Security, DB-Objects, Backend
- **Sources:** none (gap review, DECISIONS.md §3.5, D1, D2)
- **Size:** S-M
- **Where:** DB object `public.notify_vaultix_account_deleted` (`pg_proc.prosrc`); repo copy `supabase/migrations/20260401_send_deleted_account_email.sql:23-28`
- **Problem:** V-001 deals with the public git copy. This entry is about the live copy. Function bodies are stored in plain text in `pg_proc`, which every database role can read. Anyone with SQL editor, dashboard or `postgres`-role access sees the secret (the `schema-export.sql` header even warns about it). The secret also leaks wherever the definition is copied: Supabase SQL editor history and saved snippets, `pg_dump` backups, the Table/Function editor UI. V-001's original fix ("re-create the function with the new value") would put the rotated secret straight back into `prosrc`, which breaks D1. The URL is a literal too, so the planned domain change needs a function edit, which breaks D2.
- **Root cause:** Configuration stored as literals in code instead of in a secret store.
- **Fix (proposed):** Store both values in Supabase Vault and read them at run time. In the function: `select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'vaultix_account_deleted_webhook_secret';` (same for `..._webhook_url`); return early with `raise warning` if either is null; call `net.http_post(url := v_url, headers := jsonb_build_object('Content-Type','application/json','x-vaultix-webhook-secret', v_secret), body := ...)` inside a `begin ... exception when others then raise warning ... end` block (V-006). Ship it as a new migration with no literals. To keep the value out of SQL history, the owner creates the two secrets in the dashboard Vault UI (Project Settings → Vault, or Integrations → Vault), not with `vault.create_secret('...')` in the SQL editor. Then the owner rotates `ACCOUNT_DELETE_WEBHOOK_SECRET` in Vercel to the same new value.
- **Risk of fix:** No UI change. Mail stops between the Vercel rotation and the Vault update, so do them back to back. If the `supabase_vault` extension is not enabled, enable it first (it is not in the DECISIONS extension list; check below).
- **Verify:** Read-only and never shows the secret: `select prosrc like '%vault.decrypted_secrets%' as reads_vault, prosrc like '%vercel.app%' as has_literal_host from pg_proc where proname = 'notify_vaultix_account_deleted';` should return `true, false`. Also `select name from vault.secrets where name like 'vaultix_%';` (names only). End to end: delete a throwaway user in the dashboard, then check `select status_code from net._http_response order by created desc limit 5;` (pg_net keeps responses for about 6 h).
- **Decision:** Secret handling (D1, D2 already rule on this). Needs the owner's hands.
- **Owner action:** Confirm `supabase_vault` is enabled, create the two Vault secrets in the UI, run the new function migration, rotate the Vercel env var.

<a id="v-099"></a>
### V-099 | `bookmarks` column contract is loose: nullable `created_at`, unchecked `priority`, a `'General'` default the app never writes, blank titles allowed
- **Severity:** Low
- **Category:** data-integrity, bug (edge cases)
- **Area:** Database / `public.bookmarks`; analytics and categories pages
- **Status:** Confirmed (live schema); whether `created_at` has a default and which legacy values are stored: Suspected (needs the data SQL below)
- **Sections:** DB-Tables, Frontend
- **Sources:** none (gap review)
- **Size:** S-M
- **Where:** DB columns `bookmarks.created_at`, `priority`, `category`, `title`; `app/dashboard/analytics/page.tsx:105-110,133,145`; `components/BookmarkContainer.tsx:286,315,357,459,557,570-571,757`; `lib/ixEngine.ts:3`; `complaints.created_at` default
- **Problem:**
  - **`created_at` is nullable.** The app never sends it, so it depends on a DB default that the facts do not show. In analytics, `new Date(null)` is 1 Jan 1970. One null row makes `oldestCreatedAt` 1970, so `daysSinceFirst` jumps past 180 and the page switches to "Last 12 months" for that user. The container sorts null rows as time 0, and the card shows no date.
  - **`priority` has no CHECK.** `importance_check` was dropped with `importance`, and no `priority` check replaced it, so 0, 7 or NULL are accepted. The stars UI assumes 1 to 3, and Priority view hides rows with NULL (`(b.priority ?? 0) >= 1`, line 557). The column default 1 never applies to app inserts, because the code always writes 1, 2 or 3. The code's meaning is consistent: Auto maps `High`/`Critical` to 3 and `Medium` to 2, and `analytics priority === 3` counts "High". But legacy rows that existed when `priority` was added took the default 1 whatever their old `importance`, unless a data migration mapped them.
  - **`category` default `'General'` is never written by the app.** The app always writes `URL`, `Media` or `Media+URL`. `'General'` is only `ixEngine`'s discarded default. Legacy rows may still hold `General`, `Development`, `Learning` and so on. The Categories page offers only `URL` and `Media` buttons (line 757), so once a filter is clicked those rows can never be shown again (V-032). The card treats them as non-media even when `media_url` is set (`BookmarkCard.tsx:40`, V-010). Any edit silently rewrites them to `URL` or `Media` (line 459).
  - **`title` is NOT NULL but empty or blank is allowed.** Create checks only `!title`, so `"   "` passes. Edit has no check (V-034).
  - **`complaints.created_at` default `timezone('utc', now())`.** That is a `timestamp` (without time zone) cast back to `timestamptz` using the session TimeZone. It is correct only while the database TimeZone is UTC. `now()` is the correct default.
- **Root cause:** Constraints and defaults were never revisited after the `importance` → `priority` and category-meaning changes.
- **Fix (proposed):** Run the data SQL in Verify first. Then one migration: `alter column created_at set default now()`, backfill nulls (from `updated_at`, or `now()`), `set not null`. Add `check (priority between 1 and 3)` and `set not null` after a backfill. Either drop the `category` default or set it to `'URL'`, and remap legacy values. Add `check (length(btrim(title)) > 0)`. Set `complaints.created_at` default to `now()`. In code, analytics should skip rows with a null `created_at`, and create and edit should trim the title (V-034).
- **Risk of fix:** Remapping legacy categories changes what the analytics pie and the Categories page show (it is a bug fix). The CHECK fails if bad rows exist, so backfill first.
- **Verify:** Read-only: `select column_name, column_default, is_nullable from information_schema.columns where table_schema = 'public' and table_name = 'bookmarks' order by ordinal_position;` `select category, count(*) from public.bookmarks group by 1 order by 2 desc;` `select priority, count(*) from public.bookmarks group by 1 order by 1;` `select count(*) filter (where created_at is null) as null_created, count(*) filter (where btrim(title) = '') as blank_title from public.bookmarks;`
- **Decision:** DB change; legacy category mapping is a product call.
- **Owner action:** Run the read-only SQL, approve the mapping, run the migration.

<a id="v-100"></a>
### V-100 | `bookmarks.visit_count` is a dead column
- **Severity:** Low
- **Category:** dead schema
- **Area:** Database / `public.bookmarks`
- **Status:** Confirmed (live schema has it; `git grep visit_count` finds no code reference)
- **Sections:** DB-Tables, Code Quality
- **Sources:** none (gap review, DECISIONS.md §3.4)
- **Size:** S
- **Where:** DB column `bookmarks.visit_count int4 default 0`; `types/bookmark.ts` (not declared); `components/BookmarkContainer.tsx:231` (`select("*")` still downloads it)
- **Problem:** The column is never written or read. It looks like a "most visited" feature that was never built, and every `select("*")` still downloads it. `types/bookmark.ts` does not declare it, so the type and the table disagree (V-068).
- **Root cause:** An abandoned feature column.
- **Fix (proposed):** Drop it (`alter table public.bookmarks drop column visit_count;`) after confirming it holds only zeros. The other option, building visit tracking, is a feature and out of scope for the cleanup.
- **Risk of fix:** Destructive DDL needs explicit owner confirmation (rules file). Nothing in the app reads it.
- **Verify:** Read-only: `select count(*) filter (where coalesce(visit_count, 0) <> 0) from public.bookmarks;` returns 0. After the drop, `git grep visit_count` is still empty and build passes.
- **Decision:** Destructive DB change.
- **Owner action:** Confirm the drop and run it.

<a id="v-101"></a>
### V-101 | `update_updated_at` trigger function has a mutable `search_path`; `updated_at` is maintained but never read
- **Severity:** Low
- **Category:** security hardening, dead data
- **Area:** Database / function `public.update_updated_at`, trigger `update_bookmarks_updated_at`
- **Status:** Confirmed (Supabase advisor `function_search_path_mutable`; the code never reads `updated_at`)
- **Sections:** DB-Objects, Security
- **Sources:** none (gap review)
- **Size:** S
- **Where:** DB objects `public.update_updated_at()` (SECURITY INVOKER, no `search_path`), trigger `update_bookmarks_updated_at`; `types/bookmark.ts:21`
- **Problem:** A function without a pinned `search_path` resolves unqualified names using the caller's path. It is INVOKER and only calls `now()`, so the practical risk is small. It is still the advisor warning the owner sees, and it would matter if the body ever grows. The trigger keeps `updated_at` current, but no screen, sort or sync uses it. It is the right column for V-099's `created_at` backfill and for a later "recently edited" sort.
- **Root cause:** Created from a snippet without `set search_path`.
- **Fix (proposed):** `alter function public.update_updated_at() set search_path = '';` (`now()` lives in `pg_catalog`, which is always searched). Keep `updated_at`. Make it non-optional in the type (V-068).
- **Risk of fix:** None if the body only uses `pg_catalog` functions. Check the body first.
- **Verify:** Read-only: `select proconfig, prosrc from pg_proc where proname = 'update_updated_at';` (safe: this body holds no secret). After the change, the advisor warning is gone and editing a bookmark still bumps `updated_at`.
- **Decision:** DB change.
- **Owner action:** Run the `alter function`.

<a id="v-102"></a>
### V-102 | Realtime handlers accept every payload row: with `bookmarks` in `supabase_realtime`, RLS SELECT is the only thing keeping other users' rows off screen
- **Severity:** Medium
- **Category:** security (defence in depth), performance
- **Area:** Frontend / `BookmarkContainer` and analytics Realtime subscriptions
- **Status:** Confirmed (code; `bookmarks` is in the publication per DECISIONS.md §2). Actual cross-user exposure: Suspected (depends on the unknown SELECT policy)
- **Sections:** RLS, Security, Frontend, Performance
- **Sources:** none (gap review; extends V-074 and V-039)
- **Size:** S
- **Where:** `components/BookmarkContainer.tsx:151-195` (INSERT branch prepends `newRecord` at 182, UPDATE branch at 185-187); `app/dashboard/analytics/page.tsx:182-192`
- **Problem:** Both channels subscribe to `event: "*"` on all of `public.bookmarks` with no `filter`. The container's INSERT branch adds any row it receives without comparing `newRecord.user_id` to the signed-in user. Realtime applies the subscriber's RLS SELECT policy to INSERT and UPDATE events. So if that policy is missing, disabled or too broad, every open dashboard shows other users' new bookmarks live (title, URL, notes, public media URL), on top of the REST exposure in V-039. DELETE events are never RLS-filtered (Supabase documents this), so every client receives every user's deleted ids. Every delete by any user on the platform triggers a full analytics refetch for every user with Analytics open (V-042 multiplied by the number of users).
- **Root cause:** The subscription relies on server-side filtering it never verified.
- **Fix (proposed):** Add `filter: "user_id=eq." + user.id` to both channels. This filters INSERT and UPDATE; DELETE cannot be filtered, so ignore ids that are not in the list. Guard the INSERT and UPDATE branches with `if (payload.new.user_id !== user.id) return`. Debounce the analytics refetch. Remove the payload logs (V-074). Keep the publication; once V-097 lands, consider replica identity only if the old row is needed.
- **Risk of fix:** None visible for honest data. Same-user multi-tab sync keeps working.
- **Verify:** lint, tsc, build. With two accounts in two browsers (owner runs the dev server), a bookmark added by account B never appears in A's list, and A's console shows no payload. SQL: `select * from pg_publication_tables where pubname = 'supabase_realtime';`
- **Decision:** None needed for the code part (no visible change).

<a id="v-103"></a>
### V-103 | Indexes unverified: the main queries want `bookmarks (user_id, created_at desc)` and the complaints FK has no index
- **Severity:** Low
- **Category:** performance (database)
- **Area:** Database / indexes, RLS policy form
- **Status:** Suspected (index list still unknown)
- **Sections:** DB-Indexes, Performance
- **Sources:** none (gap review; extends V-031 and V-042)
- **Size:** S
- **Where:** `components/BookmarkContainer.tsx:229-232` (RLS `user_id` filter plus `order by created_at desc`); `app/dashboard/analytics/page.tsx:87-90`; `app/api/delete-account/route.ts:74-77,101-104,116-119`; FK `complaints.user_id`
- **Problem:** Postgres creates no index for an FK or for an RLS predicate. Without `bookmarks (user_id, created_at desc)`, every dashboard load is a sequential scan plus sort of the whole table, filtered by RLS row by row. Without an index on `complaints.user_id`, each `auth.users` delete scans `complaints` for the `NO ACTION` check. At today's size (free plan) the cost is small, but it grows linearly with all users' data, not with one user's. If the bookmarks policies are written `auth.uid() = user_id` instead of `(select auth.uid()) = user_id`, `auth.uid()` is evaluated per row (Supabase advisor `auth_rls_initplan`).
- **Root cause:** The schema was created in the dashboard; indexes were never designed.
- **Fix (proposed):** `create index if not exists bookmarks_user_id_created_at_idx on public.bookmarks (user_id, created_at desc);` and `create index if not exists complaints_user_id_idx on public.complaints (user_id);`. Rewrite policies to the `(select auth.uid())` form when V-039 is settled.
- **Risk of fix:** None visible. Index creation is quick at this size.
- **Verify:** Read-only: `select tablename, indexname, indexdef from pg_indexes where schemaname = 'public' and tablename in ('bookmarks','complaints');` After: `explain select * from public.bookmarks where user_id = '<uuid>' order by created_at desc;` uses the index.
- **Decision:** DB change.
- **Owner action:** Run the index SQL if the read-only check shows none.

<a id="v-104"></a>
### V-104 | Supabase Auth Site URL and redirect allow-list not reviewed (old host, possible wildcard, domain change)
- **Severity:** Low (was Medium; revised after owner screenshot)
- **Category:** security (auth configuration)
- **Area:** Supabase Auth settings (dashboard → Authentication → URL Configuration)
- **Status:** Suspected (configuration not visible from code)
- **Sections:** Supabase-Auth, Security
- **Sources:** none (gap review)
- **Size:** S
- **Where:** `lib/authSession.ts:156-160`; callers `app/auth/page.tsx:40,119`, `app/page.tsx:289` (all pass `${window.location.origin}/...`)
- **Problem:** The code passes `redirectTo` from `window.location.origin`, so the code itself has no open redirect. Supabase then checks that value against the project's redirect allow-list, and that list is the real control. Three things are unknown. (1) Does the list still contain the old host `vault-ix-ten.vercel.app`, and is `vaultix-sk.vercel.app` (the live domain, D2) in it? If not, sign-in falls back to the Site URL, which may be the old host. (2) Does it use a broad wildcard such as `https://*.vercel.app/**`? With the current implicit flow (V-024), tokens are returned in the URL fragment. So an attacker can send a victim a Supabase `/authorize` link with `redirect_to` set to their own `*.vercel.app` app and collect the victim's access and refresh tokens. (3) The planned domain change (D2) must update this list, or sign-in breaks on the new domain.
- **Root cause:** Auth configuration lives only in the dashboard and is not recorded in the repo.
- **Fix (proposed):** Set Site URL to the live domain. Limit the allow-list to exact production paths (`https://vaultix-sk.vercel.app/**`), `http://localhost:3000/**` for development, and, if needed, a project-scoped preview pattern (`https://vaultix-*-<team>.vercel.app/**`), never `*.vercel.app`. Remove the old host once it is retired. Record the settings in `supabase/README.md`. PKCE (D4, V-024) reduces the token-theft impact.
- **Risk of fix:** Too narrow a list breaks sign-in on preview deployments. Test on a preview first.
- **Verify:** The owner screenshots Authentication → URL Configuration. Sign-in works on the live domain and on localhost. A crafted `redirect_to=https://example.vercel.app` falls back to the Site URL.
- **Decision:** Auth configuration change.
- **Owner action:** Review and tighten the URL configuration, and share what it contained.
- **Revised 25 Nov 2026 (owner screenshot):** Checked. Severity drops to **Low**. Site URL = `https://vaultix-sk.vercel.app`. The redirect allow-list has exactly 4 exact URLs and **no wildcard**:
  - `https://vaultix-sk.vercel.app/dashboard`
  - `https://vaultix-sk.vercel.app/auth?profile=1`
  - `http://localhost:3000/dashboard`
  - `http://localhost:3000/auth?profile=1`

  The old host `vault-ix-ten` is not listed. Remaining items:
  1. The `localhost` entries in the production project are low risk, because an attacker would have to control the victim's own machine. Move them to a separate dev project, or accept them.
  2. **The PKCE switch (V-024) needs the callback path added to this list**, or sign-in breaks. Exact URLs mean any new redirect path must be added here first.
  3. The domain change (D2) must update the Site URL and this list together.

## 7. Appendix: source ID to consolidated ID

Coverage check: 144 source IDs (LA 34, DB 42, API 30, OOS 3, CC 35), 144 mapped, each to exactly one consolidated entry. Entries with no source ID: V-058, V-059, V-069, V-095, and the gap-review entries V-096 to V-104.

| Source ID | Consolidated ID |
|---|---|
| LA-01 | V-007 |
| LA-02 | V-012 |
| LA-03 | V-026 |
| LA-04 | V-025 |
| LA-05 | V-023 |
| LA-06 | V-024 |
| LA-07 | V-029 |
| LA-08 | V-047 |
| LA-09 | V-048 |
| LA-10 | V-049 |
| LA-11 | V-060 |
| LA-12 | V-050 |
| LA-13 | V-012 |
| LA-14 | V-045 |
| LA-15 | V-046 |
| LA-16 | V-027 |
| LA-17 | V-057 |
| LA-18 | V-051 |
| LA-19 | V-045 |
| LA-20 | V-081 |
| LA-21 | V-082 |
| LA-22 | V-062 |
| LA-23 | V-083 |
| LA-24 | V-084 |
| LA-25 | V-013 |
| LA-26 | V-085 |
| LA-27 | V-067 |
| LA-28 | V-086 |
| LA-29 | V-087 |
| LA-30 | V-053 |
| LA-31 | V-088 |
| LA-32 | V-089 |
| LA-33 | V-048 |
| LA-34 | V-090 |
| DB-01 | V-008 |
| DB-02 | V-009 |
| DB-03 | V-009 |
| DB-04 | V-010 |
| DB-05 | V-011 |
| DB-06 | V-009 |
| DB-07 | V-030 |
| DB-08 | V-031 |
| DB-09 | V-032 |
| DB-10 | V-033 |
| DB-11 | V-034 |
| DB-12 | V-035 |
| DB-13 | V-036 |
| DB-14 | V-037 |
| DB-15 | V-010 |
| DB-16 | V-038 |
| DB-17 | V-010 |
| DB-18 | V-039 |
| DB-19 | V-040 |
| DB-20 | V-022 |
| DB-21 | V-043 |
| DB-22 | V-044 |
| DB-23 | V-041 |
| DB-24 | V-070 |
| DB-25 | V-056 |
| DB-26 | V-071 |
| DB-27 | V-072 |
| DB-28 | V-073 |
| DB-29 | V-061 |
| DB-30 | V-052 |
| DB-31 | V-074 |
| DB-32 | V-040 |
| DB-33 | V-055 |
| DB-34 | V-080 |
| DB-35 | V-057 |
| DB-36 | V-075 |
| DB-37 | V-076 |
| DB-38 | V-077 |
| DB-39 | V-054 |
| DB-40 | V-078 |
| DB-41 | V-079 |
| DB-42 | V-068 |
| API-01 | V-002 |
| API-02 | V-001 |
| API-03 | V-004 |
| API-04 | V-005 |
| API-05 | V-006 |
| API-06 | V-006 |
| API-07 | V-063 |
| API-08 | V-013 |
| API-09 | V-014 |
| API-10 | V-016 |
| API-11 | V-016 |
| API-12 | V-005 |
| API-13 | V-015 |
| API-14 | V-017 |
| API-15 | V-018 |
| API-16 | V-028 |
| API-17 | V-042 |
| API-18 | V-021 |
| API-19 | V-019 |
| API-20 | V-020 |
| API-21 | V-022 |
| API-22 | V-063 |
| API-23 | V-091 |
| API-24 | V-092 |
| API-25 | V-061 |
| API-26 | V-067 |
| API-27 | V-053 |
| API-28 | V-065 |
| API-29 | V-064 |
| API-30 | V-093 |
| OOS-01 | V-009 |
| OOS-02 | V-035 |
| OOS-03 | V-074 |
| CC-01 | V-001 |
| CC-02 | V-002 |
| CC-03 | V-003 |
| CC-04 | V-007 |
| CC-05 | V-009 |
| CC-06 | V-011 |
| CC-07 | V-051 |
| CC-08 | V-036 |
| CC-09 | V-053 |
| CC-10 | V-021 |
| CC-11 | V-056 |
| CC-12 | V-049 |
| CC-13 | V-047 |
| CC-14 | V-048 |
| CC-15 | V-027 |
| CC-16 | V-055 |
| CC-17 | V-054 |
| CC-18 | V-052 |
| CC-19 | V-005 |
| CC-20 | V-060 |
| CC-21 | V-062 |
| CC-22 | V-041 |
| CC-23 | V-057 |
| CC-24 | V-074 |
| CC-25 | V-087 |
| CC-26 | V-087 |
| CC-27 | V-066 |
| CC-28 | V-013 |
| CC-29 | V-063 |
| CC-30 | V-067 |
| CC-31 | V-088 |
| CC-32 | V-004 |
| CC-33 | V-094 |
| CC-34 | V-050 |
| CC-35 | V-012 |

