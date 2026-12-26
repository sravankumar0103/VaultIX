# Audit 02: Dashboard and bookmarks slice

Scope: `components/BookmarkContainer.tsx`, `BookmarkCard.tsx`, `CategoryFilter.tsx`, `SearchBar.tsx`, `ImportanceBadge.tsx`, `Toast.tsx`, `Sidebar.tsx`, `MobileSidebar.tsx`, `MobileHeader.tsx`, `app/dashboard/layout.tsx`, `app/dashboard/{page,archived,categories,priority}`, `lib/ixEngine.ts`, `types/bookmark.ts`. Also read for context: `lib/authSession.ts`, `lib/supabaseClient.ts`, `app/ThemeContext.tsx`, `lib/themePreferences.ts`, `LoadingLogo.tsx`, plus the two other `bookmarks` callers (`app/api/delete-account/route.ts`, `app/dashboard/analytics/page.tsx`).

Read-only audit, nothing was run. Limits: `docs/superpowers/audit/schema.json` does not exist (only `schema-export.sql`), so the real DB schema, RLS policies, Storage policies and the Realtime publication could not be checked. Anything that depends on them is marked **Suspected**. "Confirmed" means proven by the code itself, not by running the app.

---

## 1. How it works

### 1.1 Files at a glance

| File | Lines | Purpose |
|---|---|---|
| `components/BookmarkContainer.tsx` | 1025 | Client component. Owns all bookmark state and every Supabase call for bookmarks and the `media` bucket. Also renders header, search, sort/view menus, priority and category sub-filters, the list, the add/edit modal, the delete modal and the toast. |
| `components/BookmarkCard.tsx` | 651 | Presentational card with 4 layouts (`cards`, `list`, `headlines`, `moodboard`). Resolves thumbnails, favicon, link target, media type, and a full-screen "theatre" overlay for PDFs and video. No Supabase calls. |
| `components/CategoryFilter.tsx`, `SearchBar.tsx` | 0 bytes | Empty files. Not imported anywhere (grep checked). |
| `components/ImportanceBadge.tsx` | 21 | Badge for `"Critical" \| "High" \| "Medium" \| "Low" \| "Vaulted"`. Not imported anywhere. |
| `components/Toast.tsx` | 47 | Fixed top-right toast, own 3 s auto-dismiss timer plus close button. |
| `components/Sidebar.tsx` | 168 | Desktop nav (5 links, Account, Logout, collapse toggle). Logout calls `signOutGracefully()`, `clearSessionThemeOverride()`, then `window.location.href = "/"`. |
| `components/MobileSidebar.tsx` | 136 | Same nav and logout as a slide-in drawer (`AnimatePresence`). |
| `components/MobileHeader.tsx` | 27 | Sticky mobile header with logo and menu button. |
| `app/dashboard/layout.tsx` | 196 | Shell plus `SessionBootstrap` (auth guard, theme sync, welcome email). |
| `app/dashboard/page.tsx`, `archived/page.tsx`, `categories/page.tsx`, `priority/page.tsx` | 5-7 each | Each renders `<BookmarkContainer mode="all" \| "archived" \| "categories" \| "priority" />`. |
| `lib/ixEngine.ts` | 52 | `runIX(url, title)` returns `{ domain, category, importance, tags }`. |
| `types/bookmark.ts` | 22 | `Bookmark` interface and `ImportanceLevel = 1 \| 2 \| 3` (unused). |

### 1.2 BookmarkContainer

**Props:** `mode?: string` (default `"all"`; actual values `all | archived | categories | priority`).

**State (lines 44-98):** `bookmarks`, `user`, `isLoading`; add form (`title`, `url`, `description`, `mediaFile`, `manualPriority`); edit form (`editingBookmark`, `editTitle`, `editUrl`, `editDescription`, `editPriority`); `search`, `priorityFilter`, `categoryFilter`; `viewMode`, `sortBy`, `isViewOpen`, `isSortOpen`; `isAddOpen`, `deleteTarget`, `toast`. Refs: `toastTimerRef`, `viewRef`, `sortRef`. **Note:** the add form and the edit form share ONE `mediaFile` state.

**Effects:**
1. L103-141 (`[router, setTheme]`): `supabase.auth.getUser()`. On error: `recoverFromAuthError`; if the account was deleted, `router.replace("/")`. On success: `setUser`, then reads `user_metadata.theme_preference` (writes `localStorage["vaultix-default-theme"]`, calls `setTheme` unless a session override exists), `view_preference`, `sort_preference`.
2. L146-200 (`[user]`): `fetchBookmarks()` and a Realtime channel `"bookmarks-realtime"` on `postgres_changes` `event:"*"`, `schema:"public"`, `table:"bookmarks"`, no filter. INSERT: skip if id exists, else replace an `opt-` item with the same title and url, else prepend. UPDATE: replace by id with `payload.new`. DELETE: filter out `payload.old.id`. Cleanup: `supabase.removeChannel`.
3. L203-210 (`[user]`): reads `localStorage["vaultix-view-mode"]`; `"grid"` maps to `cards`; otherwise applies it only if the user has no `view_preference` metadata.
4. L245-259: global `document` `click` listener closes the view and sort menus.
5. L261-266 (`[user]`): same pattern for `localStorage["vaultix-sort-mode"]`.

**Supabase calls (all in this file):**

