import type Hls from 'hls.js'
import { useCallback, useEffect, useMemo, useRef } from 'react'

import { useSaveWatchProgress } from '@/api/hooks'
import type { LessonProgress, Playback } from '@/api/types'

const SAVE_EVERY_SECONDS = 10

/**
 * Counts seconds actually played (seeking forward does not count) and
 * reports them to the API periodically. The server decides when a lesson
 * is complete.
 */
function useWatchTracker(lessonId: number, initial: LessonProgress) {
  const { mutate } = useSaveWatchProgress(lessonId)
  const saveRef = useRef(mutate)
  useEffect(() => {
    saveRef.current = mutate
  })
  const state = useRef({
    last: -1,
    watched: initial.watched_seconds,
    position: initial.position_seconds,
    unsaved: 0,
  })

  const flush = useCallback(() => {
    const s = state.current
    if (s.unsaved === 0) return
    s.unsaved = 0
    saveRef.current({
      position_seconds: Math.floor(s.position),
      watched_seconds: Math.floor(s.watched),
    })
  }, [])

  const tick = useCallback(
    (time: number) => {
      const s = state.current
      const delta = time - s.last
      if (s.last >= 0 && delta > 0 && delta < 2) {
        s.watched += delta
        s.unsaved += delta
      }
      s.last = time
      s.position = time
      if (s.unsaved >= SAVE_EVERY_SECONDS) flush()
    },
    [flush],
  )

  const reset = useCallback(() => {
    state.current.last = -1
  }, [])

  return useMemo(() => ({ tick, flush, reset }), [tick, flush, reset])
}

function MuxVideo({
  playbackId,
  token,
  startAt,
  tracker,
}: {
  playbackId: string
  token: string
  startAt: number
  tracker: ReturnType<typeof useWatchTracker>
}) {
  const ref = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    const video = ref.current
    if (!video) return
    const src = `https://stream.mux.com/${playbackId}.m3u8?token=${token}`
    let hls: Hls | undefined
    let disposed = false
    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = src // Safari / iOS play HLS natively
    } else {
      // hls.js is large, so it is only downloaded when a private video is opened.
      void import('hls.js').then(({ default: HlsJs }) => {
        if (disposed || !HlsJs.isSupported()) return
        hls = new HlsJs()
        hls.loadSource(src)
        hls.attachMedia(video)
      })
    }
    const onLoaded = () => {
      if (startAt > 0 && startAt < video.duration - 5) video.currentTime = startAt
    }
    video.addEventListener('loadedmetadata', onLoaded, { once: true })
    return () => {
      disposed = true
      video.removeEventListener('loadedmetadata', onLoaded)
      hls?.destroy()
    }
  }, [playbackId, token, startAt])

  return (
    <video
      ref={ref}
      controls
      playsInline
      controlsList="nodownload"
      onContextMenu={(e) => e.preventDefault()}
      onTimeUpdate={(e) => tracker.tick(e.currentTarget.currentTime)}
      onSeeking={tracker.reset}
      onPause={tracker.flush}
      onEnded={tracker.flush}
      className="aspect-video w-full bg-black"
    />
  )
}

// --- YouTube (public lessons only) -----------------------------------------

interface YTPlayer {
  getCurrentTime(): number
  getPlayerState(): number
  destroy(): void
}
declare global {
  interface Window {
    YT?: { Player: new (el: HTMLElement, opts: object) => YTPlayer }
    onYouTubeIframeAPIReady?: () => void
  }
}

let youtubeApi: Promise<void> | undefined
function loadYouTubeApi(): Promise<void> {
  youtubeApi ??= new Promise((resolve) => {
    if (window.YT?.Player) return resolve()
    window.onYouTubeIframeAPIReady = () => resolve()
    const script = document.createElement('script')
    script.src = 'https://www.youtube.com/iframe_api'
    document.head.appendChild(script)
  })
  return youtubeApi
}

function YouTubeVideo({
  videoId,
  startAt,
  tracker,
}: {
  videoId: string
  startAt: number
  tracker: ReturnType<typeof useWatchTracker>
}) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let player: YTPlayer | undefined
    let timer: number | undefined
    let disposed = false
    void loadYouTubeApi().then(() => {
      if (disposed || !ref.current || !window.YT) return
      player = new window.YT.Player(ref.current, {
        videoId,
        host: 'https://www.youtube-nocookie.com',
        playerVars: { start: Math.floor(startAt), rel: 0, modestbranding: 1, playsinline: 1 },
        events: {
          onStateChange: (event: { data: number }) => {
            if (event.data !== 1) tracker.flush() // not playing
          },
        },
      })
      timer = window.setInterval(() => {
        if (player?.getPlayerState?.() === 1) tracker.tick(player.getCurrentTime())
        else tracker.reset()
      }, 1000)
    })
    return () => {
      disposed = true
      window.clearInterval(timer)
      tracker.flush()
      player?.destroy()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoId, startAt])

  return (
    <div className="aspect-video w-full bg-black [&>iframe]:size-full">
      <div ref={ref} />
    </div>
  )
}

type StreamPlayback = Exclude<Playback, { provider: 'telegram' }>

export function VideoPlayer({
  lessonId,
  playback,
  progress,
}: {
  lessonId: number
  playback: StreamPlayback
  progress: LessonProgress
}) {
  const tracker = useWatchTracker(lessonId, progress)
  const startAt = progress.completed ? 0 : progress.position_seconds

  useEffect(() => () => tracker.flush(), [tracker])

  return (
    <div className="overflow-hidden rounded-3xl shadow-card">
      {playback.provider === 'mux' ? (
        <MuxVideo
          playbackId={playback.playback_id}
          token={playback.token}
          startAt={startAt}
          tracker={tracker}
        />
      ) : (
        <YouTubeVideo videoId={playback.video_id} startAt={startAt} tracker={tracker} />
      )}
    </div>
  )
}
