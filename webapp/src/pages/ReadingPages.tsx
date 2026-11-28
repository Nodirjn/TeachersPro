import clsx from 'clsx'
import { BookOpenText, CheckCircle2, Clock, FileText } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'

import { PageHeader } from '@/components/layout'
import { Button, EmptyState, ErrorState, ProgressBar, Segmented, Skeleton } from '@/components/ui'
import { post } from '@/lib/api'
import { ReadingDashboard } from '@/pages/ExtensivePages'
import { BookCover } from '@/reading/Cover'
import {
  dueText,
  minutes,
  STATUS_LABEL,
  STATUS_TONE,
  useLibrary,
  useReadingList,
  useReadingTask,
  type LibraryBook,
  type ReadingTask,
} from '@/reading/api'

function percent(t: ReadingTask): number {
  const p = t.progress
  const pages = p.pages_total ? p.pages_viewed / p.pages_total : 0
  const time = p.min_seconds ? Math.min(1, p.active_seconds / p.min_seconds) : 1
  return Math.round(((pages + time) / 2) * 100)
}

function TaskCard({ task }: { task: ReadingTask }) {
  const p = task.progress
  return (
    <Link
      to={`/reading/${task.id}`}
      className="card pressable flex min-w-0 gap-3.5 overflow-hidden p-3"
    >
      <BookCover path={`/reading/covers/${task.material_id}`} className="h-[88px] w-[64px]" />
      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="flex items-start gap-2">
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 text-[15px] leading-snug font-bold [overflow-wrap:anywhere]">
              {task.title}
            </span>
            <span className="block truncate text-xs text-ink-soft">
              {task.author ? `${task.author} · ` : ''}
              {task.level} · Pages {task.start_page}–{task.end_page}
            </span>
          </span>
          <span
            className={clsx(
              'shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold',
              STATUS_TONE[p.status],
            )}
          >
            {STATUS_LABEL[p.status]}
          </span>
        </span>
        <ProgressBar value={percent(task)} />
        <span className="flex justify-between text-[11px] text-ink-soft">
          <span>
            {p.pages_viewed}/{p.pages_total} pages · {minutes(p.active_seconds)} /{' '}
            {Math.round(p.min_seconds / 60)} min
          </span>
          <span>{dueText(task.deadline)}</span>
        </span>
      </span>
    </Link>
  )
}

const LEVELS = ['All', 'A1', 'A2', 'B1', 'B2', 'C1'] as const

function BookCard({ book }: { book: LibraryBook }) {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const p = book.progress
  const open = async () => {
    setBusy(true)
    try {
      const res = await post<{ assignment_id: number }>(`/reading/library/${book.material_id}/open`)
      navigate(`/reading/${res.assignment_id}/read`)
    } finally {
      setBusy(false)
    }
  }
  const started = p && p.status !== 'assigned'
  const finished = p?.status === 'completed'
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => void open()}
      className="card pressable flex w-full min-w-0 items-stretch gap-3.5 overflow-hidden p-3 text-left disabled:opacity-60"
    >
      <BookCover path={`/reading/covers/${book.material_id}`} className="h-[88px] w-[64px]" />
      <span className="flex min-w-0 flex-1 flex-col justify-center gap-1">
        <span className="line-clamp-2 text-[15px] leading-snug font-bold [overflow-wrap:anywhere]">
          {book.title}
        </span>
        <span className="flex items-center gap-1.5 text-xs text-ink-soft">
          <span className="rounded-md bg-brand-100 px-1.5 py-px text-[11px] font-bold text-brand-700">
            {book.level}
          </span>
          <span className="truncate">
            {book.author ? `${book.author} · ` : ''}
            {book.total_pages} pages
          </span>
        </span>
        {started && p && (
          <span className="mt-1 flex items-center gap-2">
            <span className="flex-1">
              <ProgressBar
                value={Math.round((p.pages_viewed / Math.max(1, p.pages_total)) * 100)}
              />
            </span>
            <span
              className={clsx(
                'shrink-0 text-[11px] font-bold',
                finished ? 'text-emerald-600' : 'text-sky-600',
              )}
            >
              {finished ? 'Finished ✓' : `${p.pages_viewed}/${p.pages_total}`}
            </span>
          </span>
        )}
      </span>
    </button>
  )
}

function Library() {
  const query = useLibrary()
  const [level, setLevel] = useState<(typeof LEVELS)[number]>('All')
  if (query.isPending) return <Skeleton className="h-64" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const books = query.data.filter((b) => level === 'All' || b.level === level)
  const levels = LEVELS.filter((l) => l === 'All' || query.data.some((b) => b.level === l))
  if (!query.data.length)
    return (
      <EmptyState
        icon={BookOpenText}
        title="The library is empty"
        text="Your teacher will add books here soon."
      />
    )
  return (
    <div className="flex flex-col gap-2.5">
      {levels.length > 2 && (
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {levels.map((l) => (
            <button
              key={l}
              type="button"
              onClick={() => setLevel(l)}
              className={clsx(
                'shrink-0 rounded-full px-3.5 py-1.5 text-sm font-bold',
                level === l ? 'bg-brand-500 text-white' : 'bg-white text-brand-700',
              )}
            >
              {l}
            </button>
          ))}
        </div>
      )}
      <div className="grid gap-2.5 md:grid-cols-2 lg:grid-cols-3">
        {books.map((b) => (
          <BookCard key={b.material_id} book={b} />
        ))}
      </div>
    </div>
  )
}