| # | Call | Where | Details |
|---|---|---|---|
| 1 | `auth.getUser()` | L106 | Network call on every mount. |
| 2 | `from("bookmarks").select("*").order("created_at", {ascending:false})` | L229-232 | No `user_id` filter, no `.range()`/`.limit()` (RLS is the only scoping). Default PostgREST cap applies. |
| 3 | `channel("bookmarks-realtime").on("postgres_changes", ...)` | L151-195 | Table-wide, unfiltered. |
| 4 | `auth.updateUser({data:{view_preference}})` | L217 | On every view change. Returned `error` is ignored. |
| 5 | `auth.updateUser({data:{sort_preference}})` | L273 | Same. |
| 6 | `storage.from("media").upload(fileName, mediaFile)` | L343, L509 | Flat path `${slug}-${rand4}.${ext}`. No options (no contentType, no upsert). |
| 7 | `storage.from("media").getPublicUrl(fileName)` | L346, L512 | Public URL stored in `media_url`. |
| 8 | `from("bookmarks").insert([{title,url,description,user_id,domain,category,media_url,priority,tags}]).select().single()` | L350-362 | Returns the full row. |
| 9 | `storage.from("media").remove([filePath])` | L393 (delete, not awaited), L499 (edit, awaited) | Path derived from `media_url` via the `/storage/v1/object/public/media/` prefix. |
| 10 | `from("bookmarks").delete().eq("id", id)` | L397 | |
| 11 | `from("bookmarks").update({is_archived:true\|false}).eq("id", id)` | L426, L442 | |
| 12 | `from("bookmarks").update({title,url,description,domain,category,priority,tags,media_url}).eq("id", id)` | L516-522 | |

**Lifecycle, step by step**

- **Load:** mount, then `getUser` (1), then `setUser`, which triggers the fetch effect: `fetchBookmarks` (2) shows `isLoading`, loads ALL rows, sets state. A Realtime channel then keeps state in sync. There is NO per-mode query. `archived`, `priority` and `categories` are all client-side filters over the same full list (L541-568), which is refetched every time the route changes (each route mounts a new container).
- **Create (L285-376):** guard `title && (url || mediaFile) && user`. The form resets and the modal closes immediately. An optimistic `opt-<Date.now()>` bookmark is added (`media_url` is a blob URL from `URL.createObjectURL`). `runIX(url, title)` provides `domain` and `tags`. Category is set to `"Media+URL"`, `"Media"` or `"URL"` by `mediaFile`/`url` presence, NOT by `ix.category`. Priority: `"Auto"` maps `ix.importance` (Critical/High to 3, Medium to 2, else 1), otherwise `Number(manualPriority)`. Then: upload the file to `media` (6), get the public URL (7), insert the row (8), replace the optimistic row with the returned row, toast. On any error: remove the optimistic row, toast "Failed to create bookmark". The uploaded file is never removed on failure.
- **Edit (L452-536):** modal opened via `onEdit`, which copies fields into `edit*` state. On save: `runIX(editUrl, editTitle)` recomputes `domain`, `tags`, `priority` (Auto) and `category`. `isMedia = !!mediaFile || !!editingBookmark.media_url`. Optimistic merge (`media_url` NOT included). If `mediaFile`: remove the old object (awaited, 9), upload the new one (6), public URL (7). Then update the row (12). Error: toast and restore `originalBookmark` in state. Success: `setMediaFile(null)`, toast. Media can be replaced but never removed.
- **Delete (L379-418):** the card opens a confirmation modal (`requestDeleteBookmark`), then `deleteBookmark(id)`: optimistic removal. `performDelete` first fires `storage.remove` (not awaited, result ignored) if `media_url` has the prefix, then deletes the row (10). On error: toast, re-add the row, `fetchBookmarks()`.
- **Archive / unarchive (L420-450):** optimistic flag flip, then update (11). On error: toast and `fetchBookmarks()` (full refetch). There is no `try/catch`. Archive and unarchive are in-place `is_archived` toggles; the `archived` mode shows `is_archived === true`, every other mode hides archived rows.
- **Priority:** stored as `priority` (number 1-3). Set at create/edit via the select (`Auto` or 1-3). The `priority` page shows `priority >= 1` and not archived (that is every normally created row) with an optional exact-star filter (L553-558). `all` mode applies the star filter only when `priorityFilter !== "All"`, but the filter UI is rendered only in `priority` mode.
- **Categories:** the `categories` page shows buttons `URL` and `Media` only (L757-768), filtering on `b.category === categoryFilter`. See DB-09.
- **Search / filter / sort (L541-582):** all client-side, recomputed on every render. Search is a case-insensitive substring over `title`, `domain`, `category`, `tags` (NOT `description`, NOT `url`). Sort: date asc/desc, name asc/desc. Preferences persist to localStorage and to `auth.users.user_metadata`.
- **View types:** `viewMode` selects the grid class (L805-813) and is passed to `BookmarkCard` as `viewType`.
- **Thumbnails (BookmarkCard):** `effectiveMediaUrl = media_url || videoThumb`. If set, `<img src>` is rendered (L371, L476, L581). On `onError`: YouTube fallback quality, else `imgError = true`. Then `mediaType === "video"` renders `<video src="…#t=0.1">` (`VideoPreview`), `"pdf"` renders a scaled-down `<iframe src="…#toolbar=0…">` (`PdfPreview`), else a static `MediaPlaceholder`. `mediaType` is derived only from keywords in url/title/category (L59-70), see DB-04. Click handling (L346-356): non-generic media or a direct `.mp4` URL opens the theatre overlay (PDF iframe or `<video controls autoPlay>`), otherwise `window.open(cardLink)`.
- **Link target (L91-95):** both url and media: the URL; media only: `media_url`; url only: url with `https://` prepended unless it starts with `http`.
- **Preferences and theme:** also applied here (see DB-35).

### 1.3 Dashboard layout: auth guard and session handling

- `layout.tsx` is a client component. Until `useTheme().isHydrated` it renders `<LoadingLogo>`. After that it renders `SessionBootstrap` (no UI), `MobileHeader`, `MobileSidebar`, a `hidden lg:block` desktop `Sidebar`, and `<main>{children}</main>`. **Children render immediately** without waiting for the session check.
- `SessionBootstrap` effect (after hydration) subscribes via `supabase.auth.onAuthStateChange` and acts ONLY on `INITIAL_SESSION`: no session leads to `router.replace("/")`. Otherwise `supabase.auth.getUser()` (server validation). On error or no user: `recoverFromAuthError`; if the account was deleted go to `/`; if not recovered `clearLocalAuthSession()`; always `clearReturningUser()` then `router.replace("/")`. On success: `markReturningUser`, `syncThemeFromAccount(validated theme_preference)`, then `runWelcome(session)`.
- `runWelcome`: dedupe via `sessionStorage` keys `vaultix_welcome_checked_<uid>` / `_pending_<uid>` plus a module-level `Set`. `POST /api/auth/welcome` with a Bearer token. On 401 it refreshes the session and retries once, then reschedules itself up to 2 more times (`1200*(attempt+1)` ms). Sets the "checked" key on success.
- There is no `middleware.ts`/`proxy.ts` (checked at repo root), so the guard is purely client-side. Data safety rests entirely on RLS.
- Other auth events (`SIGNED_OUT`, `TOKEN_REFRESHED`, `USER_UPDATED`) are ignored. Logout is only in Sidebar/MobileSidebar via `signOutGracefully`, followed by a hard navigation.

