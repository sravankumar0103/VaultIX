import { getMediaPathFromUrl, isMediaBucketUrl } from "@/lib/mediaStorage"
import { safeHttpUrl } from "@/lib/url"

export const SIGNED_URL_TTL_SECONDS = 60 * 60

const TTL_MS = SIGNED_URL_TTL_SECONDS * 1000
// Replace an address this long before it expires.
const REFRESH_MARGIN_MS = 5 * 60_000
const BATCH_SIZE = 100
const REQUEST_TIMEOUT_MS = 30_000
const FIRST_RETRY_MS = 10_000
const MAX_RETRY_MS = 5 * 60_000
// Timers pause while a computer sleeps, so look at the clock at least this often.
const MAX_SLEEP_MS = 60_000

/** One item of the answer of storage createSignedUrls. */
export type SignedPath = { path: string | null; signedUrl: string | null; error: string | null }

/** Object path in the media bucket -> signed address. */
export type MediaUrls = ReadonlyMap<string, string>

type Entry = { url: string | null; expiresAt: number; dueAt: number; failures: number }

/**
 * The address a bookmark's file can be shown or opened with, or null when there is none (yet).
 * `media_url` only identifies a file of the media bucket: such a file is never shown through
 * its stored address, only through a signed one.
 */
export function resolveFileUrl(mediaUrl: string | null | undefined, urls: MediaUrls): string | null {
  if (!isMediaBucketUrl(mediaUrl)) return safeHttpUrl(mediaUrl)
  const path = getMediaPathFromUrl(mediaUrl)
  return (path && urls.get(path)) || null
}

function withTimeout<T>(promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Signing media files timed out")), REQUEST_TIMEOUT_MS)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

/**
 * Keeps signed addresses for the wanted media paths: signs new ones in batches, replaces them
 * before they expire and retries failures with growing waits. It works only while something is
 * subscribed. One store belongs to one user.
 */
export function createMediaUrlStore(deps: {
  sign: (paths: string[]) => Promise<SignedPath[]>
  /** While true nothing is signed; call `refresh` when it turns false. */
  isHidden: () => boolean
}) {
  const entries = new Map<string, Entry>()
  const inFlight = new Set<string>()
  const listeners = new Set<() => void>()
  let wanted: string[] = []
  let snapshot: MediaUrls = new Map()
  let timer: ReturnType<typeof setTimeout> | undefined

  function publish() {
    const next = new Map<string, string>()
    for (const [path, entry] of entries) if (entry.url) next.set(path, entry.url)
    snapshot = next
    listeners.forEach((listener) => listener())
  }

  function fail(path: string) {
    const old = entries.get(path)
    const failures = (old?.failures ?? 0) + 1
    entries.set(path, {
      url: old?.url ?? null,
      expiresAt: old?.expiresAt ?? 0,
      dueAt: Date.now() + Math.min(FIRST_RETRY_MS * 2 ** (failures - 1), MAX_RETRY_MS),
      failures,
    })
  }

  async function signBatch(paths: string[]) {
    paths.forEach((path) => inFlight.add(path))
    // Counted from before the request, so an address is never thought to live longer than it does.
    const expiresAt = Date.now() + TTL_MS
    let signed = 0
    try {
      const byPath = new Map((await withTimeout(deps.sign(paths))).map((item) => [item.path, item]))
      for (const path of paths) {
        const item = byPath.get(path)
        const url = item && !item.error ? safeHttpUrl(item.signedUrl) : null
        if (url) {
          entries.set(path, { url, expiresAt, dueAt: expiresAt - REFRESH_MARGIN_MS, failures: 0 })
          signed += 1
        } else {
          fail(path)
        }
      }
      if (signed < paths.length) console.error(`Could not sign ${paths.length - signed} media file(s)`)
    } catch (err) {
      console.error("Could not sign media files:", err)
      paths.forEach(fail)
    } finally {
      paths.forEach((path) => inFlight.delete(path))
    }
    if (signed > 0) publish()
    run()
  }

  function run() {
    clearTimeout(timer)
    if (listeners.size === 0 || deps.isHidden()) return

    const now = Date.now()
    let expired = false
    for (const entry of entries.values()) {
      if (entry.url && entry.expiresAt <= now) {
        entry.url = null
        expired = true
      }
    }

    const idle = wanted.filter((path) => !inFlight.has(path))
    const due = idle.filter((path) => (entries.get(path)?.dueAt ?? 0) <= now)
    for (let i = 0; i < due.length; i += BATCH_SIZE) void signBatch(due.slice(i, i + BATCH_SIZE))

    if (wanted.length > 0) timer = setTimeout(run, nextDelay(now))
    if (expired) publish()
  }

  function nextDelay(now: number): number {
    let delay = MAX_SLEEP_MS
    for (const path of wanted) {
      const entry = entries.get(path)
      if (entry && !inFlight.has(path)) delay = Math.min(delay, Math.max(entry.dueAt - now, 0))
    }
    return delay
  }

  return {
    getSnapshot: () => snapshot,

    subscribe(listener: () => void): () => void {
      listeners.add(listener)
      run()
      return () => {
        listeners.delete(listener)
        if (listeners.size === 0) clearTimeout(timer)
      }
    },

    setWanted(paths: string[]) {
      wanted = [...new Set(paths)]
      run()
    },

    /** Checks the clock now, for a page that was hidden, asleep or offline. */
    refresh(options: { retryFailed?: boolean } = {}) {
      if (options.retryFailed) {
        for (const entry of entries.values()) if (entry.failures > 0) entry.dueAt = 0
      }
      run()
    },
  }
}

export type MediaUrlStore = ReturnType<typeof createMediaUrlStore>