/** Reading: the teacher's tasks and the Library of every book. */
export function ReadingListPage() {
  const query = useReadingList()
  const tasks = query.data ?? []
  const [tab, setTab] = useState<'tasks' | 'library' | null>(null)
  const shown = tab ?? (tasks.some((t) => t.progress.status !== 'completed') ? 'tasks' : 'library')
  const open = tasks.filter((t) => t.progress.status !== 'completed')
  const done = tasks.filter((t) => t.progress.status === 'completed')
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Reading" />
      <ReadingDashboard />
      <Segmented<'tasks' | 'library'>
        value={shown}
        onChange={setTab}
        options={[
          { value: 'library', label: 'Library' },
          { value: 'tasks', label: `My tasks${open.length ? ` (${open.length})` : ''}` },
        ]}
      />
      {shown === 'library' ? (
        <Library />
      ) : query.isPending ? (
        <Skeleton className="h-64" />
      ) : query.error ? (
        <ErrorState error={query.error} onRetry={query.refetch} />
      ) : (
        <>
          {tasks.length === 0 && (
            <EmptyState
              icon={FileText}
              title="No tasks yet"
              text="When your teacher gives you a reading task, it will be here. You can read any book in the Library."
            />
          )}
          {open.length > 0 && (
            <section className="flex flex-col gap-2.5">
              <h2 className="px-1 font-extrabold">To read ({open.length})</h2>
              <div className="grid gap-2.5 md:grid-cols-2 lg:grid-cols-3">
                {open.map((t) => (
                  <TaskCard key={t.id} task={t} />
                ))}
              </div>
            </section>
          )}
          {done.length > 0 && (
            <section className="flex flex-col gap-2.5">
              <h2 className="px-1 font-extrabold">Completed ({done.length})</h2>
              <div className="grid gap-2.5 md:grid-cols-2 lg:grid-cols-3">
                {done.map((t) => (
                  <TaskCard key={t.id} task={t} />
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  )
}

/** One reading task: what to read, how long, and the Start button. */
export function ReadingTaskPage() {
  const id = Number(useParams().id)
  const query = useReadingTask(id)
  if (query.isPending) return <Skeleton className="h-96" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const t = query.data
  const p = t.progress
  const started = p.status !== 'assigned'
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Reading task" />
      <div className="card flex flex-col items-center gap-3 bg-gradient-to-b from-sky-50 to-white p-6 text-center">
        <BookCover path={`/reading/covers/${t.material_id}`} className="h-44 w-32 rounded-xl" />
        <div>
          <h1 className="text-xl leading-snug font-extrabold [overflow-wrap:anywhere]">
            {t.title}
          </h1>
          {t.author && <p className="text-sm text-ink-soft">{t.author}</p>}
        </div>
        <span className={clsx('rounded-full px-3 py-1 text-xs font-bold', STATUS_TONE[p.status])}>
          {STATUS_LABEL[p.status]}
        </span>
      </div>
      <div className="grid grid-cols-3 gap-2 text-center">
        {[
          ['Level', t.level],
          ['Pages', `${t.start_page}–${t.end_page}`],
          ['Minimum', p.min_seconds ? `${Math.round(p.min_seconds / 60)} min` : 'Free'],
        ].map(([label, value]) => (
          <div key={label} className="card p-3">
            <p className="text-lg font-extrabold text-brand-700">{value}</p>
            <p className="text-[11px] text-ink-soft">{label}</p>
          </div>
        ))}
      </div>
      {t.note && <p className="card p-4 text-sm">📝 {t.note}</p>}
      <div className="card flex flex-col gap-2 p-4">
        <div className="flex items-center gap-2 text-sm">
          <CheckCircle2 size={18} className="text-emerald-600" />
          <span className="flex-1">Pages viewed</span>
          <b>
            {p.pages_viewed}/{p.pages_total}
          </b>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <Clock size={18} className="text-sky-600" />
          <span className="flex-1">Active reading time</span>
          <b>
            {minutes(p.active_seconds)} / {Math.round(p.min_seconds / 60)}:00
          </b>
        </div>
        <ProgressBar value={percent(t)} />
        <p className="text-xs text-ink-soft">{dueText(t.deadline)}</p>
      </div>
      <Link to={`/reading/${t.id}/read`}>
        <Button>
          {p.status === 'completed' ? 'Read again' : started ? 'Continue reading' : 'Start reading'}
        </Button>
      </Link>
      {p.status === 'completed' && (
        <Link to={`/reading/book/${t.material_id}`}>
          <Button variant="soft">✍️ Reading journal & quiz</Button>
        </Link>
      )}
      <p className="px-2 text-center text-[11px] text-ink-soft">
        A page counts after it has been on your screen for a few seconds. Time counts only while the
        reader is open and you are active.
      </p>
    </div>
  )
}
