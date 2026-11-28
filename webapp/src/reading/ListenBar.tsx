import clsx from 'clsx'
import { Pause, Play, RotateCcw, SkipForward, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { api, getAccessToken } from '@/lib/api'

const SPEEDS = [0.75, 1, 1.25, 1.5]
const API = `${import.meta.env.VITE_API_URL ?? ''}/api/v1`

interface Parts {
  parts: number
  texts: string[]
}

function read(key: string): { page: number; part: number } | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as { page: number; part: number }) : null
  } catch {
    return null
  }
}

function write(key: string, value: { page: number; part: number }): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* storage blocked: the position is simply not remembered */
  }
}

/**
 * Read & Listen. A page is read in short parts (a sentence or two each): the first part
 * is ready almost at once, and the next one is fetched while the current one plays.
 * One <audio> element is reused, so phones keep playing from part to part and page to page.
 */
export function ListenBar({
  assignmentId,
  page,
  lastPage,
  onPage,
  onClose,
}: {
  assignmentId: number
  page: number
  lastPage: number
  onPage(page: number): void
  onClose(): void
}) {
  const key = `ustozpro.listen.${assignmentId}`
  const [element] = useState<HTMLAudioElement | null>(() =>
    typeof Audio !== 'undefined' ? new Audio() : null,
  )
  const audio = useRef(element)
  const playRef = useRef<(n: number, i: number) => Promise<void>>(async () => undefined)
  const pages = useRef(new Map<number, Promise<Parts>>())
  const blobs = useRef(new Map<string, Promise<string>>())
  const speedRef = useRef(1)
  const pos = useRef<{ page: number; part: number } | null>(null)
  const [state, setState] = useState<'idle' | 'loading' | 'playing' | 'paused'>('idle')
  const [current, setCurrent] = useState<{
    page: number
    part: number
    total: number
    text: string
  } | null>(null)
  const [speed, setSpeed] = useState(1)
  const [error, setError] = useState('')

  const partsOf = useCallback(
    (n: number) => {
      let p = pages.current.get(n)
      if (!p) {
        p = api<Parts>(`/extensive/audio/${assignmentId}/${n}/parts`)
        pages.current.set(n, p)
        p.catch(() => pages.current.delete(n))
      }
      return p
    },
    [assignmentId],
  )

  const blobOf = useCallback(
    (n: number, i: number) => {
      const k = `${n}:${i}`
      let b = blobs.current.get(k)
      if (!b) {
        b = fetch(`${API}/extensive/audio/${assignmentId}/${n}/${i}.mp3`, {
          headers: { Authorization: `Bearer ${getAccessToken() ?? ''}` },
        }).then(async (res) => {
          if (!res.ok) throw new Error(res.status === 404 ? 'no_text' : 'audio')
          return URL.createObjectURL(await res.blob())
        })
        blobs.current.set(k, b)
        b.catch(() => blobs.current.delete(k))
      }
      return b
    },
    [assignmentId],
  )

  // Start making the audio of the page on screen as soon as the bar opens.
  useEffect(() => {
    void partsOf(page)
      .then((p) => (p.parts ? blobOf(page, 0) : null))
      .catch(() => undefined)
  }, [page, partsOf, blobOf])

  useEffect(() => {
    speedRef.current = speed
    if (audio.current) audio.current.playbackRate = speed
  }, [speed])

  useEffect(() => {
    const a = audio.current
    const urls = blobs.current
    return () => {
      a?.pause()
      urls.forEach((p) => void p.then((u) => URL.revokeObjectURL(u)).catch(() => undefined))
    }
  }, [])

  const play = useCallback(
    async (n: number, i: number): Promise<void> => {
      const a = audio.current
      if (!a) return
      setError('')
      setState('loading')
      try {
        const info = await partsOf(n)
        if (!info.parts) throw new Error('no_text')
        if (i >= info.parts) {
          // This page is done: go on to the next one.
          if (n < lastPage) {
            onPage(n + 1)
            return playRef.current(n + 1, 0)
          }
          setState('idle')
          return
        }
        const url = await blobOf(n, i)
        // Fetch what comes next while this part plays.
        if (i + 1 < info.parts) void blobOf(n, i + 1).catch(() => undefined)
        else if (n < lastPage)
          void partsOf(n + 1)
            .then(() => blobOf(n + 1, 0))
            .catch(() => undefined)
        pos.current = { page: n, part: i }
        write(key, pos.current)
        setCurrent({ page: n, part: i, total: info.parts, text: info.texts[i] ?? '' })
        a.src = url
        a.playbackRate = speedRef.current
        a.onended = () => void playRef.current(n, i + 1)
        await a.play()
        a.playbackRate = speedRef.current
        setState('playing')
      } catch (e) {
        setState('idle')
        setError(
          e instanceof Error && e.message === 'no_text'
            ? 'This page has no text to read aloud (it may be a picture).'
            : 'Audio is not available right now. Try again.',
        )
      }
    },
    [blobOf, partsOf, key, lastPage, onPage],
  )

  useEffect(() => {
    playRef.current = play
  }, [play])

  const toggle = () => {
    const a = audio.current
    if (!a) return
    if (state === 'playing') {
      a.pause()
      setState('paused')
      return
    }
    if (state === 'paused' && pos.current?.page === page) {
      void a.play().then(() => setState('playing'))
      return
    }
    const saved = read(key)
    void play(page, saved && saved.page === page ? saved.part : 0)
  }

  const back = () => {
    const a = audio.current
    const p = pos.current
    if (!a || !p) return
    if (a.currentTime > 2 || p.part === 0) a.currentTime = 0
    else void play(p.page, p.part - 1)
  }

  const otherPage = current !== null && current.page !== page && state !== 'idle'

  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur">
      <div className="mx-auto flex max-w-3xl flex-col gap-1.5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label={state === 'playing' ? 'Pause' : 'Play'}
            onClick={toggle}
            className="grid size-11 place-items-center rounded-full bg-brand-500 text-white"
          >
            {state === 'loading' ? (
              <span className="size-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
            ) : state === 'playing' ? (
              <Pause size={18} />
            ) : (
              <Play size={18} />
            )}
          </button>
          <button
            type="button"
            aria-label="Back"
            onClick={back}
            className="grid size-9 place-items-center rounded-full bg-brand-50 text-brand-700"
          >
            <RotateCcw size={16} />
          </button>
          <button
            type="button"
            aria-label="Next sentence"
            onClick={() => pos.current && void play(pos.current.page, pos.current.part + 1)}
            className="grid size-9 place-items-center rounded-full bg-brand-50 text-brand-700"
          >
            <SkipForward size={16} />
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-bold">
              {otherPage
                ? `Reading page ${current.page} · tap ▶ for page ${page}`
                : current
                  ? `Page ${current.page} · ${current.part + 1}/${current.total}`
                  : `Listen to page ${page}`}
            </p>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-brand-50">
              <div
                className="h-full rounded-full bg-brand-500 transition-[width]"
                style={{ width: `${current ? ((current.part + 1) / current.total) * 100 : 0}%` }}
              />
            </div>
          </div>
          <button
            type="button"
            aria-label="Close player"
            onClick={() => {
              audio.current?.pause()
              onClose()
            }}
            className="grid size-8 place-items-center rounded-full text-ink-soft"
          >
            <X size={16} />
          </button>
        </div>
        {current?.text && state !== 'idle' && (
          <p className="line-clamp-2 rounded-xl bg-amber-50 px-2.5 py-1.5 text-xs text-amber-950">
            {current.text}
          </p>
        )}
        <div className="flex items-center gap-1">
          {SPEEDS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSpeed(s)}
              className={clsx(
                'rounded-full px-2.5 py-0.5 text-[11px] font-bold',
                speed === s ? 'bg-brand-500 text-white' : 'bg-brand-50 text-brand-700',
              )}
            >
              {s}×
            </button>
          ))}
          {error && <span className="ml-2 text-[11px] text-rose-600">{error}</span>}
        </div>
      </div>
    </div>
  )
}
