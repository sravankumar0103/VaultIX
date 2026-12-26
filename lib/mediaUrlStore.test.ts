import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createMediaUrlStore, resolveFileUrl, SIGNED_URL_TTL_SECONDS, type SignedPath } from "@/lib/mediaUrlStore"

const BASE = "https://x.supabase.co/storage/v1/object/public/media/"
const MINUTE = 60_000
const TTL = SIGNED_URL_TTL_SECONDS * 1000

let calls: string[][]
let hidden: boolean
let answer: (paths: string[]) => Promise<SignedPath[]>

const signedAs = (label: string) => async (paths: string[]) =>
  paths.map((path) => ({ path, signedUrl: `https://x.supabase.co/sign/${path}?token=${label}`, error: null }))

function makeStore() {
  return createMediaUrlStore({
    sign: (paths) => {
      calls.push(paths)
      return answer(paths)
    },
    isHidden: () => hidden,
  })
}

const settle = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date("2026-12-27T10:00:00Z"))
  vi.spyOn(console, "error").mockImplementation(() => {})
  calls = []
  hidden = false
  answer = signedAs("one")
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe("resolveFileUrl", () => {
  const urls = new Map([
    ["u1/a.pdf", "https://x.supabase.co/sign/u1/a.pdf?token=t"],
    ["a b.pdf", "https://x.supabase.co/sign/a%20b.pdf?token=t"],
  ])
  it("finds an older file whose name has unusual characters", () => {
    expect(resolveFileUrl(`${BASE}a%20b.pdf`, urls)).toBe("https://x.supabase.co/sign/a%20b.pdf?token=t")
  })
  it("gives the signed address of a file in the media bucket", () => {
    expect(resolveFileUrl(`${BASE}u1/a.pdf`, urls)).toBe("https://x.supabase.co/sign/u1/a.pdf?token=t")
  })
  it("never falls back to the stored address of a file in the media bucket", () => {
    expect(resolveFileUrl(`${BASE}u1/b.pdf`, urls)).toBeNull()
    expect(resolveFileUrl(`${BASE}c%20d.pdf`, urls)).toBeNull()
    expect(resolveFileUrl(`${BASE}%E0%A4%A.pdf`, urls)).toBeNull()
  })
  it("keeps any other web address and refuses the rest", () => {
    expect(resolveFileUrl("https://example.com/a.png", urls)).toBe("https://example.com/a.png")
    expect(resolveFileUrl("javascript:alert(1)", urls)).toBeNull()
    expect(resolveFileUrl("blob:http://localhost:3000/abc", urls)).toBeNull()
    expect(resolveFileUrl("nullable", urls)).toBeNull()
    expect(resolveFileUrl(null, urls)).toBeNull()
  })
})

