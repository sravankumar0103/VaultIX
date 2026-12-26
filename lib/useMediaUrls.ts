"use client"

import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react"
import { getMediaPathFromUrl, MEDIA_BUCKET } from "@/lib/mediaStorage"
import {
  createMediaUrlStore,
  resolveFileUrl,
  SIGNED_URL_TTL_SECONDS,
  type MediaUrls,
  type MediaUrlStore,
  type SignedPath,
} from "@/lib/mediaUrlStore"
import { supabase } from "@/lib/supabaseClient"
import type { Bookmark } from "@/types/bookmark"

const NO_URLS: MediaUrls = new Map()

async function signPaths(paths: string[]): Promise<SignedPath[]> {
  const { data, error } = await supabase.storage
    .from(MEDIA_BUCKET)
    .createSignedUrls(paths, SIGNED_URL_TTL_SECONDS)
  if (error) throw error
  return data
}

// Outlives the component, so moving between dashboard pages does not sign (and download) every
// file again. It holds one user at a time: another user gets a new, empty store.
let current: { userId: string; store: MediaUrlStore } | null = null

function storeFor(userId: string): MediaUrlStore {
  if (current?.userId !== userId) {
    current = {
      userId,
      store: createMediaUrlStore({ sign: signPaths, isHidden: () => document.hidden }),
    }
  }
  return current.store
}

/**
 * Signs the uploaded files of `bookmarks` and returns a function that turns a bookmark's
 * `media_url` into the address to show or open, or null while there is none.
 */
export function useMediaUrls(
  userId: string,
  bookmarks: Bookmark[]
): (mediaUrl: string | null | undefined) => string | null {
  const store = useMemo(() => storeFor(userId), [userId])
  const urls = useSyncExternalStore(store.subscribe, store.getSnapshot, () => NO_URLS)

  useEffect(() => {
    store.setWanted(
      bookmarks.map((b) => getMediaPathFromUrl(b.media_url)).filter((path) => path !== null)
    )
  }, [store, bookmarks])

  useEffect(() => {
    const check = () => store.refresh()
    const backOnline = () => store.refresh({ retryFailed: true })
    document.addEventListener("visibilitychange", check)
    window.addEventListener("focus", check)
    window.addEventListener("pageshow", check)
    window.addEventListener("online", backOnline)
    return () => {
      document.removeEventListener("visibilitychange", check)
      window.removeEventListener("focus", check)
      window.removeEventListener("pageshow", check)
      window.removeEventListener("online", backOnline)
    }
  }, [store])

  return useCallback((mediaUrl: string | null | undefined) => resolveFileUrl(mediaUrl, urls), [urls])
}