### 1.4 Sidebar / MobileSidebar / MobileHeader / Toast

- Sidebar: props `collapsed`, `setCollapsed`; state `isLoggingOut`; no Supabase calls other than via `signOutGracefully`. Active link: exact match for `/dashboard`, prefix match otherwise.
- MobileSidebar: props `isOpen`, `onClose`; same nav array and logout logic copy-pasted from Sidebar. Backdrop click and link click close it.
- MobileHeader: prop `onOpenMenu`; stateless.
- Toast: props `message`, `type`, `onClose`; effect with a 3 s timer keyed on `onClose` (a new function every parent render, see DB-39).

### 1.5 ixEngine

`runIX(url, title)`: tries `new URL(url)` and takes `hostname.replace("www.", "")`; on failure domain is `""`. Substring checks (`github`, `youtube`, `linkedin`, `docs.google`) set `category` (`Development`/`Learning`/`Career`/`Documentation`, default `"General"`), `importance` (`High`/`Medium`, default `"Medium"`) and push 2 fixed tags each. Then it appends the first 3 space-separated title words as tags and dedupes. The container uses only `domain`, `tags`, `importance` (mapped to priority). `ix.category` is never used.

---

## 2. Inferred data model

### 2.1 `bookmarks` columns actually read or written

| Column | Type (inferred) | Written by | Read by | Notes |
|---|---|---|---|---|
| `id` | uuid/string | DB default | everywhere | Optimistic ids `opt-<ms>` are non-UUIDs. |
| `user_id` | uuid | insert (client-supplied, L355) | analytics `.eq("user_id")`, delete-account | The container's own fetch does not filter by it. Insert relies on a `WITH CHECK` policy. |
| `title` | text | insert/update | card, search, sort | Required only on create. |
| `url` | text null | insert (`url \|\| null`), update (`editUrl`, can be `""`) | card, search (no) | Stored raw, not normalised or validated. |
| `description` | text | insert/update (`""` when empty) | card, not searched | Type says `description?: string`. |
| `domain` | text | insert/update from `ix.domain` (`""` if URL parse fails) | search, card (no; card recomputes) | Duplicated: the card recomputes the hostname itself (L101). |
| `category` | text | insert/update: `"URL" \| "Media" \| "Media+URL"` | filter, card badge, `mediaType` heuristics | Not the ixEngine category. Legacy rows may hold other values (the type says free string). |
| `priority` | int 1-3 (null/0 tolerated) | insert/update | filter, stars, analytics (`=== 3`) | The only importance column. |
| `media_url` | text null | insert/update | card, delete cleanup, delete-account cleanup | Full public Storage URL; the object path is re-derived by string slicing. |
| `tags` | text[] | insert/update from ix | search only | Never displayed anywhere. |
| `is_archived` | bool | update | filter, card | Insert omits it, so it depends on the DB default. The optimistic row sets `false`. |
| `created_at` | timestamptz | DB default | sort, card, analytics | Optimistic row sets client time. |
| `updated_at` | timestamptz? | not written by client | never read | In the type only. Does the table/trigger have it? Unknown. |

### 2.2 Comparison with `types/bookmark.ts`

- All 13 columns above exist in the type, so there are no undeclared columns. But:
  - `ImportanceLevel = 1 | 2 | 3` is declared and never used. `priority` is typed `number | null`, so it is not narrowed to `ImportanceLevel` (hence the casts `as 1 | 2 | 3` at L828).
  - `ImportanceBadge` takes a different vocabulary (`Critical|High|Medium|Low|Vaulted`), as does `ixEngine.importance`. There are three importance notions: the DB `priority` (1-3), the ix label (5 values, only 3 reachable) and `ImportanceLevel`. The UI only ever stores `priority`.
  - `description`, `domain`, `category`, `is_archived`, `created_at` are optional in the type but the code always writes (or the optimistic row sets) them. Whether they are NOT NULL in the DB is unknown.
  - `updated_at` is declared but unused. `tags` is written and searched but never shown. `domain` is stored but the card ignores it.
- Overlap and duplication to note: `category` (`URL/Media/Media+URL`) is a derived flag of `media_url`/`url` presence (it is redundant with them), while the ixEngine "category" (`Development`, ...) is computed and thrown away. `domain` in the DB duplicates what the card computes. `priority` is the only importance column; no second column exists in the code, but the `Importance*` vocabulary (type/badge/ix) is dead overlap. No second table is touched by this slice (`complaints` appears only in delete-account).

---

## 3. Findings

Counts: Critical 0, High 5, Medium 18, Low 19 (42 total).

### High

**DB-01 · High · bug · Confirmed**
`components/BookmarkContainer.tsx:51, 286-301, 337, 458, 492, 526, 881, 923`
Evidence: one `mediaFile` state is shared by add and edit; only `addBookmark` (L301) and `updateBookmark` success (L526) clear it. The modal close handler is `onClick={() => { setIsAddOpen(false); setEditingBookmark(null); }}` (L881). The file input is uncontrolled (L920-925).
Scenario: the user opens "New Bookmark", picks `big.pdf`, closes the modal with the X (or Escape-equivalent), then adds a link-only bookmark. The input is visually empty but state still holds the file, so `big.pdf` is uploaded and the row becomes `Media+URL`. Same on edit: `isMedia` (L458) and the replace branch (L492) trigger, deleting the bookmark's existing media. On a failed edit the file also stays.
Root cause: shared, never-reset state not tied to modal lifetime.
Fix: reset `mediaFile` whenever the modal closes or opens (single `closeModal()`), or keep separate add/edit file state.

