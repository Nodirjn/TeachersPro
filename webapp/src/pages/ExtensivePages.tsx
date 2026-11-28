import { useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import {
  Award,
  BookMarked,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Flame,
  Languages,
  NotebookPen,
  Sparkles,
  Trash2,
  Volume2,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'

import { PageHeader } from '@/components/layout'
import { Button, ErrorState, ProgressRing, Skeleton } from '@/components/ui'
import { api, ApiError, patch, post, put } from '@/lib/api'
import { haptic } from '@/lib/telegram'
import {
  extKeys,
  mins,
  sayWord,
  STATUS_INFO,
  useMonth,
  useNotes,
  useStats,
  useWords,
  type AfterBook,
  type BankWord,
  type Journal,
  type Stats,
  type WordStatus,
} from '@/reading/extensive'

const field =
  'w-full rounded-2xl border-2 border-line bg-surface px-3.5 py-2.5 text-sm outline-none focus:border-brand-400'
const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S']

// --- the dashboard on top of Reading -------------------------------------------------------

function GoalSheet({ stats, onClose }: { stats: Stats; onClose(): void }) {
  const client = useQueryClient()
  const [minutes, setMinutes] = useState(stats.today.goal_minutes)
  const [pages, setPages] = useState(stats.today.goal_pages ? String(stats.today.goal_pages) : '')
  const save = async () => {
    await put('/extensive/goal', { minutes, pages: pages ? Number(pages) : null })
    await client.invalidateQueries({ queryKey: extKeys.stats })
    onClose()
  }
  return (
    <div
      className="fixed inset-0 z-50 grid place-items-end bg-ink/30 p-3 sm:place-items-center"
      onClick={onClose}
    >
      <div
        className="card flex w-full max-w-md flex-col gap-3 p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <p className="text-lg font-extrabold">🎯 Daily reading goal</p>
        <p className="text-sm text-ink-soft">
          Choose a goal you can reach most days. You can change it any time.
        </p>
        <div className="grid grid-cols-4 gap-2">
          {stats.goal_options.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMinutes(m)}
              className={clsx(
                'rounded-2xl border-2 py-3 font-extrabold',
                minutes === m ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-line',
              )}
            >
              {m}
              <span className="block text-[11px] font-semibold text-ink-soft">min</span>
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm font-semibold">
          or pages a day (optional)
          <input
            value={pages}
            onChange={(e) => setPages(e.target.value.replace(/\D/g, '').slice(0, 3))}
            inputMode="numeric"
            placeholder="—"
            className={clsx(field, 'w-20 py-1.5 text-center')}
          />
        </label>
        <Button onClick={() => void save()}>Save goal</Button>
      </div>
    </div>
  )
}

function NewBadges({ stats }: { stats: Stats }) {
  const client = useQueryClient()
  const [open, setOpen] = useState(stats.new_badges.length > 0)
  useEffect(() => {
    if (stats.new_badges.length) haptic('success')
  }, [stats.new_badges.length])
  if (!open || !stats.new_badges.length) return null
  const close = async () => {
    setOpen(false)
    await post('/extensive/badges/seen')
    void client.invalidateQueries({ queryKey: extKeys.stats })
  }
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-6 backdrop-blur-sm">
      <div className="card flex w-full max-w-sm flex-col items-center gap-3 p-6 text-center">
        <p className="text-sm font-bold text-brand-600">
          New badge{stats.new_badges.length > 1 ? 's' : ''}!
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          {stats.new_badges.map((b) => (
            <div key={b.code} className="flex w-24 flex-col items-center gap-1">
              <span className="grid size-16 place-items-center rounded-full bg-amber-100 text-4xl">
                {b.icon}
              </span>
              <span className="text-xs font-bold">{b.title}</span>
            </div>
          ))}
        </div>
        <Button onClick={() => void close()}>Great!</Button>
      </div>
    </div>
  )
}

/** Streak, today's goal, the week, and links to everything else. */
export function ReadingDashboard() {
  const query = useStats()
  const [goal, setGoal] = useState(false)
  if (query.isPending) return <Skeleton className="h-48" />
  if (query.error) return null
  const s = query.data
  const minutesToday = Math.floor(s.today.seconds / 60)
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-3">
        <section className="card flex flex-col gap-2 bg-gradient-to-br from-orange-50 to-white p-4">
          <p className="flex items-center gap-1.5 text-xs font-bold text-orange-600">
            <Flame size={16} className={s.streak.current ? 'fill-orange-400' : ''} /> Reading streak
          </p>
          <p className="text-3xl font-extrabold tabular-nums">
            {s.streak.current}
            <span className="ml-1 text-sm font-bold text-ink-soft">
              day{s.streak.current === 1 ? '' : 's'}
            </span>
          </p>
          <p className="text-[11px] text-ink-soft">
            Longest: {s.streak.longest} ·{' '}
            {s.streak.today_counted ? 'today counted ✓' : '10 min today keeps it going'}
          </p>
          <div className="flex justify-between">
            {s.week.map((d, i) => (
              <span
                key={d.day}
                title={`${d.day}: ${mins(d.seconds)}`}
                className={clsx(
                  'grid size-6 place-items-center rounded-full text-[10px] font-bold',
                  d.active
                    ? 'bg-orange-400 text-white'
                    : d.future
                      ? 'bg-white text-ink-soft/50'
                      : 'bg-orange-100/60 text-ink-soft',
                )}
              >
                {WEEKDAYS[i]}
              </span>
            ))}
          </div>
        </section>
        <button
          type="button"
          onClick={() => setGoal(true)}
          className="card flex flex-col items-center gap-1 p-3 text-center"
        >
          <ProgressRing value={Math.min(100, s.today.percent)} size={92} />
          <p className="text-xs font-bold">
            {minutesToday} / {s.today.goal_minutes} min today
          </p>
          <p className="text-[11px] text-ink-soft">
            {s.today.done ? '🎉 Goal reached!' : `${s.week_goal_days}/7 goals this week · edit`}
          </p>
        </button>
      </div>
      {s.continue && (
        <Link
          to={`/reading/${s.continue.assignment_id}/read`}
          className="card pressable flex items-center gap-3 p-3"
        >
          <span className="grid size-10 place-items-center rounded-2xl bg-sky-100 text-xl">📖</span>
          <span className="min-w-0 flex-1">
            <span className="block text-xs font-bold text-sky-600">Continue reading</span>
            <span className="block truncate font-bold">{s.continue.title}</span>
          </span>
          <span className="text-xs text-ink-soft">p. {s.continue.page}</span>
          <ChevronRight size={18} className="text-ink-soft" />
        </Link>
      )}
      <div className="grid grid-cols-5 gap-2 text-center">
        {[
          { to: '/reading/calendar', icon: CalendarDays, label: 'Calendar', tone: 'text-sky-600' },
          {
            to: '/reading/words',
            icon: Languages,
            label: 'My words',
            tone: 'text-emerald-600',
            badge: s.words.due,
          },
          { to: '/reading/notes', icon: BookMarked, label: 'Notes', tone: 'text-amber-600' },
          { to: '/reading/journal', icon: NotebookPen, label: 'Journal', tone: 'text-violet-600' },
          {
            to: '/reading/badges',
            icon: Award,
            label: 'Badges',
            tone: 'text-orange-600',
            badge: 0,
          },
        ].map(({ to, icon: Icon, label, tone, badge }) => (
          <Link
            key={to}
            to={to}
            className="card pressable relative flex flex-col items-center gap-1 px-1 py-2.5"
          >
            <Icon size={20} className={tone} />
            <span className="text-[11px] font-bold">{label}</span>
            {badge ? (
              <span className="absolute top-1 right-1 rounded-full bg-rose-500 px-1.5 text-[10px] font-bold text-white">
                {badge}
              </span>
            ) : null}
          </Link>
        ))}
      </div>
      {goal && <GoalSheet stats={s} onClose={() => setGoal(false)} />}
      <NewBadges key={s.new_badges.map((b) => b.code).join()} stats={s} />
    </div>
  )
}

