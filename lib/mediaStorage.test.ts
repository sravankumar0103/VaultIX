import { describe, it, expect } from "vitest"
import {
  MEDIA_MAX_BYTES,
  buildMediaObjectPath,
  getMediaLookupPath,
  getMediaPathFromUrl,
  isMediaBucketUrl,
  validateMediaFile,
} from "@/lib/mediaStorage"

const B = "https://x.supabase.co/storage/v1/object/public/media/"
const f = (name: string, type: string, size = 1024 * 1024) => ({ name, type, size })

describe("getMediaPathFromUrl", () => {
  it("extracts the object path from a public media URL and returns null for anything else", () => {
    expect(getMediaPathFromUrl("https://x.supabase.co/storage/v1/object/public/media/u1/a-b.pdf")).toBe("u1/a-b.pdf")
    expect(getMediaPathFromUrl("https://example.com/a.pdf")).toBeNull()
    expect(getMediaPathFromUrl("https://x.supabase.co/storage/v1/object/public/media/")).toBeNull()
    expect(getMediaPathFromUrl(null)).toBeNull()
    expect(getMediaPathFromUrl(undefined)).toBeNull()
  })
  it("strips the query string and fragment", () => {
    expect(getMediaPathFromUrl(`${B}a.pdf?t=1`)).toBe("a.pdf")
    expect(getMediaPathFromUrl(`${B}a.pdf#x`)).toBe("a.pdf")
  })
  it("rejects traversal, a prefix only in the query, another bucket and bad encoding", () => {
    expect(getMediaPathFromUrl(`${B}../other/x`)).toBeNull()
    expect(getMediaPathFromUrl(`${B}%2e%2e/x`)).toBeNull()
    expect(getMediaPathFromUrl("https://example.com/a?u=/storage/v1/object/public/media/a.pdf")).toBeNull()
    expect(getMediaPathFromUrl("https://x.supabase.co/storage/v1/object/public/other/a.pdf")).toBeNull()
    expect(getMediaPathFromUrl(`${B}%E0%A4%A.pdf`)).toBeNull()
    expect(getMediaPathFromUrl(`${B}a/b/c.png`)).toBeNull()
  })
  it("accepts one folder level", () => {
    expect(getMediaPathFromUrl(`${B}u1/a.png`)).toBe("u1/a.png")
  })
})

describe("isMediaBucketUrl", () => {
  it("is true for any address in the media bucket, even one whose name is not accepted", () => {
    expect(isMediaBucketUrl(`${B}a.pdf`)).toBe(true)
    expect(isMediaBucketUrl(`${B}a%20b.pdf`)).toBe(true)
    expect(isMediaBucketUrl(`${B}a/b/c.png`)).toBe(true)
  })
  it("is false for anything else", () => {
    expect(isMediaBucketUrl("https://example.com/a.pdf")).toBe(false)
    expect(isMediaBucketUrl("https://x.supabase.co/storage/v1/object/public/other/a.pdf")).toBe(false)
    expect(isMediaBucketUrl("blob:http://localhost:3000/abc")).toBe(false)
    expect(isMediaBucketUrl("nullable")).toBe(false)
    expect(isMediaBucketUrl(null)).toBe(false)
  })
})

describe("getMediaLookupPath", () => {
  it("also reads older names the strict pattern refuses", () => {
    expect(getMediaLookupPath(`${B}slug-ab12.jpg%20(1)`)).toBe("slug-ab12.jpg (1)")
    expect(getMediaLookupPath(`${B}u1/a.png?t=1`)).toBe("u1/a.png")
    expect(getMediaPathFromUrl(`${B}slug-ab12.jpg%20(1)`)).toBeNull()
  })
  it("refuses an empty name, traversal, bad encoding and any other address", () => {
    expect(getMediaLookupPath(B)).toBeNull()
    expect(getMediaLookupPath(`${B}a/%2e%2e%2fx`)).toBeNull()
    expect(getMediaLookupPath(`${B}%E0%A4%A.pdf`)).toBeNull()
    expect(getMediaLookupPath("https://example.com/a.pdf")).toBeNull()
    expect(getMediaLookupPath(null)).toBeNull()
  })
})

describe("buildMediaObjectPath", () => {
  const USER = "11111111-1111-4111-8111-111111111111"
  it("puts a random name in the user's own folder", () => {
    expect(buildMediaObjectPath(USER, "pdf")).toMatch(
      /^11111111-1111-4111-8111-111111111111\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.pdf$/
    )
    expect(buildMediaObjectPath(USER, "pdf")).not.toBe(buildMediaObjectPath(USER, "pdf"))
  })
  it("gives a name that getMediaPathFromUrl reads back", () => {
    const path = buildMediaObjectPath(USER, "png")
    expect(getMediaPathFromUrl(`${B}${path}`)).toBe(path)
  })
})

describe("validateMediaFile", () => {
  it("maps known types to extensions", () => {
    expect(validateMediaFile(f("a.pdf", "application/pdf"))).toEqual({ ok: true, ext: "pdf" })
    expect(validateMediaFile(f("a.mov", "video/quicktime"))).toEqual({ ok: true, ext: "mov" })
    expect(validateMediaFile(f("a.jpeg", "image/jpeg"))).toEqual({ ok: true, ext: "jpg" })
  })
  it("uses the file name extension for unmapped subtypes", () => {
    expect(validateMediaFile(f("clip.MKV", "video/x-matroska"))).toEqual({ ok: true, ext: "mkv" })
  })
  it("falls back to bin", () => {
    expect(validateMediaFile(f("noext", "image/x-weird"))).toEqual({ ok: true, ext: "bin" })
  })
  it("falls back to bin for a long or non-alphanumeric extension", () => {
    expect(validateMediaFile(f("a.abcdefg", "image/x-weird"))).toEqual({ ok: true, ext: "bin" })
    expect(validateMediaFile(f("a.a-b", "image/x-weird"))).toEqual({ ok: true, ext: "bin" })
  })
  it("refuses other types", () => {
    expect(validateMediaFile(f("a.exe", "application/x-msdownload"))).toEqual({
      ok: false,
      message: "Only images, videos and PDFs can be uploaded.",
    })
  })
  it("matches the 10 MB limit of the media bucket", () => {
    expect(MEDIA_MAX_BYTES).toBe(10485760)
    expect(validateMediaFile(f("a.png", "image/png", 10485760))).toEqual({ ok: true, ext: "png" })
  })
  it("refuses oversize and empty files", () => {
    expect(validateMediaFile(f("a.png", "image/png", MEDIA_MAX_BYTES + 1))).toEqual({
      ok: false,
      message: "Files must be 10 MB or smaller.",
    })
    expect(validateMediaFile(f("a.png", "image/png", 0))).toEqual({ ok: false, message: "This file is empty." })
  })
})