**DB-02 · High · data-integrity · Confirmed**
`components/BookmarkContainer.tsx:492-535`
Evidence: the old object is removed first (`await supabase.storage.from("media").remove([filePath])`, L499), then upload (L509), then DB update (L516). The catch block only restores state (L532-534).
Scenario: the new upload or the row update fails (network drop, size limit, RLS). The old file is already deleted while the DB row still points at it, so the bookmark shows a broken thumbnail forever (the rollback restores the UI, not the file). If the failure is at the update step, the new object is also orphaned.
Root cause: destructive step ordered before the steps that can fail; errors from `remove` are ignored.
Fix: upload new, update row, then delete the old object only after the row update succeeds; on update failure remove the new object.

**DB-03 · High · data-integrity · Confirmed**
`components/BookmarkContainer.tsx:386-406`
Evidence: `supabase.storage.from("media").remove([filePath])` is fired un-awaited (L393) BEFORE `from("bookmarks").delete()` (L397); its error is never read. On delete failure the code re-adds the bookmark (L401).
Scenario: the DB delete fails (RLS, network) after the file was already removed: the row survives with a dead `media_url`. Conversely, if `remove` fails (e.g. a Storage policy denies it), the file is orphaned silently while the toast says "Bookmark deleted". This violates the project rule that a deleted bookmark's media must be removed.
Root cause: wrong order and no result handling.
Fix: delete the row first, then `await remove(...)` and surface or log its error (ideally also delete via a server route).

**DB-04 · High · bug · Confirmed (by code reading, not runtime)**
`components/BookmarkCard.tsx:42-70, 57, 371, 404`
Evidence: `mediaType` is decided only from keywords: `url.endsWith('.pdf') || title.includes('pdf') || cat.includes('pdf') || title.includes('insights') || title.includes('book')` (L65) and `url.includes('youtube') || ... title.includes('video')` (L66). The actual uploaded file's extension or MIME type (`media_url`) is never inspected. Uploaded video isDirectVideoFile checks `bookmark.url` only (L56).
Scenario: the user uploads `report.pdf` titled "Q3 Report" (no URL): `mediaType` is `generic`. `effectiveMediaUrl = media_url` so the card renders `<img src="…report.pdf">`, which errors, falls to `MediaPlaceholder` ("Digital Asset"). No real PDF/video thumbnail, the headline v1.8 feature. Conversely an uploaded image titled "Facebook" or "Notebook" matches `title.includes('book')` and is routed as a PDF. Each failed `<img>` of a video file also starts downloading the video.
Root cause: type inferred from free text instead of from the stored file.
Fix: derive `mediaType` from the `media_url` extension (or store a `media_type` column) and branch on that.

**DB-05 · High · performance · Confirmed**
`components/BookmarkCard.tsx:107-240, 258-344`
Evidence: `PriorityStars`, `CategoryBadge`, `ActionButtons`, `ActionFooter`, `MediaPlaceholder`, `VideoPreview`, `PdfPreview`, `MediaTheatreOverlay` are all components declared INSIDE `BookmarkCard`'s render.
Scenario: every render creates new component types, so React unmounts and remounts their subtrees. `BookmarkCard` is not memoised and `BookmarkContainer` re-renders on every keystroke in search, every toast, every realtime event. Each time, every `PdfPreview` iframe reloads its whole PDF and every `VideoPreview` `<video>` reloads; a playing `<video autoPlay>` inside the theatre overlay restarts when a toast appears or a realtime event arrives. Also `AnimatePresence` in the overlay never plays exit (the component returns `null` first at L259).
Root cause: nested component definitions.
Fix: hoist them to module level (pass props) or call them as plain render functions, and wrap the card in `React.memo`.

### Medium

**DB-06 · Medium · data-integrity · Confirmed**
`components/BookmarkContainer.tsx:343-375`
Evidence: upload happens first (L343), then the insert (L350); the catch (L370-375) removes the optimistic row only.
Scenario: the insert fails (RLS check, constraint, network). The uploaded file stays in the bucket forever, with no row referencing it.
Root cause: no compensation step.
Fix: in the catch, if `mediaUrl` was produced, `remove([fileName])`.

**DB-07 · Medium · bug / error-handling · Confirmed**
`components/BookmarkContainer.tsx:46, 103-141, 146-149`
Evidence: `isLoading` starts `true` and is only set false inside `fetchBookmarks`, which only runs when `user` is set. In `getUserAndPrefs`, any `error` path without recovery (`return` at L113), a null user, or the swallowed `catch (err) { // Ignore }` (L136-138) leaves `user` null.
Scenario: a transient network failure on `getUser` leaves the page on the loading logo permanently, with no error and no retry.
Root cause: loading state coupled to a successful auth call, and errors swallowed.
Fix: add an error state with a retry button, and set `isLoading` false on every exit path.

**DB-08 · Medium · performance / data-integrity · Confirmed**
`components/BookmarkContainer.tsx:229-232`; also `app/dashboard/analytics/page.tsx:88-91`
Evidence: `.select("*").order("created_at", { ascending: false })` with no `.range()`/`.limit()` or column list.
Scenario: every route change (4 pages, each a new mount) downloads the whole vault. PostgREST caps responses at its configured max (default 1000 rows), so beyond that older bookmarks silently disappear from the UI and from search, with no error. Payload includes `description`, `tags` and `media_url` for every row, even in headline view.
Root cause: no pagination and over-fetch; all filtering done client-side.
Fix: select needed columns, paginate (`.range`) or infinite-scroll, push archived/priority/category/search filters into the query.

**DB-09 · Medium · bug · Confirmed**
`components/BookmarkContainer.tsx:565, 757-768`
Evidence: `{["URL", "Media"].map(...)}` renders only two buttons; `{cat === "URL" ? "URL" : cat === "Media" ? "Media" : "All"}` can never print "All"; `categoryFilter` starts `"All"` and has no way back; filter is exact equality `b.category === categoryFilter`.
Scenario: on the Categories page, once a user clicks URL or Media they cannot clear the filter, and bookmarks with category `Media+URL` can never be selected (they match neither button). Before clicking anything the page is identical to "All Bookmarks".
Root cause: incomplete filter UI.
Fix: add "All" and "Media+URL" options (or treat `Media+URL` as matching both) and drive options from data.

