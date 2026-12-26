"use client"

import { useRef } from "react"

type Props = {
  src: string
  /** The address stopped working. A new `src` afterwards continues where this one stopped. */
  onError: () => void
}

export default function TheatreVideo({ src, onError }: Props) {
  const resumeRef = useRef<{ time: number; paused: boolean } | null>(null)

  return (
    <video
      src={src}
      controls
      autoPlay
      className="max-w-full max-h-full"
      onError={(e) => {
        // A second failure before anything loaded must not lose the first position
        resumeRef.current ??= { time: e.currentTarget.currentTime, paused: e.currentTarget.paused }
        onError()
      }}
      onLoadedMetadata={(e) => {
        const resume = resumeRef.current
        if (!resume) return
        resumeRef.current = null
        e.currentTarget.currentTime = resume.time
        // Pausing here also stops autoPlay from starting a video the user had paused
        if (resume.paused && resume.time > 0) e.currentTarget.pause()
      }}
    />
  )
}
