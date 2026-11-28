/**
 * The PDF reader for reading tasks (pdf.js, inside the Mini App).
 *
 * While the student is actively reading, the reader measures how long each assigned
 * page is on screen and sends a heartbeat about every 15 seconds. The server decides
 * what counts: it credits time from its own clock and marks pages viewed and the task
 * completed. Time stops when the student pauses, leaves the app, the screen turns off,
 * the network drops, or nothing happens for a while.
 */
import { useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import {
  Bookmark,
  ChevronLeft,
  Headphones,
  Highlighter,
  Minus,
  Pause,
  Play,
  Plus,
} from 'lucide-react'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.js?url'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'

import { FullscreenButton } from '@/components/FullscreenButton'
import { Button, ProgressBar, Spinner } from '@/components/ui'
import { api, ApiError, getAccessToken, post } from '@/lib/api'
import { webApp } from '@/lib/telegram'

import { minutes, readingKeys, type ReadingProgress, type ReadingTask } from './api'
import { extKeys, useNotes, type Lookup, type Note } from './extensive'
import { ListenBar } from './ListenBar'
import { WordPopup } from './WordPopup'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

type PdfDoc = Awaited<ReturnType<typeof pdfjs.getDocument>['promise']>

const BEAT_EVERY_S = 15
const IDLE_AFTER_MS = 3 * 60_000 // no touch or scroll for this long = not reading
const ZOOMS = [0.75, 1, 1.25, 1.5, 2, 2.5]

interface BeatPayload {
  seq: number
  page: number | null
  pages: Record<number, number>
  active: boolean
}

async function loadPdf(id: number): Promise<PdfDoc> {
  const base = `${import.meta.env.VITE_API_URL ?? ''}/api/v1`
  // Range requests: pdf.js fetches only the parts of the file it needs, so the first
  // page of a big book shows in a moment instead of after the whole file downloads.
  // isEvalSupported: never run code embedded in a PDF.
  try {
    return await pdfjs.getDocument({
      url: `${base}/reading/assignments/${id}/file`,
      httpHeaders: { Authorization: `Bearer ${getAccessToken() ?? ''}` },
      rangeChunkSize: 262144,
      disableAutoFetch: true,
      disableStream: false,
      isEvalSupported: false,
    }).promise
  } catch (e) {
    const status = (e as { status?: number }).status
    if (status === 404 || status === 403) throw new ApiError(status, 'file')
    // Fallback: download the whole file once.
    const res = await fetch(`${base}/reading/assignments/${id}/file`, {
      headers: { Authorization: `Bearer ${getAccessToken() ?? ''}` },
    })
    if (!res.ok) throw new ApiError(res.status, 'file')
    const data = new Uint8Array(await res.arrayBuffer())
    return pdfjs.getDocument({ data, isEvalSupported: false }).promise
  }
}

/** Meanings of a page's words, fetched before the student taps one. */
async function prefetchWords(
  words: string[],
  client: ReturnType<typeof useQueryClient>,
  retry = true,
): Promise<void> {
  try {
    const res = await post<{ words: Record<string, Lookup>; pending: number }>(
      '/extensive/lookup/prefetch',
      { words },
    )
    for (const [form, entry] of Object.entries(res.words)) {
      client.setQueryData(['extensive', 'lookup', form], entry)
    }
    // Unknown words are being looked up by the AI: collect them a little later.
    if (res.pending && retry)
      window.setTimeout(() => void prefetchWords(words, client, false), 7000)
  } catch {
    /* a tap still looks the word up on its own */
  }
}

export default function ReaderPage() {
  const id = Number(useParams().id)
  const navigate = useNavigate()
  const client = useQueryClient()

  const [task, setTask] = useState<ReadingTask | null>(null)
  const [progress, setProgress] = useState<ReadingProgress | null>(null)
  const [pdf, setPdf] = useState<PdfDoc | null>(null)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  const [paused, setPaused] = useState(false)
  const [idle, setIdle] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [shownSeconds, setShownSeconds] = useState(0)
  const [currentPage, setCurrentPage] = useState<number | null>(null)
  const [offline, setOffline] = useState(!navigator.onLine)
  const [celebrate, setCelebrate] = useState(false)
  const [width, setWidth] = useState(360)
  const [lookup, setLookup] = useState<{ word: string; context: string } | null>(null)
  const [selection, setSelection] = useState<{
    page: number
    quote: string
    span: [number, number]
  } | null>(null)
  const [noteFor, setNoteFor] = useState<{
    page: number
    quote: string
    span: [number, number]
  } | null>(null)
  const [noteText, setNoteText] = useState('')
  const [listening, setListening] = useState(false)
  const [toast, setToast] = useState('')
  const [params] = useSearchParams()
  const wantedPage = Number(params.get('page')) || null

  const sessionKey = useRef<string | null>(null)
  const seq = useRef(0)
  const queue = useRef<BeatPayload[]>([])
  const sending = useRef(false)
  const pending = useRef(new Map<number, number>())
  const visible = useRef(new Map<number, number>()) // page -> how much of it is on screen
  const rendered = useRef(new Set<number>())
  const lastTick = useRef(0)
  const lastInteraction = useRef(0)
  const sinceBeat = useRef(0)
  const unsynced = useRef(0)
  const wasActive = useRef(false)
  const wasCompleted = useRef(false)
  const pausedRef = useRef(false)
  const scrolledToStart = useRef(false)
  const box = useRef<HTMLDivElement>(null)
  const observer = useRef<IntersectionObserver | null>(null)
  const pageEls = useRef(new Map<number, HTMLDivElement>())
  const serverSeconds = useRef(0)
  const currentPageRef = useRef<number | null>(null)

  useEffect(() => {
    pausedRef.current = paused || idle || conflict
  }, [paused, idle, conflict])

  // --- start a sitting and load the PDF -------------------------------------------------
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const res = await post<ReadingTask & { session: string }>(
          `/reading/assignments/${id}/sessions`,
        )
        if (cancelled) return
        sessionKey.current = res.session
        seq.current = 0
        setTask(res)
        setProgress(res.progress)
        serverSeconds.current = res.progress.active_seconds
        setShownSeconds(res.progress.active_seconds)
        wasCompleted.current = res.progress.status === 'completed'
        const start =
          wantedPage && wantedPage >= res.start_page && wantedPage <= res.end_page
            ? wantedPage
            : res.progress.current_page
        currentPageRef.current = start
        setCurrentPage(start)
        const doc = await loadPdf(id)
        if (!cancelled) setPdf(doc)
      } catch (e) {
        if (!cancelled) setError(e instanceof ApiError && e.status === 404 ? 'not_found' : 'load')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [id, wantedPage])

  // --- heartbeats -------------------------------------------------------------------------
  const sendNext = useCallback(async () => {
    if (sending.current || !queue.current.length || !sessionKey.current) return
    sending.current = true
    const payload = queue.current[0]
    try {
      const res = await post<ReadingProgress & { counted: boolean }>(
        `/reading/sessions/${sessionKey.current}/beat`,
        payload,
        { keepalive: true },
      )
      queue.current.shift()
      serverSeconds.current = res.active_seconds
      unsynced.current = sinceBeat.current // only what was read after this beat
      setProgress(res)
      if (res.status === 'completed' && !wasCompleted.current) {
        wasCompleted.current = true
        setCelebrate(true)
        void client.invalidateQueries({ queryKey: readingKeys.list }) // also the Library
      }
      setOffline(false)
    } catch (e) {
      if (e instanceof ApiError && (e.status === 409 || e.status === 404)) {
        queue.current = []
        setConflict(true) // opened somewhere else: this sitting no longer counts
      } else {
        setOffline(true) // kept in the queue and sent again (same number: never twice)
      }
    } finally {
      sending.current = false
    }
  }, [client])

  const beat = useCallback(
    (active: boolean) => {
      const pages: Record<number, number> = {}
      pending.current.forEach((s, p) => {
        if (s > 0) pages[p] = Math.round(s * 10) / 10
      })
      pending.current.clear()
      seq.current += 1
      queue.current.push({ seq: seq.current, page: currentPageRef.current, pages, active })
      sinceBeat.current = 0
      void sendNext()
    },
    [sendNext],
  )

  // One clock for everything: measures visible pages and decides when to send.
  useEffect(() => {
    if (!pdf) return
    lastTick.current = performance.now()
    lastInteraction.current = Date.now()
    const timer = window.setInterval(() => {
      const now = performance.now()
      const dt = Math.min((now - lastTick.current) / 1000, 2)
      lastTick.current = now
      const isIdle = Date.now() - lastInteraction.current > IDLE_AFTER_MS
      if (isIdle && !pausedRef.current) setIdle(true)
      const active =
        !pausedRef.current && !isIdle && document.visibilityState === 'visible' && navigator.onLine

      if (active) {
        if (!wasActive.current) beat(false) // coming back: the gap is not counted
        visible.current.forEach((share, page) => {
          if (share > 0 && rendered.current.has(page)) {
            pending.current.set(page, (pending.current.get(page) ?? 0) + dt)
          }
        })
        sinceBeat.current += dt
        unsynced.current += dt
        if (sinceBeat.current >= BEAT_EVERY_S) beat(true)
      } else if (wasActive.current) {
        beat(true) // stopping: send what was read up to now
      }
      wasActive.current = active
      if (queue.current.length) void sendNext() // retry after a network problem
      setShownSeconds(serverSeconds.current + (active ? unsynced.current : 0))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [pdf, beat, sendNext])

  // Leaving the app (Telegram goes to the background, the screen locks): send at once.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden' && wasActive.current) {
        wasActive.current = false
        beat(true)
      }
    }
    const onOnline = () => setOffline(!navigator.onLine)
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOnline)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOnline)
    }
  }, [beat])

  // Closing the reader: send the last part.
  useEffect(
    () => () => {
      if (wasActive.current) beat(true)
    },
    [beat],
  )

  // Any touch, scroll or key counts as activity.
  useEffect(() => {
    const touch = () => {
      lastInteraction.current = Date.now()
    }
    const events = ['scroll', 'touchstart', 'pointerdown', 'keydown', 'wheel'] as const
    events.forEach((e) => window.addEventListener(e, touch, { passive: true }))
    return () => events.forEach((e) => window.removeEventListener(e, touch))
  }, [])

  // Telegram's back button.
  useEffect(() => {
    const back = webApp?.BackButton
    if (!back) return
    const go = () => navigate(-1)
    back.show()
    back.onClick(go)
    return () => back.offClick(go)
  }, [navigate])

  // --- which pages are on screen ------------------------------------------------------------
  useEffect(() => {
    observer.current = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const page = Number((entry.target as HTMLElement).dataset.page)
          const ofPage = entry.intersectionRatio
          const ofScreen = entry.intersectionRect.height / Math.max(1, window.innerHeight)
          // "On screen" = at least half of the page, or the page fills half the screen.
          visible.current.set(page, ofPage >= 0.5 || ofScreen >= 0.5 ? ofScreen : 0)
        }
        let best: number | null = null
        let bestShare = 0
        visible.current.forEach((share, page) => {
          if (share > bestShare) {
            best = page
            bestShare = share
          }
        })
        if (best !== null && best !== currentPageRef.current) {
          currentPageRef.current = best
          setCurrentPage(best)
        }
      },
      { threshold: [0, 0.25, 0.5, 0.75, 1] },
    )
    pageEls.current.forEach((el) => observer.current?.observe(el))
    return () => observer.current?.disconnect()
  }, [])

  const register = useCallback((page: number, el: HTMLDivElement | null) => {
    const old = pageEls.current.get(page)
    if (old) observer.current?.unobserve(old)
    if (el) {
      pageEls.current.set(page, el)
      observer.current?.observe(el)
    } else {
      pageEls.current.delete(page)
      visible.current.delete(page)
    }
  }, [])

  useEffect(() => {
    const measure = () => setWidth(Math.min((box.current?.clientWidth ?? 376) - 16, 900))
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [pdf])

  const prefetched = useRef(new Set<number>())
  const onWords = useCallback(
    (page: number, words: string[]) => {
      if (prefetched.current.has(page) || !words.length) return
      prefetched.current.add(page)
      void prefetchWords(words, client)
    },
    [client],
  )

  const onRendered = useCallback(
    (page: number) => {
      rendered.current.add(page)
      // Resume where the student stopped (once, after that page has its real size).
      if (!scrolledToStart.current && page === currentPageRef.current && task) {
        scrolledToStart.current = true
        if (page !== task.start_page) pageEls.current.get(page)?.scrollIntoView()
      }
    },
    [task],
  )

  // --- notes, highlights, tap-to-translate ---------------------------------------------------
  const materialId = task?.material_id ?? 0
  const notes = useNotes(materialId || undefined)
  const { marks, bookmarks } = useMemo(() => {
    const marks = new Map<number, [number, number][]>()
    const bookmarks = new Set<number>()
    for (const n of notes.data ?? []) {
      if (n.kind === 'bookmark') bookmarks.add(n.page)
      else if (n.span) marks.set(n.page, [...(marks.get(n.page) ?? []), n.span])
    }
    return { marks, bookmarks }
  }, [notes.data])
  const refreshNotes = () => client.invalidateQueries({ queryKey: ['extensive', 'notes'] })

  const flash = (text: string) => {
    setToast(text)
    window.setTimeout(() => setToast(''), 2200)
  }

  const toggleBookmark = async () => {
    const page = currentPageRef.current
    if (!page || !materialId) return
    const existing = (notes.data ?? []).find((n) => n.kind === 'bookmark' && n.page === page)
    if (existing) {
      await api(`/extensive/notes/${existing.id}`, { method: 'DELETE' })
      flash('Bookmark removed')
    } else {
      await post<Note>('/extensive/notes', { material_id: materialId, page, kind: 'bookmark' })
      flash(`Page ${page} bookmarked`)
    }
    void refreshNotes()
  }

  const saveHighlight = async (
    sel: { page: number; quote: string; span: [number, number] },
    note = '',
  ) => {
    await post<Note>('/extensive/notes', {
      material_id: materialId,
      page: sel.page,
      kind: 'highlight',
      quote: sel.quote.slice(0, 2000),
      note,
      span: sel.span,
    })
    window.getSelection()?.removeAllRanges()
    setSelection(null)
    flash(note ? 'Note saved' : 'Highlighted')
    void refreshNotes()
    void client.invalidateQueries({ queryKey: extKeys.stats })
  }

  // A tap on a word opens its meaning; a selection offers Highlight / Note.
  const onTextTap = useCallback((e: React.MouseEvent) => {
    const sel = window.getSelection()
    if (sel && !sel.isCollapsed && sel.toString().trim().length > 1) return
    const target = e.target as HTMLElement
    if (!target.closest('.textLayer')) return
    const doc = document as Document & {
      caretRangeFromPoint?(x: number, y: number): Range | null
      caretPositionFromPoint?(x: number, y: number): { offsetNode: Node; offset: number } | null
    }
    let node: Node | null = null
    let offset = 0
    if (doc.caretRangeFromPoint) {
      const r = doc.caretRangeFromPoint(e.clientX, e.clientY)
      node = r?.startContainer ?? null
      offset = r?.startOffset ?? 0
    } else if (doc.caretPositionFromPoint) {
      const p = doc.caretPositionFromPoint(e.clientX, e.clientY)
      node = p?.offsetNode ?? null
      offset = p?.offset ?? 0
    }
    const text =
      node?.nodeType === Node.TEXT_NODE ? (node.textContent ?? '') : (target.textContent ?? '')
    if (node?.nodeType !== Node.TEXT_NODE) offset = Math.floor(text.length / 2)
    let a = offset
    let b = offset
    // Letters of any script: books may be in Turkish, Korean, Russian…
    while (a > 0 && /[\p{L}\p{M}'’-]/u.test(text[a - 1])) a--
    while (b < text.length && /[\p{L}\p{M}'’-]/u.test(text[b])) b++
    const word = text.slice(a, b).replace(/^['’-]+|['’-]+$/g, '')
    if (!/\p{L}/u.test(word) || (word.length < 2 && /[A-Za-z]/.test(word))) return
    setLookup({ word, context: text })
  }, [])

  useEffect(() => {
    const onChange = () => {
      const sel = window.getSelection()
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
        setSelection(null)
        return
      }
      const quote = sel.toString().replace(/\s+/g, ' ').trim()
      const holder = (n: Node | null) =>
        ((n?.nodeType === Node.ELEMENT_NODE ? n : n?.parentElement) as HTMLElement | null)?.closest(
          '[data-i]',
        ) as HTMLElement | null
      const start = holder(sel.anchorNode)
      const end = holder(sel.focusNode)
      const pageEl = start?.closest('[data-page]') as HTMLElement | null
      if (
        !start ||
        !end ||
        !pageEl ||
        quote.length < 2 ||
        !end.closest(`[data-page="${pageEl.dataset.page}"]`)
      ) {
        setSelection(null)
        return
      }
      const i = Number(start.dataset.i)
      const j = Number(end.dataset.i)
      setSelection({
        page: Number(pageEl.dataset.page),
        quote,
        span: [Math.min(i, j), Math.max(i, j)],
      })
    }
    document.addEventListener('selectionchange', onChange)
    return () => document.removeEventListener('selectionchange', onChange)
  }, [])

  // --- screens ------------------------------------------------------------------------------
  if (error)
    return (
      <div className="grid min-h-dvh place-items-center p-6 text-center">
        <div className="card flex flex-col gap-3 p-6">
          <p className="font-bold">
            {error === 'not_found'
              ? 'This reading task is not available.'
              : 'The book could not be opened. Check your connection and try again.'}
          </p>
          <Button variant="soft" onClick={() => navigate(-1)}>
            Back
          </Button>
        </div>
      </div>
    )
  if (!task || !progress || !pdf) return <Spinner />

  const pages = Array.from(
    { length: task.end_page - task.start_page + 1 },
    (_, i) => task.start_page + i,
  )
  const viewed = new Set(progress.viewed_pages)
  const timePart = Math.min(1, shownSeconds / Math.max(1, progress.min_seconds))
  const pagePart = progress.pages_viewed / Math.max(1, progress.pages_total)
  const stopped = paused || idle

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-[var(--fs-top)] z-20 border-b border-line bg-surface/95 px-3 pt-2 pb-2 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center gap-2">
          <button
            type="button"
            aria-label="Back"
            onClick={() => navigate(-1)}
            className="grid size-9 place-items-center rounded-full bg-brand-50 text-brand-700"
          >
            <ChevronLeft size={20} />
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-extrabold">{task.title}</p>
            <p className="text-[11px] text-ink-soft">
              Page {currentPage ?? task.start_page} · {progress.pages_viewed}/{progress.pages_total}{' '}
              viewed
            </p>
          </div>
          <span
            className={clsx(
              'rounded-full px-2.5 py-1 text-sm font-extrabold tabular-nums',
              stopped ? 'bg-amber-100 text-amber-700' : 'bg-brand-100 text-brand-700',
            )}
            title="Active reading time / minimum"
          >
            ⏱ {minutes(shownSeconds)}
            {progress.min_seconds > 0 && (
              <span className="text-[11px] font-bold opacity-70">
                /{Math.round(progress.min_seconds / 60)}m
              </span>
            )}
          </span>
          <button
            type="button"
            aria-label="Bookmark this page"
            onClick={() => void toggleBookmark()}
            className={clsx(
              'grid size-9 place-items-center rounded-full',
              currentPage && bookmarks.has(currentPage)
                ? 'bg-amber-400 text-white'
                : 'bg-brand-50 text-brand-700',
            )}
          >
            <Bookmark size={18} />
          </button>
          <button
            type="button"
            aria-label="Read and listen"
            onClick={() => setListening((v) => !v)}
            className={clsx(
              'grid size-9 place-items-center rounded-full',
              listening ? 'bg-brand-500 text-white' : 'bg-brand-50 text-brand-700',
            )}
          >
            <Headphones size={18} />
          </button>
          <FullscreenButton />
          <button
            type="button"
            aria-label={paused ? 'Resume' : 'Pause'}
            onClick={() => {
              lastInteraction.current = Date.now()
              setIdle(false)
              setPaused((p) => !p)
            }}
            className="grid size-9 place-items-center rounded-full bg-brand-500 text-white"
          >
            {stopped ? <Play size={18} /> : <Pause size={18} />}
          </button>
        </div>
        <div className="mx-auto mt-2 flex max-w-3xl items-center gap-2">
          <div className="flex-1">
            <ProgressBar value={Math.round(((pagePart + timePart) / 2) * 100)} />
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Zoom out"
              disabled={zoom <= ZOOMS[0]}
              onClick={() => setZoom(ZOOMS[Math.max(0, ZOOMS.indexOf(zoom) - 1)])}
              className="grid size-7 place-items-center rounded-full bg-brand-50 text-brand-700 disabled:opacity-40"
            >
              <Minus size={14} />
            </button>
            <span className="w-10 text-center text-[11px] font-bold">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              aria-label="Zoom in"
              disabled={zoom >= ZOOMS[ZOOMS.length - 1]}
              onClick={() => setZoom(ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(zoom) + 1)])}
              className="grid size-7 place-items-center rounded-full bg-brand-50 text-brand-700 disabled:opacity-40"
            >
              <Plus size={14} />
            </button>
          </div>
        </div>
        {(offline || conflict) && (
          <p className="mx-auto mt-2 max-w-3xl rounded-xl bg-amber-50 px-3 py-1.5 text-xs text-amber-800">
            {conflict
              ? 'This book was opened somewhere else. Reopen it here to keep counting.'
              : 'No connection. Your reading is saved and will be sent when you are back online.'}
          </p>
        )}
      </header>

      <div
        ref={box}
        onClick={onTextTap}
        className={clsx(
          'mx-auto w-full max-w-3xl flex-1 overflow-x-auto px-2 py-3',
          listening && 'pb-32',
        )}
      >
        <div className="flex flex-col items-center gap-3" style={{ width: width * zoom }}>
          {pages.map((n) => (
            <PageView
              key={n}
              pdf={pdf}
              page={n}
              width={width * zoom}
              viewed={viewed.has(n)}
              marks={marks.get(n)}
              bookmarked={bookmarks.has(n)}
              register={register}
              onRendered={onRendered}
              onWords={onWords}
            />
          ))}
        </div>
        <p className="py-6 text-center text-xs text-ink-soft">
          End of the assigned pages ({task.start_page}–{task.end_page}).
        </p>
      </div>

      {lookup && (
        <WordPopup
          word={lookup.word}
          context={lookup.context}
          materialId={task.material_id}
          onClose={() => setLookup(null)}
        />
      )}

      {selection && !lookup && (
        <div className="fixed inset-x-0 bottom-24 z-40 flex justify-center px-4">
          <div className="card flex gap-1 p-1.5 shadow-2xl ring-1 ring-line">
            <button
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => void saveHighlight(selection)}
              className="flex items-center gap-1.5 rounded-full bg-amber-300 px-3 py-2 text-sm font-bold text-amber-950"
            >
              <Highlighter size={16} /> Highlight
            </button>
            <button
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => {
                setNoteFor(selection)
                setNoteText('')
              }}
              className="rounded-full bg-brand-500 px-3 py-2 text-sm font-bold text-white"
            >
              + Note
            </button>
          </div>
        </div>
      )}

      {noteFor && (
        <div className="fixed inset-0 z-50 grid place-items-end bg-ink/30 p-3 sm:place-items-center">
          <div className="card flex w-full max-w-md flex-col gap-2 p-4">
            <p className="text-sm font-bold">Your note</p>
            <p className="line-clamp-3 rounded-xl bg-amber-50 p-2 text-xs italic">
              “{noteFor.quote}”
            </p>
            <textarea
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              rows={3}
              autoFocus
              maxLength={2000}
              placeholder="What do you think about this part?"
              className="rounded-2xl border-2 border-line p-3 text-sm outline-none focus:border-brand-400"
            />
            <div className="flex gap-2">
              <Button
                onClick={() => {
                  void saveHighlight(noteFor, noteText.trim())
                  setNoteFor(null)
                }}
              >
                Save
              </Button>
              <Button variant="soft" onClick={() => setNoteFor(null)}>
                Cancel
              </Button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed inset-x-0 top-24 z-50 flex justify-center">
          <span className="rounded-full bg-ink/85 px-4 py-2 text-sm font-semibold text-white">
            {toast}
          </span>
        </div>
      )}

      {listening && (
        <ListenBar
          assignmentId={task.id}
          page={currentPage ?? task.start_page}
          lastPage={task.end_page}
          onPage={(n) => pageEls.current.get(n)?.scrollIntoView({ behavior: 'smooth' })}
          onClose={() => setListening(false)}
        />
      )}

      {stopped && !celebrate && (
        <div className="fixed inset-0 z-30 grid place-items-center bg-ink/40 p-6 backdrop-blur-sm">
          <div className="card flex w-full max-w-xs flex-col items-center gap-3 p-6 text-center">
            <span className="text-4xl">{idle ? '👀' : '⏸️'}</span>
            <p className="text-lg font-extrabold">{idle ? 'Are you still reading?' : 'Paused'}</p>
            <p className="text-sm text-ink-soft">The timer is stopped.</p>
            <Button
              onClick={() => {
                lastInteraction.current = Date.now()
                setIdle(false)
                setPaused(false)
              }}
            >
              Resume reading
            </Button>
          </div>
        </div>
      )}

      {conflict && (
        <div className="fixed inset-x-0 bottom-0 z-30 p-4">
          <Button onClick={() => window.location.reload()}>Continue reading here</Button>
        </div>
      )}

      {celebrate && (
        <div className="fixed inset-0 z-40 grid place-items-center bg-ink/40 p-6 backdrop-blur-sm">
          <div className="card flex w-full max-w-sm flex-col items-center gap-3 p-6 text-center">
            <span className="text-5xl">🎉</span>
            <p className="text-xl font-extrabold">Great job!</p>
            <p className="text-sm text-ink-soft">You have completed this reading task.</p>
            <div className="grid w-full grid-cols-2 gap-2">
              <div className="rounded-2xl bg-brand-50 p-3">
                <p className="text-xl font-extrabold text-brand-700">
                  {progress.pages_viewed}/{progress.pages_total}
                </p>
                <p className="text-[11px] text-ink-soft">Pages viewed</p>
              </div>
              <div className="rounded-2xl bg-brand-50 p-3">
                <p className="text-xl font-extrabold text-brand-700">
                  {minutes(progress.active_seconds)}
                </p>
                <p className="text-[11px] text-ink-soft">Active reading time</p>
              </div>
            </div>
            <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-700">
              Completed ✓
            </span>
            <Link to={`/reading/book/${task.material_id}`} className="w-full">
              <Button>✍️ Reading journal & quiz</Button>
            </Link>
            <Button variant="soft" onClick={() => navigate('/reading', { replace: true })}>
              Back to My Reading
            </Button>
            <button
              type="button"
              onClick={() => setCelebrate(false)}
              className="text-sm font-bold text-brand-600"
            >
              Keep reading
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

/** One PDF page, drawn only when it comes close to the screen. */
function PageView({
  pdf,
  page,
  width,
  viewed,
  marks,
  bookmarked,
  register,
  onRendered,
  onWords,
}: {
  pdf: PdfDoc
  page: number
  width: number
  viewed: boolean
  marks?: [number, number][]
  bookmarked: boolean
  register(page: number, el: HTMLDivElement | null): void
  onRendered(page: number): void
  onWords(page: number, words: string[]): void
}) {
  const holder = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const textBox = useRef<HTMLDivElement>(null)
  const [ratio, setRatio] = useState(1.414)
  const [near, setNear] = useState(false)
  const [drawn, setDrawn] = useState(false)
  const [textReady, setTextReady] = useState(0)

  // Highlights: colour the text-layer items the student marked.
  useEffect(() => {
    const layer = textBox.current
    if (!layer) return
    layer.querySelectorAll<HTMLElement>('[data-i]').forEach((el) => {
      const i = Number(el.dataset.i)
      el.classList.toggle('hl', Boolean(marks?.some(([a, b]) => i >= a && i <= b)))
    })
  }, [marks, textReady])

  useEffect(() => {
    register(page, holder.current)
    return () => register(page, null)
  }, [page, register])

  useEffect(() => {
    const el = holder.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), {
      rootMargin: '800px 0px',
    })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  useEffect(() => {
    if (!near) return
    let cancelled = false
    let task: { cancel(): void; promise: Promise<unknown> } | null = null
    ;(async () => {
      const p = await pdf.getPage(page)
      if (cancelled || !canvas.current) return
      const base = p.getViewport({ scale: 1 })
      setRatio(base.height / base.width)
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const viewport = p.getViewport({ scale: (width / base.width) * dpr })
      const c = canvas.current
      c.width = Math.floor(viewport.width)
      c.height = Math.floor(viewport.height)
      const ctx = c.getContext('2d')
      if (!ctx) return
      task = p.render({ canvasContext: ctx, viewport })
      try {
        await task.promise
        if (!cancelled) {
          setDrawn(true)
          onRendered(page)
        }
      } catch {
        return /* cancelled by a zoom change */
      }
      // The text layer: invisible words over the picture, for tapping and selecting.
      const layer = textBox.current
      if (!layer || cancelled) return
      try {
        const cssViewport = p.getViewport({ scale: width / base.width })
        const content = await p.getTextContent()
        if (cancelled) return
        layer.replaceChildren()
        layer.style.setProperty('--scale-factor', String(cssViewport.scale))
        await pdfjs.renderTextLayer({
          textContentSource: content,
          container: layer,
          viewport: cssViewport,
        }).promise
        layer.querySelectorAll('span:not(.markedContent)').forEach((el, i) => {
          ;(el as HTMLElement).dataset.i = String(i)
        })
        setTextReady((n) => n + 1)
        const text = content.items.map((item) => ('str' in item ? item.str : '')).join(' ')
        onWords(page, [...new Set(text.toLowerCase().match(/\p{L}[\p{L}\p{M}'’-]{1,}/gu) ?? [])])
      } catch {
        /* no text on this page (a scan): reading still works */
      }
    })()
    return () => {
      cancelled = true
      task?.cancel()
    }
  }, [near, pdf, page, width, onRendered, onWords])

  return (
    <div
      ref={holder}
      data-page={page}
      className="relative overflow-hidden rounded-lg bg-white shadow-card"
      style={{ width, height: width * ratio }}
    >
      <canvas ref={canvas} className="block h-full w-full" />
      <div ref={textBox} className="textLayer" />
      {!drawn && (
        <div className="absolute inset-0 grid place-items-center text-sm text-ink-soft">
          Page {page}
        </div>
      )}
      <span
        className={clsx(
          'absolute top-2 right-2 rounded-full px-2 py-0.5 text-[10px] font-bold',
          viewed ? 'bg-emerald-500 text-white' : 'bg-ink/60 text-white',
        )}
      >
        {page}
        {viewed ? ' ✓' : ''}
      </span>
      {bookmarked && (
        <span className="absolute top-0 left-3 z-[3] text-2xl leading-none text-amber-400">🔖</span>
      )}
    </div>
  )
}