**DB-10 · Medium · race-condition · Suspected**
`components/BookmarkContainer.tsx:397, 420-450, 452-536`
Evidence: archive, edit and delete act on whatever `id` the card holds, including optimistic ids like `opt-1732…` (L305) while the upload is still running. Edit, archive and delete send `.eq("id", "opt-…")`.
Scenario: the user archives or edits a just-created bookmark during a slow upload. If `id` is a uuid column, Postgres rejects the cast, so the toast says "Archive failed" and `fetchBookmarks()` (L430) replaces the list, temporarily dropping the optimistic row. Delete on an `opt-` row removes it locally, errors remotely, and re-adds it (L401); the insert then completes anyway, so the "deleted" item reappears.
Root cause: pending items are interactive.
Fix: disable actions on ids starting `opt-` (or queue them behind the insert).

**DB-11 · Medium · bug / data-integrity · Confirmed**
`components/BookmarkContainer.tsx:452-477, 286`
Evidence: `addBookmark` requires `title && (url || mediaFile)`; `updateBookmark` has no validation. It also writes `url: editUrl` (empty string) where create writes `url || null`.
Scenario: the user clears the title and URL and saves: the row now has an empty title and no URL or media. Editing a media-only bookmark writes `url: ""` instead of `null`, so queries on `url IS NULL` diverge from data created through add.
Root cause: validation only on create; inconsistent null handling.
Fix: share one `validateAndNormalise()` for add and edit (trim, require title, `|| null`).

**DB-12 · Medium · security / error-handling · Confirmed**
`components/BookmarkContainer.tsx:338-343, 504-509, 922`
Evidence: `const ext = mediaFile.name.split(".").pop() || "bin"`; name `${slug}-${randomId}.${ext}`; `randomId` is 4 base36 chars; `accept="image/*,video/*,.pdf"` is the only type check; no size check; no `contentType`/`upsert` options.
Scenario: a file named `README` (no dot) gets extension `README`; a name with spaces, `?`, `#` or unicode in its extension yields a path that breaks the public URL; any file type or size can be uploaded by dropping `accept` (it is advisory). A collision (1 in about 1.7M per slug) fails the upload with a generic toast. Large videos load fully into memory/network without a size cap or progress.
Root cause: filename derived from user input, no validation (also required by `.claude/rules/supabase-data.md`: "Validate file type/size before upload").
Fix: whitelist extensions/MIME, enforce a max size, use `crypto.randomUUID()` + sanitised extension, set `contentType`.

**DB-13 · Medium · security · Suspected**
`components/BookmarkContainer.tsx:343-347`
Evidence: objects go to the bucket root (`fileName` has no `user_id/` prefix) and are exposed via `getPublicUrl` (public URL path `/storage/v1/object/public/media/`).
Scenario: the bucket must be public for the app to work, so anyone with a URL can read private PDFs/images. URLs are `slug-of-title-xxxx.ext`, partly guessable from a known title. Also, without a per-user folder, Storage RLS cannot scope update/delete to the owner by path, so unless a policy checks `owner`, one signed-in user could delete another's object by name.
Root cause: flat namespace plus a public bucket.
Fix: store under `${user.id}/…` with owner-scoped policies and use signed URLs. Confirm actual policies (not visible here).

**DB-14 · Medium · security · Confirmed (self-XSS class)**
`components/BookmarkCard.tsx:263, 314, 329; BookmarkContainer.tsx:286-361`
Evidence: URLs are saved with no validation. The theatre overlay uses the raw value: `const finalMediaUrl = isDirectVideoFile ? bookmark.url : (bookmark.url || bookmark.media_url)` then `<iframe src={finalMediaUrl}>` (L313-317), unprefixed and unsandboxed. Normalisation exists only for `cardLink` (L91-95).
Scenario: a bookmark with category containing "media", title containing "pdf" and url `javascript:…` renders `<iframe src="javascript:…">`, which executes in the app origin. Only the owner's own data is rendered, so it is self-XSS today, but any future import/share/sync path makes it stored XSS. Also `startsWith("http")` accepts `httpfoo` and mis-handles `HTTP://`; the `javascript:` case in `cardLink` is only neutralised by accident (it becomes `https://javascript:…`).
Root cause: no URL allow-list; two inconsistent normalisation paths.
Fix: validate with `new URL()` and allow only `http(s)`, normalise once in a helper, add `sandbox` to the iframe.

**DB-15 · Medium · bug · Confirmed**
`components/BookmarkCard.tsx:91-95, 263, 346-356, 383-387`
Evidence: with url and media, `cardLink` is the URL (L91-92) and the overlay prefers `bookmark.url` over `media_url` (L263, `PdfPreview` also `url || media_url`), while the badge says `'View Media ↗'` (L385).
Scenario: a user attaches an uploaded PDF and also an article URL, then clicks "View Media": the generic path opens the article (L354), and the PDF overlay shows the article page in an iframe (most sites block framing), never the uploaded file.
Root cause: precedence `url` over `media_url` in the media paths.
Fix: prefer `media_url` for media viewing and the thumbnail, `url` for the link action.

**DB-16 · Medium · bug · Confirmed**
`lib/ixEngine.ts:8-12, 15-37`; `components/BookmarkCard.tsx:101`
Evidence: `const parsed = new URL(url); domain = parsed.hostname.replace("www.", "")`; `domain.includes("github")`.
Scenario: (a) user types `github.com/foo` (no scheme): `new URL` throws, so `domain` is `""` and no github tags/priority, while the card handles scheme-less URLs (L77). (b) `replace("www.", "")` removes the first match anywhere: `awww.example.com` becomes `aexample.com`; `www2` untouched. (c) substring matching: `notgithub.io`, `github-phish.com` get "GitHub, Code, High". The same `replace` bug is repeated in the card (L101).
Root cause: naive string handling, duplicated.
Fix: normalise (prepend scheme), use `hostname.replace(/^www\./, "")` in one shared helper, match on exact host or `endsWith("." + host)`.