describe("createMediaUrlStore", () => {
  it("signs the wanted paths in one batch, once each, and tells its subscriber", async () => {
    const store = makeStore()
    const listener = vi.fn()
    store.subscribe(listener)
    store.setWanted(["a.pdf", "a.pdf", "b.png"])
    await settle()
    expect(calls).toEqual([["a.pdf", "b.png"]])
    expect(store.getSnapshot().get("b.png")).toContain("token=one")
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it("signs only what is new when a row arrives or a file is replaced", async () => {
    const store = makeStore()
    store.subscribe(() => {})
    store.setWanted(["a.pdf"])
    await settle()
    store.setWanted(["a.pdf", "b.png"])
    store.setWanted(["c.png", "b.png"])
    await settle()
    expect(calls).toEqual([["a.pdf"], ["b.png"], ["c.png"]])
  })

  it("splits a long list into batches of 100", async () => {
    const store = makeStore()
    store.subscribe(() => {})
    store.setWanted(Array.from({ length: 250 }, (_, i) => `${i}.png`))
    await settle()
    expect(calls.map((c) => c.length)).toEqual([100, 100, 50])
  })

  it("replaces an address before it expires, keeping the old one until the new one is there", async () => {
    const store = makeStore()
    store.subscribe(() => {})
    store.setWanted(["a.pdf"])
    await settle()
    let release: (() => void) | undefined
    answer = (paths) => new Promise((resolve) => (release = () => void signedAs("two")(paths).then(resolve)))
    await vi.advanceTimersByTimeAsync(TTL - 6 * MINUTE)
    expect(calls).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(MINUTE + 1000)
    expect(calls).toHaveLength(2)
    expect(store.getSnapshot().get("a.pdf")).toContain("token=one")
    release?.()
    await settle()
    expect(store.getSnapshot().get("a.pdf")).toContain("token=two")
  })

  it("does no work while the page is hidden, then drops expired addresses and signs again", async () => {
    const store = makeStore()
    store.subscribe(() => {})
    store.setWanted(["a.pdf"])
    await settle()
    hidden = true
    await vi.advanceTimersByTimeAsync(3 * TTL)
    expect(calls).toHaveLength(1)
    hidden = false
    answer = signedAs("two")
    store.refresh()
    expect(store.getSnapshot().has("a.pdf")).toBe(false)
    await settle()
    expect(calls).toHaveLength(2)
    expect(store.getSnapshot().get("a.pdf")).toContain("token=two")
  })

  it("notices within a minute that the clock jumped past the expiry", async () => {
    const store = makeStore()
    store.subscribe(() => {})
    store.setWanted(["a.pdf"])
    await settle()
    vi.setSystemTime(Date.now() + 5 * TTL)
    await vi.advanceTimersByTimeAsync(MINUTE)
    expect(calls).toHaveLength(2)
  })

  it("keeps the good paths of a batch and retries a failed one later, with growing waits", async () => {
    answer = async (paths) =>
      paths.map((path) =>
        path === "gone.pdf"
          ? { path, signedUrl: null, error: "Object not found" }
          : { path, signedUrl: `https://x.supabase.co/sign/${path}`, error: null }
      )
    const store = makeStore()
    store.subscribe(() => {})
    store.setWanted(["a.pdf", "gone.pdf"])
    await settle()
    expect([...store.getSnapshot().keys()]).toEqual(["a.pdf"])
    // Asking again for the same paths does not start another request.
    store.setWanted(["a.pdf", "gone.pdf"])
    store.refresh()
    await settle()
    expect(calls).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(30 * MINUTE)
    expect(calls.length).toBeGreaterThan(3)
    expect(calls.length).toBeLessThan(15)
    expect(calls.slice(1).every((c) => c.join() === "gone.pdf")).toBe(true)
  })

  it("recovers after a failed request", async () => {
    answer = async () => {
      throw new Error("offline")
    }
    const store = makeStore()
    store.subscribe(() => {})
    store.setWanted(["a.pdf"])
    await settle()
    expect(store.getSnapshot().size).toBe(0)
    answer = signedAs("two")
    await vi.advanceTimersByTimeAsync(MINUTE)
    expect(store.getSnapshot().get("a.pdf")).toContain("token=two")
  })

  it("retries failed paths at once when asked to (back online)", async () => {
    answer = async () => {
      throw new Error("offline")
    }
    const store = makeStore()
    store.subscribe(() => {})
    store.setWanted(["a.pdf"])
    await settle()
    answer = signedAs("two")
    store.refresh({ retryFailed: true })
    await settle()
    expect(store.getSnapshot().get("a.pdf")).toContain("token=two")
  })

  it("gives up on a request that never answers and tries again", async () => {
    answer = () => new Promise(() => {})
    const store = makeStore()
    store.subscribe(() => {})
    store.setWanted(["a.pdf"])
    await settle()
    answer = signedAs("two")
    await vi.advanceTimersByTimeAsync(2 * MINUTE)
    expect(store.getSnapshot().get("a.pdf")).toContain("token=two")
  })

  it("treats a missing or unsafe answer as a failure", async () => {
    answer = async () => [{ path: "a.pdf", signedUrl: "javascript:alert(1)", error: null }]
    const store = makeStore()
    store.subscribe(() => {})
    store.setWanted(["a.pdf", "b.pdf"])
    await settle()
    expect(store.getSnapshot().size).toBe(0)
  })

  it("stops all timers when nobody listens, and keeps its addresses for the next page", async () => {
    const store = makeStore()
    const unsubscribe = store.subscribe(() => {})
    store.setWanted(["a.pdf"])
    await settle()
    unsubscribe()
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(3 * TTL)
    expect(calls).toHaveLength(1)

    const fresh = makeStore()
    const stop = fresh.subscribe(() => {})
    fresh.setWanted(["a.pdf"])
    await settle()
    stop()
    fresh.subscribe(() => {})
    fresh.setWanted(["a.pdf"])
    await settle()
    expect(calls).toHaveLength(2)
    expect(fresh.getSnapshot().has("a.pdf")).toBe(true)
  })
})