// --- calendar --------------------------------------------------------------------------------

function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(y, m - 1 + by, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

function heat(seconds: number): string {
  if (!seconds) return 'bg-canvas text-ink-soft'
  if (seconds < 600) return 'bg-sky-100 text-sky-800'
  if (seconds < 1200) return 'bg-sky-300 text-sky-950'
  if (seconds < 1800) return 'bg-sky-500 text-white'
  return 'bg-sky-700 text-white'
}

export function ReadingCalendarPage() {
  const [month, setMonth] = useState('')
  const query = useMonth(month)
  const [picked, setPicked] = useState<string | null>(null)
  if (query.isPending) return <Skeleton className="h-96" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const d = query.data
  const [y, m] = d.month.split('-').map(Number)
  const first = new Date(y, m - 1, 1)
  const lead = (first.getDay() + 6) % 7
  const count = new Date(y, m, 0).getDate()
  const byDay = new Map(d.days.map((x) => [x.day, x]))
  const cells = Array.from({ length: lead + count }, (_, i) =>
    i < lead ? null : `${d.month}-${String(i - lead + 1).padStart(2, '0')}`,
  )
  const current = d.today.slice(0, 7) === d.month
  const chosen = picked ? byDay.get(picked) : null
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Reading calendar" />
      <section className="card p-4">
        <div className="mb-3 flex items-center justify-between">
          <button
            type="button"
            aria-label="Previous month"
            onClick={() => setMonth(shiftMonth(d.month, -1))}
            className="grid size-9 place-items-center rounded-full bg-brand-50"
          >
            <ChevronLeft size={18} />
          </button>
          <p className="font-extrabold">
            {first.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}
          </p>
          <button
            type="button"
            aria-label="Next month"
            disabled={current}
            onClick={() => setMonth(shiftMonth(d.month, 1))}
            className="grid size-9 place-items-center rounded-full bg-brand-50 disabled:opacity-30"
          >
            <ChevronRight size={18} />
          </button>
        </div>
        <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-bold text-ink-soft">
          {WEEKDAYS.map((w, i) => (
            <span key={i}>{w}</span>
          ))}
          {cells.map((day, i) =>
            day ? (
              <button
                key={day}
                type="button"
                onClick={() => setPicked(day)}
                className={clsx(
                  'aspect-square rounded-xl text-xs font-bold',
                  heat(byDay.get(day)?.seconds ?? 0),
                  day === d.today && 'ring-2 ring-orange-400',
                  day === picked && 'ring-2 ring-ink',
                )}
              >
                {Number(day.slice(8))}
              </button>
            ) : (
              <span key={`e${i}`} />
            ),
          )}
        </div>
        <div className="mt-3 flex items-center justify-end gap-1 text-[10px] text-ink-soft">
          less
          {[0, 300, 900, 1500, 2400].map((x) => (
            <span key={x} className={clsx('size-3.5 rounded', heat(x))} />
          ))}
          more
        </div>
        {picked && (
          <p className="mt-3 rounded-2xl bg-brand-50 p-3 text-sm">
            <b>
              {new Date(`${picked}T12:00`).toLocaleDateString('en-GB', {
                day: 'numeric',
                month: 'long',
              })}
            </b>
            :{' '}
            {chosen
              ? `${mins(chosen.seconds)} · ${chosen.pages} pages · ${chosen.sessions} session${chosen.sessions === 1 ? '' : 's'}`
              : 'no reading'}
          </p>
        )}
      </section>
      <div className="grid grid-cols-3 gap-2 text-center">
        {[
          [d.active_days, 'active days'],
          [mins(d.seconds), 'of reading'],
          [d.sessions, 'sessions'],
        ].map(([v, l]) => (
          <div key={String(l)} className="card p-3">
            <p className="text-xl font-extrabold text-brand-700">{v}</p>
            <p className="text-[11px] text-ink-soft">{l}</p>
          </div>
        ))}
      </div>
      {d.weeks.length > 0 && (
        <section className="card p-4">
          <p className="mb-2 text-sm font-extrabold">Weekly reading</p>
          {d.weeks.map((w) => (
            <div key={w.week} className="flex items-center gap-2 py-1 text-xs">
              <span className="w-14 text-ink-soft">Week {w.week}</span>
              <span className="h-2 flex-1 overflow-hidden rounded-full bg-sky-50">
                <span
                  className="block h-full rounded-full bg-sky-500"
                  style={{ width: `${Math.min(100, (w.seconds / (7 * 1800)) * 100)}%` }}
                />
              </span>
              <span className="w-16 text-right font-bold tabular-nums">{mins(w.seconds)}</span>
            </div>
          ))}
        </section>
      )}
    </div>
  )
}