**DB-17 · Medium · bug / dead-code · Confirmed (for data written by this code)**
`components/BookmarkCard.tsx:40-57`
Evidence: `getVideoThumbnail` returns `null` unless `isMediaCategory` (category contains "media"); `effectiveMediaUrl = bookmark.media_url || videoThumb`.
Scenario: this code sets a media category only when `media_url` exists (L315/357/459), and then `media_url` wins over `videoThumb`. So the YouTube/Vimeo thumbnail logic (and `useFallbackThumb`) is unreachable for rows created by the current app. A plain YouTube link (`category = "URL"`) gets only a favicon. Legacy rows may differ (unknown).
Root cause: gate on category instead of URL host.
Fix: drop the `isMediaCategory` gate for YouTube/Vimeo hosts, or delete the branch if thumbnails are not wanted.

**DB-18 · Medium · security / error-handling · Suspected**
`components/BookmarkContainer.tsx:229-232, 397, 426, 442, 516-522`
Evidence: the bookmarks fetch has no `.eq("user_id", user.id)` (analytics has it at L90); update/delete have no `.select()`/count check.
Scenario: if RLS on `bookmarks` is missing or loosened, every user's bookmarks are loaded and editable; the `.eq("id")` filters are not a boundary (CLAUDE.md). If RLS silently filters an update/delete to 0 rows, PostgREST returns no error, so the UI shows "Bookmark archived/deleted" success while nothing changed; Realtime/refetch later reverts it.
Root cause: reliance on RLS with no verification of affected rows; inconsistent scoping between callers.
Fix: add `.eq("user_id", user.id)` as defence in depth and `.select("id")` to confirm rows changed. Verify RLS from `schema-export.sql`.

**DB-19 · Medium · error-handling · Confirmed**
`components/BookmarkContainer.tsx:216-223, 236-239, 268-279, 420-450`
Evidence: `fetchBookmarks` errors only go to `console.error` (no toast, no UI state). `supabase.auth.updateUser` returns `{ error }` rather than throwing, but the code uses `try/catch` and ignores the result (L217, L273), so sync failures are never reported. `archiveBookmark`/`unarchiveBookmark` have no `try/catch`, so a thrown network error is an unhandled rejection with no rollback (optimistic state stays wrong). `catch (err: any)` then `err.name` fails if `err` is not an object.
Scenario: offline, the user archives a bookmark: UI shows it archived, no toast, state diverges until reload.
Root cause: inconsistent error handling.
Fix: wrap in `try/catch`, check `{ error }`, toast, and roll back from a saved copy.

**DB-20 · Medium · security / architecture · Confirmed (guard) / Suspected (deadlock)**
`app/dashboard/layout.tsx:122-157, 175-193`
Evidence: no middleware; children render before the session check; only `event !== "INITIAL_SESSION"` is handled (L125); the callback is `async` and awaits `supabase.auth.getUser()` inside `onAuthStateChange` (L132).
Scenario: a signed-out visitor sees the dashboard shell and (when the container runs) fires requests until the redirect; `SIGNED_OUT` in another tab or a refresh failure never redirects the open tab. Supabase documents that awaiting other Supabase calls inside this callback can deadlock the auth client; failure mode is intermittent hangs on first load.
Root cause: client-side-only guard with narrow event handling.
Fix: gate rendering of `children` on a verified session, handle `SIGNED_OUT`, and defer the `getUser`/welcome work out of the callback (`setTimeout`/effect).

**DB-21 · Medium · a11y · Confirmed**
`components/BookmarkContainer.tsx:635-640, 646-681, 706-712, 837-971, 974-1014`
Evidence: modals have no `role="dialog"`/`aria-modal`, no Escape handler, no focus trap/initial focus; `<label>`s have no `htmlFor` and inputs no `id` (L891-957); the close button is `✕` with no `aria-label` (L880-885); the search input has no label (L635); the Sort/View buttons lack `aria-expanded`/`aria-haspopup`; the theme toggle has only `title` (L709); the priority star buttons rely on `title` (L741); there is no `<form>`, so Enter does not submit.
Scenario: screen-reader and keyboard users cannot label fields, dismiss with Esc, or stay inside the modal.
Root cause: hand-rolled modal markup.
Fix: shared accessible `Modal` (dialog role, focus trap, Esc) and a `<form onSubmit>` with associated labels.

**DB-22 · Medium · a11y · Confirmed**
`components/BookmarkCard.tsx:136, 180, 301-306, 363, 368, 392, 474, 503, 518, 543, 580`
Evidence: card actions are keyboard-reachable but invisible: `isMobile ? '' : 'opacity-0 group-hover:opacity-100'` with no `group-focus-within`; many click targets are `<div onClick={handleMediaClick}>` (L368, 392, 398, 406, 474, 503, 518, 543, 580, 615, 622); icon buttons use only `title` (L141-167); the theatre close button has no `aria-label` (L301); the overlay has no `role="dialog"`; images use `alt="media"`/`alt="logo"` (L373, 419, 477, 497, 548); the PDF iframe has no `title` (L232).
Scenario: a keyboard user tabbing to Edit/Archive/Delete sees nothing, cannot open media; touch devices wider than 768 px (tablets) have no hover, so actions are unreachable.
Root cause: hover-only affordances and div click targets.
Fix: use `<button>`/`<a>`, add `group-focus-within:opacity-100`, `aria-label`s, dialog semantics.

**DB-23 · Medium · performance · Confirmed**
`components/BookmarkCard.tsx:29-34, 107-137, 365-382, 232-237, 222, 82`; `BookmarkContainer.tsx:815-831`
Evidence: each card adds its own `resize` listener (L30-33) (the rules prefer `matchMedia`); on mobile each card runs 3 `whileInView` observers (PriorityStars, ActionButtons, ActionFooter); `<img src={media_url}>` loads the full-size upload as a thumbnail (no resize, no `loading="lazy"` in cards/list, L371, L476), `PdfPreview` loads the whole PDF in an iframe per card; `<video>` per card; list is unvirtualised and unmemoised; the inline `onEdit` lambda (L823-829) defeats any memoisation. Favicons come from `www.google.com/s2/favicons` (L82), sending every saved hostname to Google.
Scenario: a vault with 100+ items loads dozens of multi-MB images/PDFs/videos at once, janks on mobile, and leaks the domain list to a third party.
Root cause: no thumbnails, no lazy loading, per-card listeners.
Fix: generate thumbnails (or use Storage image transforms), lazy-load, share one `useIsMobile` (matchMedia), memoise.

