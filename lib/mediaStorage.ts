export const MEDIA_BUCKET = "media"
export const MEDIA_PUBLIC_PREFIX = "/storage/v1/object/public/media/"
// Same as the `media` bucket file_size_limit (10485760); keep the two in step.
export const MEDIA_MAX_BYTES = 10 * 1024 * 1024

export type FileLike = { name: string; type: string; size: number }

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/svg+xml": "svg",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "application/pdf": "pdf",
}

const MEDIA_PATH_PATTERN = /^[A-Za-z0-9._-]{1,200}(\/[A-Za-z0-9._-]{1,200})?$/

// True for any address in the media bucket, also one getMediaPathFromUrl refuses.
export function isMediaBucketUrl(url: string | null | undefined): boolean {
  if (!url) return false
  try {
    return new URL(url).pathname.startsWith(MEDIA_PUBLIC_PREFIX)
  } catch {
    return false
  }
}

// The object name in a stored address, for finding and signing a file only. Older names can hold
// characters MEDIA_PATH_PATTERN refuses, so never delete or build a filter with this one.
export function getMediaLookupPath(url: string | null | undefined): string | null {
  if (!url) return null
  try {
    const { pathname } = new URL(url)
    if (!pathname.startsWith(MEDIA_PUBLIC_PREFIX)) return null
    const path = decodeURIComponent(pathname.slice(MEDIA_PUBLIC_PREFIX.length))
    return path && !path.includes("..") ? path : null
  } catch {
    return null
  }
}

export function getMediaPathFromUrl(url: string | null | undefined): string | null {
  const path = getMediaLookupPath(url)
  return path && MEDIA_PATH_PATTERN.test(path) ? path : null
}

export function validateMediaFile(file: FileLike): { ok: true; ext: string } | { ok: false; message: string } {
  const allowed = file.type.startsWith("image/") || file.type.startsWith("video/") || file.type === "application/pdf"
  if (!allowed) return { ok: false, message: "Only images, videos and PDFs can be uploaded." }
  if (file.size <= 0) return { ok: false, message: "This file is empty." }
  if (file.size > MEDIA_MAX_BYTES) return { ok: false, message: "Files must be 10 MB or smaller." }
  const mapped = EXTENSIONS[file.type]
  if (mapped) return { ok: true, ext: mapped }
  const match = file.name.match(/\.([a-z0-9]{1,5})$/i)
  return { ok: true, ext: match ? match[1].toLowerCase() : "bin" }
}

// Every upload lives in its owner's folder (the storage policies check the folder name). The name
// itself is random and says nothing about the bookmark.
export function buildMediaObjectPath(userId: string, ext: string): string {
  return `${userId}/${crypto.randomUUID()}.${ext}`
}