// --- my vocabulary ----------------------------------------------------------------------------

function WordRow({ w }: { w: BankWord }) {
  const client = useQueryClient()
  const [open, setOpen] = useState(false)
  const refresh = () => client.invalidateQueries({ queryKey: ['extensive'] })
  return (
    <li className="card p-3">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-2 text-left"
      >
        <span className="min-w-0 flex-1">
          <span className="font-bold">{w.word}</span>
          {w.pos && <span className="ml-1.5 text-xs text-ink-soft">{w.pos}</span>}
          <span className="block truncate text-sm text-ink-soft">{w.uzbek || w.definition}</span>
        </span>
        <span
          className={clsx(
            'rounded-full px-2 py-0.5 text-[11px] font-bold',
            STATUS_INFO[w.status].tone,
          )}
        >
          {STATUS_INFO[w.status].label}
        </span>
      </button>
      {open && (
        <div className="mt-2 flex flex-col gap-2 border-t border-line pt-2 text-sm">
          {w.phonetic && <p className="text-ink-soft">{w.phonetic}</p>}
          {w.definition && <p>{w.definition}</p>}
          {w.example && <p className="text-ink-soft italic">“{w.example}”</p>}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              aria-label="Listen"
              onClick={() => sayWord(w.lookup_id, w.word)}
              className="grid size-8 place-items-center rounded-full bg-brand-50 text-brand-700"
            >
              <Volume2 size={16} />
            </button>
            {(Object.keys(STATUS_INFO) as WordStatus[]).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => void patch(`/extensive/words/${w.id}`, { status: st }).then(refresh)}
                className={clsx(
                  'rounded-full px-2.5 py-1 text-[11px] font-bold',
                  w.status === st ? STATUS_INFO[st].tone : 'bg-canvas text-ink-soft',
                )}
              >
                {STATUS_INFO[st].label}
              </button>
            ))}
            <button
              type="button"
              aria-label="Delete"
              onClick={() =>
                void api(`/extensive/words/${w.id}`, { method: 'DELETE' }).then(refresh)
              }
              className="ml-auto grid size-8 place-items-center rounded-full text-rose-600"
            >
              <Trash2 size={16} />
            </button>
          </div>
        </div>
      )}
    </li>
  )
}