### Low

**DB-24 · Low · dead-code / consistency · Confirmed**
`lib/ixEngine.ts:3-4, 17-52`; `BookmarkContainer.tsx:317-325, 463-475`
Evidence: `importance` can only be `"High"` or `"Medium"` (`"Critical"`, `"Low"`, `"Vaulted"` are never assigned) and is cast with `ix.importance as string`; `ix.category` is returned but never used; tags are `title.split(" ").slice(0,3)`, so punctuation, case, empty strings from double spaces, and stop-words all become tags (`"A"`, `"the"`, `""`) and are never displayed; the YouTube rule's `Medium` equals the default. `ImportanceBadge` (all five levels) and `ImportanceLevel` are unused.
Scenario: title "  The  Best React Tutorial" yields tags `["", "The", ...]`; search for "the" matches nearly everything.
Root cause: unfinished engine and orphaned types.
Fix: decide on the engine's role (drop `category/importance` or use them), filter and lowercase tags, delete the unused badge/type.

**DB-25 · Low · duplicate · Confirmed**
`components/BookmarkContainer.tsx:317-325 and 467-475`
Evidence: identical `importance` to `priority` IIFE copy-pasted into add and edit, along with duplicated upload block (L338-348 vs 504-513) and storage-path parsing (L389-393 vs 494-500; also duplicated in `app/api/delete-account/route.ts`).
Fix: extract `priorityFromImportance()`, `uploadMedia()`, `mediaPathFromUrl()` into `lib/`.

**DB-26 · Low · consistency · Confirmed**
`components/BookmarkContainer.tsx:541-548, 637`
Evidence: search checks `title`, `domain`, `category`, `tags` (not `description`, not `url`); the placeholder says "title, domain, tags"; filtering runs un-memoised on every render over the full list and is not debounced.
Scenario: searching for a word from your notes finds nothing.
Fix: include `description`/`url` and wrap in `useMemo` (or move search server-side with `ilike`).

**DB-27 · Low · bug · Confirmed (by event semantics)**
`components/BookmarkContainer.tsx:246-258, 647, 676`
Evidence: the outside-click handler is a native `document` listener, but the trigger buttons call React `e.stopPropagation()`, which stops the native event at the React root before it reaches `document`.
Scenario: with the Sort menu open, clicking View does not close Sort (and vice versa), so both menus can stack.
Fix: drop `stopPropagation` and close on `pointerdown` outside via refs.

**DB-28 · Low · consistency · Confirmed**
`components/BookmarkContainer.tsx:606`
Evidence: `user?.user_metadata?.full_name || user?.user_metadata?.name || "Sravan Kumar"`.
Scenario: any user whose metadata lacks a name is greeted with the owner's name.
Fix: fall back to a neutral word or the email's local part.

**DB-29 · Low · dead-code · Confirmed**
`BookmarkContainer.tsx:3-4, 11, 13-21, 585-593, 766`; `BookmarkCard.tsx:97`; `CategoryFilter.tsx`, `SearchBar.tsx`, `ImportanceBadge.tsx`
Evidence: unused imports `Suspense`, `useSearchParams` (L3-4), `Clock`, `ArrowUp`, `ArrowDown`, `AArrowUp`, `AArrowDown`, `Eye` (L13-21); `next/navigation` imported twice (L4, L11); `case "analytics"` unreachable (L590); `cat === "Media" ? "Media" : "All"` dead branch (L766); unused `const mediaLink` (card L97); two zero-byte components; unused `ImportanceBadge`; `catch (err)` unused (L136). A repo grep for `CategoryFilter|SearchBar|ImportanceBadge|ImportanceLevel` found no importer.
Fix: delete.

**DB-30 · Low · type-safety · Confirmed**
`BookmarkContainer.tsx:208, 236, 265, 370, 664, 693, 936, 130-134, 164, 186, 828`; `BookmarkCard.tsx:97, 101, 263-396`
Evidence: `saved as any`, `savedSort as any`, `err: any` (2x), `s.id as any`, `v.id as any`, `val as any`; `mode?: string` instead of a union; user-metadata preferences are applied unvalidated (`setViewMode(meta.view_preference)`, `setSortBy(...)`), and `setTheme(meta.theme_preference)` is unvalidated (the layout validates it with `isTheme`); `payload.new as Bookmark`; repeated `as string` on `cardLink`/`media_url`; non-null `!` is not used in this slice.
Scenario: a stale or bad metadata value (`view_preference: "grid2"`) sets an invalid `viewMode`, which falls through to the moodboard grid class.
Fix: union types, `isViewMode()`/`isSortBy()` guards, `unknown` in catches.

**DB-31 · Low · bug / security · Suspected**
`components/BookmarkContainer.tsx:151-195`
Evidence: `console.log("Realtime event received:", payload)` and `console.log("Realtime subscription status:", status)` in production; the channel has no filter and its name is static; the INSERT de-duplication matches an optimistic row by `title` and `url` only (L172-176); DELETE payloads contain only the primary key and are not RLS-filtered (Supabase documents this), so all users' deleted ids reach every client (the `.filter` is harmless, but it is traffic and an ID leak).
Scenario: full bookmark rows (title, url, notes) are printed to the console; two quick identical creates swap the wrong optimistic row.
Fix: remove the logs, add `filter: user_id=eq.<id>`, match optimistic rows by a client-generated id.

**DB-32 · Low · performance · Confirmed**
`components/BookmarkContainer.tsx:226-243, 402, 430, 446`
Evidence: `fetchBookmarks` sets `isLoading(true)`; it is called after any failed delete/archive/unarchive.
Scenario: a failed archive replaces the whole list with the loading logo and refetches everything, while the optimistic revert could be done locally from the saved copy.
Fix: revert locally, or refetch without toggling `isLoading`.

**DB-33 · Low · duplicate / a11y · Confirmed**
`components/Sidebar.tsx:32-47` vs `components/MobileSidebar.tsx:31-46`; `Sidebar.tsx:81-86`, `MobileSidebar.tsx:76-81`, `MobileHeader.tsx:19-24`
Evidence: `navItems`, the active-link test and `handleLogout` are copied verbatim; both mount `<LoadingLogo>`. The collapse, close and menu buttons have no `aria-label`; the collapsed sidebar hides link text (`hidden`) so icon-only links have no accessible name (L117-124); the drawer has no dialog role, Esc handler or focus trap. The layout renders both `Sidebar` (hidden on mobile via CSS) and `MobileSidebar`, so both are always mounted.
Fix: shared `NAV_ITEMS` and `useLogout()`; add `aria-label`s and `aria-current="page"`.

**DB-34 · Low · architecture · Confirmed**
`app/dashboard/{page,archived/page,categories/page,priority/page}.tsx`
Evidence: four near-empty pages; `page.tsx` imports via a relative path (`../../components/...`) while the others use `@/`; three have `"use client"` (unnecessary, `BookmarkContainer` is already a client component) and `priority/page.tsx` does not.
Scenario: each navigation remounts the container, so it loses search/sort state, re-calls `getUser`, re-subscribes Realtime and refetches all rows (DB-08).
Root cause: one component parameterised by `mode` string, mounted per route.
Fix: lift the data and subscription into the layout (context) or use route params with server-side filtering; make the `mode` a union.

**DB-35 · Low · duplicate · Confirmed**
`BookmarkContainer.tsx:103-141` vs `app/dashboard/layout.tsx:122-157`
Evidence: both call `supabase.auth.getUser()` and both apply `theme_preference` (`setTheme` plus a raw `localStorage` write vs `syncThemeFromAccount(isTheme(...))`).
Scenario: two network validations per load; the container's write bypasses `persistDefaultTheme` and the `isTheme` check.
Fix: expose `user` from the layout via context; remove theme handling from the container.

**DB-36 · Low · architecture · Confirmed**
`components/BookmarkContainer.tsx` (1025 lines)
Evidence: data layer, auth, preferences, filter/sort, header, controls, sub-filters, list, add/edit modal (about 135 lines of JSX) and delete modal in one component.
Fix: split into `useBookmarks()` (fetch/realtime/CRUD), `BookmarkFormModal`, `DeleteConfirmModal`, `BookmarkToolbar`, `lib/media.ts`.

**DB-37 · Low · duplicate · Confirmed**
`components/BookmarkCard.tsx:365-425, 475-500, 579-626`
Evidence: the thumbnail branch ladder (image, video, pdf, placeholder) and the identical 8-line `onError` handler are written three times; in moodboard `ActionButtons` appears both at top-right (L632) and again in the desktop hover panel (L644), so on hover two sets of buttons render; in `cards` there are two mutually exclusive absolutely-positioned `ActionButtons` blocks (L421 and L429).
Fix: one `<MediaThumb variant>` component plus a single actions slot.

**DB-38 · Low · bug (leak) · Confirmed**
`components/BookmarkContainer.tsx:316`
Evidence: `media_url: mediaFile ? URL.createObjectURL(mediaFile) : null` is never `URL.revokeObjectURL`ed.
Scenario: each create with a file leaks a blob URL (and the file) for the page lifetime.
Fix: revoke when the optimistic row is replaced or rolled back.

**DB-39 · Low · consistency · Confirmed**
`components/BookmarkContainer.tsx:76-82, 1016-1022`; `components/Toast.tsx:17-23, 26-34`
Evidence: two independent 3 s timers (container ref timer and Toast's effect); `onClose={() => setToast(null)}` is a new function every render so Toast's effect (`[onClose]`) restarts its timer on every parent re-render; `toastTimerRef` is never cleared on unmount; no `role="status"`/`aria-live`; `z-50` is below the modals (`z-[100]`/`z-[120]`) so toasts are hidden behind open modals; the close `✕` has no `aria-label`.
Fix: single timer owner, `useCallback`, `role="status"`.

**DB-40 · Low · bug · Suspected**
`components/BookmarkContainer.tsx:483-484, 516-527`
Evidence: the optimistic merge does not include `media_url`, and the success path never sets the new `media_url` in state.
Scenario: after replacing media, the card keeps the old (now deleted) thumbnail until a Realtime UPDATE arrives. If the table is not in the Realtime publication (not verifiable here) it persists until reload.
Fix: `setBookmarks` with the final `mediaUrl` after the update succeeds.

**DB-41 · Low · consistency · Confirmed**
`components/BookmarkContainer.tsx:846-872, 285-301, 960-965`
Evidence: the add/edit modal's left panel always says "New Bookmark" and marketing copy even in edit mode; submit has no pending/disabled state; the add modal closes before the upload starts, so a failure appears only as a toast, and large uploads show no progress; `editPriority` can be `""` (initial state) with no matching `<option>`.
Fix: show state-specific copy and a submit-pending state.

**DB-42 · Low · type-safety / consistency · Confirmed**
`types/bookmark.ts:5-22`
Evidence: `ImportanceLevel` unused; `priority?: number | null` accepts 0/99 though the UI and filters assume 1-3; `description`, `domain`, `category`, `is_archived`, `created_at` optional though the code always writes them (so every consumer needs `?.`/`?? 0`); `updated_at` declared but never used; there is no `Bookmark` insert/update type, so `.from("bookmarks")` is untyped and `data` is assigned directly to `Bookmark[]` (L235).
Fix: align the type with the real schema (needs `schema.json`), type the Supabase client with generated types.

---

### Items checked and found fine

- No `dangerouslySetInnerHTML` renders bookmark data (the only hit in the repo is `app/layout.tsx:28`, outside this slice). Titles, descriptions and tags render as escaped JSX text.
- Event listeners in `BookmarkCard` (resize, Escape) and the container (click) and the Realtime channel are cleaned up. The Escape handler also restores `body.overflow`.
- External links use `rel="noopener noreferrer"` and `window.open(..., 'noopener,noreferrer')`.
- Add double-submit is practically prevented because the modal closes and the form clears synchronously (no pending flag, but no window).