export function MyWordsPage() {
  const query = useWords()
  const client = useQueryClient()
  const [filter, setFilter] = useState<WordStatus | 'all'>('all')
  const [adding, setAdding] = useState(false)
  const [word, setWord] = useState('')
  const [uzbek, setUzbek] = useState('')
  const [example, setExample] = useState('')
  if (query.isPending) return <Skeleton className="h-96" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const d = query.data
  const shown = d.words.filter((w) => filter === 'all' || w.status === filter)
  const add = async () => {
    await post('/extensive/words', { word, uzbek, example })
    setWord('')
    setUzbek('')
    setExample('')
    setAdding(false)
    void client.invalidateQueries({ queryKey: ['extensive'] })
  }
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="My Vocabulary" />
      <div className="grid grid-cols-4 gap-2 text-center">
        {(Object.keys(STATUS_INFO) as WordStatus[]).map((st) => (
          <div key={st} className="card p-2.5">
            <p className="text-xl font-extrabold">{d.counts[st]}</p>
            <p className="text-[10px] font-bold text-ink-soft">{STATUS_INFO[st].label}</p>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Link to="/reading/words/review">
          <Button disabled={!d.due}>🃏 Review words{d.due ? ` (${d.due})` : ''}</Button>
        </Link>
        <Link to="/reading/words/quiz">
          <Button variant="soft" disabled={d.words.length < 4}>
            ✅ Quick quiz
          </Button>
        </Link>
      </div>
      {!d.due && d.words.length > 0 && (
        <p className="-mt-2 text-center text-xs text-ink-soft">
          Nothing to review today — come back tomorrow.
        </p>
      )}
      <div className="flex gap-1.5 overflow-x-auto">
        {(['all', 'new', 'learning', 'familiar', 'mastered'] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={clsx(
              'shrink-0 rounded-full px-3 py-1.5 text-sm font-bold',
              filter === f ? 'bg-brand-500 text-white' : 'bg-white text-brand-700',
            )}
          >
            {f === 'all' ? `All (${d.words.length})` : STATUS_INFO[f].label}
          </button>
        ))}
      </div>
      {adding ? (
        <div className="card flex flex-col gap-2 p-3">
          <input
            value={word}
            onChange={(e) => setWord(e.target.value)}
            placeholder="English word"
            className={field}
          />
          <input
            value={uzbek}
            onChange={(e) => setUzbek(e.target.value)}
            placeholder="O'zbekcha tarjimasi"
            className={field}
          />
          <input
            value={example}
            onChange={(e) => setExample(e.target.value)}
            placeholder="Example sentence (optional)"
            className={field}
          />
          <div className="flex gap-2">
            <Button disabled={!word.trim()} onClick={() => void add()}>
              Add
            </Button>
            <Button variant="soft" onClick={() => setAdding(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="self-start text-sm font-bold text-brand-600"
        >
          + Add a word myself
        </button>
      )}
      {shown.length === 0 ? (
        <p className="card p-5 text-center text-sm text-ink-soft">
          Tap any word while reading a book, then “Save to My Vocabulary”.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {shown.map((w) => (
            <WordRow key={w.id} w={w} />
          ))}
        </ul>
      )}
    </div>
  )
}

export function WordReviewPage() {
  const client = useQueryClient()
  const navigate = useNavigate()
  const query = useQuery({
    queryKey: ['extensive', 'review'],
    queryFn: () => api<BankWord[]>('/extensive/words/review'),
    staleTime: Infinity,
    gcTime: 0,
  })
  const [index, setIndex] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const [right, setRight] = useState(0)
  if (query.isPending) return <Skeleton className="h-96" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const cards = query.data
  const card = cards[index]
  const answer = async (knew: boolean) => {
    await post(`/extensive/words/${card.id}/review`, { knew })
    if (knew) setRight((r) => r + 1)
    setFlipped(false)
    setIndex((i) => i + 1)
    void client.invalidateQueries({ queryKey: extKeys.words })
  }
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Review words" />
      {!card ? (
        <div className="card flex flex-col items-center gap-3 p-6 text-center">
          <p className="text-4xl">🎉</p>
          <p className="font-extrabold">
            {cards.length
              ? `Done! ${right}/${cards.length} remembered.`
              : 'Nothing to review today.'}
          </p>
          <p className="text-sm text-ink-soft">
            Words you knew come back later; the others come back tomorrow.
          </p>
          <Button onClick={() => navigate('/reading/words')}>Back to My Vocabulary</Button>
        </div>
      ) : (
        <>
          <p className="text-center text-xs font-bold text-ink-soft">
            {index + 1} / {cards.length}
          </p>
          <button
            type="button"
            onClick={() => setFlipped(!flipped)}
            className="card flex min-h-64 flex-col items-center justify-center gap-3 p-6 text-center"
          >
            <p className="text-3xl font-extrabold">{card.word}</p>
            {flipped ? (
              <>
                <p className="text-xl font-bold text-brand-700">{card.uzbek}</p>
                {card.definition && <p className="text-sm">{card.definition}</p>}
                {card.example && <p className="text-sm text-ink-soft italic">“{card.example}”</p>}
              </>
            ) : (
              <p className="text-sm text-ink-soft">Do you remember the meaning? Tap to check.</p>
            )}
          </button>
          {flipped ? (
            <div className="grid grid-cols-2 gap-2">
              <Button variant="soft" onClick={() => void answer(false)}>
                😕 Not yet
              </Button>
              <Button onClick={() => void answer(true)}>😀 I knew it</Button>
            </div>
          ) : (
            <Button onClick={() => setFlipped(true)}>Show meaning</Button>
          )}
        </>
      )}
    </div>
  )
}

export function WordQuizPage() {
  const client = useQueryClient()
  const navigate = useNavigate()
  const query = useQuery({
    queryKey: ['extensive', 'wordquiz'],
    queryFn: () => api<{ id: number; word: string; options: string[] }[]>('/extensive/words/quiz'),
    staleTime: Infinity,
    gcTime: 0,
  })
  const [index, setIndex] = useState(0)
  const [chosen, setChosen] = useState<string | null>(null)
  const [result, setResult] = useState<{ correct: boolean; answer: string } | null>(null)
  const [score, setScore] = useState(0)
  if (query.isPending) return <Skeleton className="h-96" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const items = query.data
  const q = items[index]
  const pick = async (option: string) => {
    if (result) return
    setChosen(option)
    const res = await post<{ correct: boolean; answer: string }>(`/extensive/words/${q.id}/quiz`, {
      answer: option,
    })
    setResult(res)
    if (res.correct) setScore((s) => s + 1)
    haptic(res.correct ? 'success' : 'error')
  }
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Vocabulary quiz" />
      {items.length === 0 ? (
        <p className="card p-6 text-center text-sm text-ink-soft">
          Save at least 4 words with a translation to play.
        </p>
      ) : !q ? (
        <div className="card flex flex-col items-center gap-3 p-6 text-center">
          <p className="text-4xl">🏁</p>
          <p className="font-extrabold">
            {score} / {items.length} correct
          </p>
          <Button
            onClick={() => {
              void client.invalidateQueries({ queryKey: ['extensive'] })
              navigate('/reading/words')
            }}
          >
            Back to My Vocabulary
          </Button>
        </div>
      ) : (
        <div className="card flex flex-col gap-3 p-4">
          <p className="text-xs font-bold text-ink-soft">
            {index + 1} / {items.length} · What does it mean?
          </p>
          <p className="text-center text-3xl font-extrabold">{q.word}</p>
          {q.options.map((o) => (
            <button
              key={o}
              type="button"
              onClick={() => void pick(o)}
              className={clsx(
                'rounded-2xl border-2 px-4 py-3 text-left font-semibold',
                result
                  ? o === result.answer
                    ? 'border-emerald-400 bg-emerald-50'
                    : o === chosen
                      ? 'border-rose-300 bg-rose-50'
                      : 'border-line'
                  : 'border-line',
              )}
            >
              {o}
            </button>
          ))}
          {result && (
            <Button
              onClick={() => {
                setIndex(index + 1)
                setChosen(null)
                setResult(null)
              }}
            >
              Next
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

// --- notes ----------------------------------------------------------------------------------

export function MyNotesPage() {
  const query = useNotes()
  const client = useQueryClient()
  const [editing, setEditing] = useState<number | null>(null)
  const [text, setText] = useState('')
  const library = useQuery({
    queryKey: ['reading', 'library'],
    queryFn: () => api<{ material_id: number; assignment_id: number | null }[]>('/reading/library'),
  })
  if (query.isPending) return <Skeleton className="h-96" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const assignmentOf = new Map((library.data ?? []).map((b) => [b.material_id, b.assignment_id]))
  const books = [...new Set(query.data.map((n) => n.material_id))]
  const refresh = () => client.invalidateQueries({ queryKey: ['extensive', 'notes'] })
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="My Notes" />
      {books.length === 0 && (
        <p className="card p-6 text-center text-sm text-ink-soft">
          While reading, tap 🔖 to bookmark a page, or select a sentence to highlight it and add a
          note.
        </p>
      )}
      {books.map((mid) => {
        const items = query.data.filter((n) => n.material_id === mid)
        const aid = assignmentOf.get(mid)
        return (
          <section key={mid} className="card flex flex-col gap-2 p-4">
            <h2 className="font-extrabold">{items[0].title}</h2>
            {items.map((n) => (
              <div key={n.id} className="flex flex-col gap-1.5 rounded-2xl bg-canvas p-3 text-sm">
                <div className="flex items-center gap-2 text-xs font-bold text-ink-soft">
                  <span>{n.kind === 'bookmark' ? '🔖 Bookmark' : '🖍 Highlight'}</span>
                  <span>· page {n.page}</span>
                  {aid && (
                    <Link
                      to={`/reading/${aid}/read?page=${n.page}`}
                      className="ml-auto text-brand-600"
                    >
                      Open →
                    </Link>
                  )}
                </div>
                {n.quote && (
                  <p className="rounded-xl bg-amber-100/70 px-2 py-1 italic">“{n.quote}”</p>
                )}
                {editing === n.id ? (
                  <>
                    <textarea
                      value={text}
                      onChange={(e) => setText(e.target.value)}
                      rows={3}
                      className={field}
                    />
                    <div className="flex gap-2">
                      <Button
                        className="py-2"
                        onClick={() =>
                          void patch(`/extensive/notes/${n.id}`, { note: text }).then(() => {
                            setEditing(null)
                            void refresh()
                          })
                        }
                      >
                        Save
                      </Button>
                      <Button variant="soft" className="py-2" onClick={() => setEditing(null)}>
                        Cancel
                      </Button>
                    </div>
                  </>
                ) : (
                  <div className="flex items-start gap-2">
                    <p className="flex-1">
                      {n.note || <span className="text-ink-soft">No note</span>}
                    </p>
                    {n.kind === 'highlight' && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditing(n.id)
                          setText(n.note)
                        }}
                        className="text-xs font-bold text-brand-600"
                      >
                        Edit
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label="Delete"
                      onClick={() =>
                        void api(`/extensive/notes/${n.id}`, { method: 'DELETE' }).then(refresh)
                      }
                      className="text-rose-600"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </section>
        )
      })}
    </div>
  )
}

// --- journal and the book quiz -----------------------------------------------------------------

export function JournalListPage() {
  const query = useQuery({
    queryKey: extKeys.journal,
    queryFn: () => api<Journal[]>('/extensive/journal'),
  })
  if (query.isPending) return <Skeleton className="h-96" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  return (
    <div className="flex flex-col gap-3">
      <PageHeader title="Reading journal" />
      {query.data.length === 0 && (
        <p className="card p-6 text-center text-sm text-ink-soft">
          When you finish a book, write what you think about it here.
        </p>
      )}
      {query.data.map((j) => (
        <Link
          key={j.material_id}
          to={`/reading/book/${j.material_id}`}
          className="card pressable p-4"
        >
          <p className="font-extrabold">{j.title}</p>
          <p className="line-clamp-2 text-sm text-ink-soft">{Object.values(j.answers)[0]}</p>
          <p className="mt-1 text-[11px] text-ink-soft">
            {Object.keys(j.answers).length} answers{j.feedback ? ' · ✨ feedback' : ''}
          </p>
        </Link>
      ))}
    </div>
  )
}

function BookQuiz({ materialId, data }: { materialId: number; data: AfterBook }) {
  const client = useQueryClient()
  const [started, setStarted] = useState(false)
  const [index, setIndex] = useState(0)
  const [answers, setAnswers] = useState<Record<string, unknown>>({})
  const [value, setValue] = useState<unknown>(null)
  const [check, setCheck] = useState<{
    correct: boolean
    solution: string
    explanation: string
  } | null>(null)
  const [final, setFinal] = useState<{ score: number; best: number } | null>(null)
  const q = data.quiz[index]
  if (!data.quiz.length) return null
  if (!started)
    return (
      <section className="card flex flex-col gap-2 p-4">
        <p className="font-extrabold">🧩 Quick quiz (optional)</p>
        <p className="text-sm text-ink-soft">
          {data.quiz.length} questions to check your understanding. You can skip it — the book
          already counts as read.
          {data.quiz_result && ` Best: ${data.quiz_result.best}%.`}
        </p>
        <Button variant="soft" onClick={() => setStarted(true)}>
          Start quiz
        </Button>
      </section>
    )
  if (final)
    return (
      <section className="card flex flex-col items-center gap-2 p-5 text-center">
        <p className="text-4xl font-extrabold text-brand-700">{final.score}%</p>
        <p className="text-sm text-ink-soft">Best: {final.best}%</p>
        <Button
          variant="soft"
          onClick={() => {
            setFinal(null)
            setIndex(0)
            setAnswers({})
          }}
        >
          Try again
        </Button>
      </section>
    )
  const submit = async () => {
    const res = await post<{ correct: boolean; solution: string; explanation: string }>(
      `/extensive/books/${materialId}/quiz/check`,
      { id: q.id, answer: value },
    )
    setCheck(res)
    setAnswers((a) => ({ ...a, [q.id]: value }))
    haptic(res.correct ? 'success' : 'error')
  }
  const next = async () => {
    setCheck(null)
    setValue(null)
    if (index + 1 < data.quiz.length) {
      setIndex(index + 1)
      return
    }
    const res = await post<{ score: number; best: number }>(`/extensive/books/${materialId}/quiz`, {
      answers,
    })
    setFinal(res)
    void client.invalidateQueries({ queryKey: ['extensive'] })
  }
  return (
    <section className="card flex flex-col gap-3 p-4">
      <p className="text-xs font-bold text-ink-soft">
        Question {index + 1} / {data.quiz.length}
      </p>
      <p className="font-bold">{q.prompt}</p>
      {q.type === 'mcq' &&
        q.options!.map((o, i) => (
          <button
            key={o}
            type="button"
            disabled={Boolean(check)}
            onClick={() => setValue(i)}
            className={clsx(
              'rounded-2xl border-2 px-4 py-2.5 text-left font-semibold',
              value === i ? 'border-brand-500 bg-brand-50' : 'border-line',
            )}
          >
            {o}
          </button>
        ))}
      {q.type === 'true_false' && (
        <div className="grid grid-cols-2 gap-2">
          {[true, false].map((v) => (
            <button
              key={String(v)}
              type="button"
              disabled={Boolean(check)}
              onClick={() => setValue(v)}
              className={clsx(
                'rounded-2xl border-2 py-3 font-bold',
                value === v ? 'border-brand-500 bg-brand-50' : 'border-line',
              )}
            >
              {v ? 'True' : 'False'}
            </button>
          ))}
        </div>
      )}
      {q.type === 'short' && (
        <input
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => setValue(e.target.value)}
          disabled={Boolean(check)}
          placeholder="Your answer"
          className={field}
        />
      )}
      {check && (
        <div
          className={clsx(
            'rounded-2xl p-3 text-sm',
            check.correct ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-50 text-rose-900',
          )}
        >
          <p className="font-bold">{check.correct ? '✓ Correct' : `✗ Answer: ${check.solution}`}</p>
          {check.explanation && <p>{check.explanation}</p>}
        </div>
      )}
      {check ? (
        <Button onClick={() => void next()}>
          {index + 1 < data.quiz.length ? 'Next' : 'Finish'}
        </Button>
      ) : (
        <Button disabled={value === null || value === ''} onClick={() => void submit()}>
          Check
        </Button>
      )}
    </section>
  )
}

export function AfterBookPage() {
  const materialId = Number(useParams().id)
  const client = useQueryClient()
  const query = useQuery({
    queryKey: extKeys.after(materialId),
    queryFn: () => api<AfterBook>(`/extensive/books/${materialId}/after`),
  })
  const [answers, setAnswers] = useState<Record<string, string> | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  if (query.isPending) return <Skeleton className="h-96" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const data = query.data
  const j = data.journal
  const values = answers ?? j.answers
  const save = async () => {
    setBusy(true)
    setMessage('')
    try {
      await put(`/extensive/books/${materialId}/journal`, { answers: values })
      setMessage('Saved ✓')
      setAnswers(null)
      await client.invalidateQueries({ queryKey: ['extensive'] })
    } catch (e) {
      setMessage(e instanceof ApiError ? e.message : 'Could not save')
    } finally {
      setBusy(false)
    }
  }
  const feedback = async () => {
    setBusy(true)
    setMessage('')
    try {
      await post(`/extensive/books/${materialId}/journal/feedback`)
      await client.invalidateQueries({ queryKey: extKeys.after(materialId) })
    } catch {
      setMessage('Feedback is not available right now. Try again later.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Reading journal" />
      <div className="card bg-gradient-to-b from-violet-50 to-white p-4 text-center">
        <p className="text-lg font-extrabold">{j.title}</p>
        <p className="text-sm text-ink-soft">
          {data.finished ? 'You finished this book 🎉' : 'You can write while reading, too.'} Answer
          any questions you like — your own ideas matter more than retelling the plot.
        </p>
      </div>
      {j.questions.map((q) => (
        <label key={q} className="card flex flex-col gap-2 p-4">
          <span className="text-sm font-bold">{q}</span>
          <textarea
            value={values[q] ?? ''}
            onChange={(e) => setAnswers({ ...values, [q]: e.target.value })}
            rows={3}
            maxLength={3000}
            placeholder="Write in English…"
            className={field}
          />
        </label>
      ))}
      <Button
        disabled={busy || !Object.values(values).some((v) => v.trim())}
        onClick={() => void save()}
      >
        Save my journal
      </Button>
      {message && <p className="-mt-2 text-center text-sm text-ink-soft">{message}</p>}
      {j.updated_at && !answers && (
        <section className="card flex flex-col gap-2 p-4">
          <p className="flex items-center gap-1.5 font-extrabold">
            <Sparkles size={18} className="text-violet-600" /> AI feedback (optional)
          </p>
          {j.feedback ? (
            <div className="flex flex-col gap-2 text-sm">
              <p>{j.feedback.summary_uz}</p>
              {j.feedback.grammar.map((g, i) => (
                <p key={i} className="rounded-xl bg-canvas p-2">
                  <s className="text-rose-600">{g.wrong}</s> →{' '}
                  <b className="text-emerald-700">{g.right}</b>
                  <span className="block text-xs text-ink-soft">{g.why_uz}</span>
                </p>
              ))}
              {j.feedback.vocabulary.length > 0 && (
                <p>
                  <b>Words:</b> {j.feedback.vocabulary.join(' · ')}
                </p>
              )}
              {j.feedback.clarity_uz && <p className="text-ink-soft">💡 {j.feedback.clarity_uz}</p>}
            </div>
          ) : (
            <Button variant="soft" disabled={busy} onClick={() => void feedback()}>
              {busy ? 'Checking…' : 'Check my grammar and vocabulary'}
            </Button>
          )}
        </section>
      )}
      <BookQuiz materialId={materialId} data={data} />
    </div>
  )
}

// --- badges ---------------------------------------------------------------------------------

const GROUPS: [string, string][] = [
  ['streak', 'Reading streak'],
  ['books', 'Books and pages'],
  ['time', 'Reading time'],
  ['words', 'Vocabulary'],
  ['reflect', 'Thinking about books'],
]

export function BadgesPage() {
  const query = useStats()
  if (query.isPending) return <Skeleton className="h-96" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const badges = query.data.badges
  const earned = badges.filter((b) => b.earned_at).length
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Badges" />
      <p className="card p-4 text-center font-bold">
        {earned} / {badges.length} earned
      </p>
      {GROUPS.map(([group, title]) => (
        <section key={group} className="flex flex-col gap-2">
          <h2 className="px-1 font-extrabold">{title}</h2>
          <div className="grid grid-cols-3 gap-2 md:grid-cols-6">
            {badges
              .filter((b) => b.group === group)
              .map((b) => (
                <div
                  key={b.code}
                  className={clsx(
                    'card flex flex-col items-center gap-1 p-3 text-center',
                    !b.earned_at && 'opacity-45 grayscale',
                  )}
                  title={b.text}
                >
                  <span className="text-3xl">{b.earned_at ? b.icon : '🔒'}</span>
                  <span className="text-xs font-bold">{b.title}</span>
                  <span className="text-[10px] leading-tight text-ink-soft">{b.text}</span>
                </div>
              ))}
          </div>
        </section>
      ))}
    </div>
  )
}
