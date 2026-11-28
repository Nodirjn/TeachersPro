import { useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { ChevronRight, Flame, Search, Volume2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'

import { PageHeader } from '@/components/layout'
import { Button, ErrorState, ProgressBar, ProgressRing, Skeleton } from '@/components/ui'
import { api, post, put } from '@/lib/api'
import { haptic } from '@/lib/telegram'
import { Session, Timed } from '@/verbs/Activities'
import {
  preloadVerb,
  say,
  shuffle,
  STATUS,
  useDashboard,
  useVerbData,
  type Dashboard,
  type Group,
  type Level,
  type Verb,
} from '@/verbs/api'
import { KIND_INFO, type Kind } from '@/verbs/questions'

const LEVELS: Level[] = ['A1', 'A2', 'B1']
const GROUPS: Group[] = ['ABB', 'ABC', 'AAA', 'ABA']
const WEEKDAYS = ['Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh', 'Ya']

function Loading({ query }: { query: { isPending: boolean; error: unknown; refetch(): void } }) {
  if (query.isPending) return <Skeleton className="h-96" />
  return <ErrorState error={query.error} onRetry={query.refetch} />
}

// --- home ---------------------------------------------------------------------------------

function NewBadges({ d }: { d: Dashboard }) {
  const client = useQueryClient()
  const [open, setOpen] = useState(d.new_badges.length > 0)
  if (!open || !d.new_badges.length) return null
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-6 backdrop-blur-sm">
      <div className="card flex w-full max-w-sm flex-col items-center gap-3 p-6 text-center">
        <p className="text-sm font-bold text-brand-600">Yangi nishon!</p>
        <div className="flex flex-wrap justify-center gap-3">
          {d.new_badges.map((b) => (
            <div key={b.code} className="flex w-24 flex-col items-center gap-1">
              <span className="grid size-16 place-items-center rounded-full bg-amber-100 text-4xl">
                {b.icon}
              </span>
              <span className="text-xs font-bold">{b.title}</span>
            </div>
          ))}
        </div>
        <Button
          onClick={() => {
            setOpen(false)
            void post('/verbs/badges/seen').then(() =>
              client.invalidateQueries({ queryKey: ['verbs', 'dashboard'] }),
            )
          }}
        >
          Zo'r!
        </Button>
      </div>
    </div>
  )
}

function GoalPicker({ d, onClose }: { d: Dashboard; onClose(): void }) {
  const client = useQueryClient()
  return (
    <div
      className="fixed inset-0 z-50 grid place-items-end bg-ink/30 p-3 sm:place-items-center"
      onClick={onClose}
    >
      <div
        className="card flex w-full max-w-md flex-col gap-3 p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <p className="text-lg font-extrabold">🎯 Kunlik maqsad</p>
        <p className="text-sm text-ink-soft">
          Har to'g'ri javob 10 XP. Har kuni qancha to'plamoqchisiz?
        </p>
        <div className="grid grid-cols-4 gap-2">
          {d.goal_options.map((x) => (
            <button
              key={x}
              type="button"
              onClick={() =>
                void put('/verbs/goal', { xp: x }).then(() => {
                  void client.invalidateQueries({ queryKey: ['verbs', 'dashboard'] })
                  onClose()
                })
              }
              className={clsx(
                'rounded-2xl border-2 py-3 font-extrabold',
                d.xp.goal === x ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-line',
              )}
            >
              {x}
              <span className="block text-[11px] text-ink-soft">XP</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

const SECTIONS = [
  { to: '/verbs/learn', icon: '📖', title: 'Learn', text: "Barcha fe'llar, talaffuz, misollar" },
  { to: '/verbs/flashcards', icon: '🃏', title: 'Flashcards', text: 'Kartochkalar bilan yodlash' },
  { to: '/verbs/practice', icon: '🎯', title: 'Practice', text: '6 xil mashq + vaqtli sinov' },
  { to: '/verbs/groups', icon: '🧩', title: 'Verb Groups', text: 'A-A-A, A-B-B, A-B-A, A-B-C' },
  { to: '/verbs/revision', icon: '🔁', title: 'Revision', text: 'Takrorlash vaqti kelganlar' },
  { to: '/verbs/progress', icon: '📊', title: 'My Progress', text: 'Statistika va nishonlar' },
]

export function VerbsHomePage() {
  const query = useDashboard()
  const [goal, setGoal] = useState(false)
  if (!query.data) return <Loading query={query} />
  const d = query.data
  const goalPct = Math.min(100, Math.round((100 * d.xp.today) / d.xp.goal))
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Irregular Verbs" />
      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => setGoal(true)}
          className="card flex flex-col items-center gap-1 p-3"
        >
          <ProgressRing value={goalPct} size={92} />
          <p className="text-xs font-bold">
            {d.xp.today} / {d.xp.goal} XP bugun
          </p>
          <p className="text-[11px] text-ink-soft">
            {goalPct >= 100 ? '🎉 Maqsad bajarildi' : 'maqsadni o‘zgartirish'}
          </p>
        </button>
        <section className="card flex flex-col gap-2 bg-gradient-to-br from-orange-50 to-white p-4">
          <p className="flex items-center gap-1.5 text-xs font-bold text-orange-600">
            <Flame size={16} className={d.streak.current ? 'fill-orange-400' : ''} /> Streak
          </p>
          <p className="text-3xl font-extrabold tabular-nums">
            {d.streak.current}
            <span className="ml-1 text-sm font-bold text-ink-soft">kun</span>
          </p>
          <p className="text-[11px] text-ink-soft">
            Eng uzun: {d.streak.longest} · {d.streak.today ? 'bugun ✓' : 'bugun 10 ta javob'}
          </p>
          <div className="flex justify-between">
            {d.week.map((w, i) => (
              <span
                key={w.day}
                title={`${w.day}: ${w.xp} XP`}
                className={clsx(
                  'grid size-6 place-items-center rounded-full text-[9px] font-bold',
                  w.active
                    ? 'bg-orange-400 text-white'
                    : w.future
                      ? 'bg-white text-ink-soft/40'
                      : 'bg-orange-100/60 text-ink-soft',
                )}
              >
                {WEEKDAYS[i]}
              </span>
            ))}
          </div>
        </section>
      </div>

      <div className="grid grid-cols-3 gap-2 text-center">
        {[
          [d.learned, 'yodlangan'],
          [d.remaining, 'qolgan'],
          [d.accuracy === null ? '—' : `${d.accuracy}%`, 'aniqlik'],
        ].map(([v, l]) => (
          <div key={String(l)} className="card p-3">
            <p className="text-xl font-extrabold text-brand-700">{v}</p>
            <p className="text-[11px] text-ink-soft">{l}</p>
          </div>
        ))}
      </div>

      <section className="card flex flex-col gap-2 p-4">
        <p className="text-sm font-extrabold">💡 Tavsiya</p>
        <p className="text-sm">{d.recommend}</p>
        {d.due > 0 && (
          <Link to="/verbs/revision">
            <Button>🔁 Takrorlash ({d.due})</Button>
          </Link>
        )}
      </section>

      <section className="card flex flex-col gap-2 p-4">
        <p className="flex justify-between text-sm font-extrabold">
          <span>🎯 Haftalik challenge</span>
          <span className="tabular-nums">
            {d.challenge.value}/{d.challenge.goal}
          </span>
        </p>
        <p className="text-sm">{d.challenge.title}</p>
        <ProgressBar value={(100 * d.challenge.value) / d.challenge.goal} />
        {d.challenge.done && <p className="text-xs font-bold text-emerald-600">✓ Bajarildi!</p>}
      </section>

      <section className="card flex flex-col gap-2 p-4">
        <p className="text-sm font-extrabold">📈 Darajalar</p>
        {d.levels.map((l) => (
          <div key={l.level} className="flex items-center gap-2 text-sm">
            <span className="w-8 font-bold">{l.level}</span>
            <ProgressBar value={l.percent} className="flex-1" />
            <span className="w-14 text-right text-xs text-ink-soft tabular-nums">
              {l.mastered}/{l.total}
            </span>
          </div>
        ))}
      </section>

      <div className="grid gap-2 md:grid-cols-2">
        {SECTIONS.map((s) => (
          <Link key={s.to} to={s.to} className="card pressable flex items-center gap-3 p-4">
            <span className="grid size-11 place-items-center rounded-2xl bg-brand-50 text-2xl">
              {s.icon}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-extrabold">{s.title}</span>
              <span className="block text-xs text-ink-soft">{s.text}</span>
            </span>
            <ChevronRight size={20} className="text-ink-soft" />
          </Link>
        ))}
      </div>
      {goal && <GoalPicker d={d} onClose={() => setGoal(false)} />}
      <NewBadges key={d.new_badges.map((b) => b.code).join()} d={d} />
    </div>
  )
}

// --- learn ----------------------------------------------------------------------------------

function VerbDetail({ verb, onClose }: { verb: Verb; onClose(): void }) {
  useEffect(() => preloadVerb(verb, true), [verb])
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/30" onClick={onClose}>
      <div
        className="card m-3 mb-[max(0.75rem,env(safe-area-inset-bottom))] flex max-h-[85dvh] w-full max-w-md flex-col gap-3 overflow-y-auto p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-2xl font-extrabold">{verb.v1}</p>
            <p className="font-bold text-brand-700">🇺🇿 {verb.uz}</p>
          </div>
          <span className="rounded-full bg-brand-100 px-2.5 py-0.5 text-xs font-bold text-brand-700">
            {verb.level} · {verb.group.split('').join('-')}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {(['v1', 'v2', 'v3'] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => say(verb, f)}
              className="flex flex-col items-center gap-0.5 rounded-2xl bg-brand-50 p-3"
            >
              <span className="text-[10px] font-bold text-ink-soft">{f.toUpperCase()}</span>
              <span className="text-lg font-extrabold">{verb[f]}</span>
              {f !== 'v1' && verb.alt[f].length > 0 && (
                <span className="text-[10px] text-ink-soft">/ {verb.alt[f].join(', ')}</span>
              )}
              <span className="text-xs text-ink-soft">{verb.ipa[f]}</span>
              <Volume2 size={14} className="text-brand-600" />
            </button>
          ))}
        </div>
        <p className="text-sm font-extrabold">Misollar</p>
        {verb.examples.map((e, i) => (
          <button
            key={i}
            type="button"
            onClick={() => say(verb, `ex${i}` as 'ex0')}
            className="flex items-start gap-2 rounded-2xl bg-canvas p-3 text-left text-sm"
          >
            <span className="rounded-md bg-brand-100 px-1.5 text-[10px] font-bold text-brand-700">
              {e.form.toUpperCase()}
            </span>
            <span className="flex-1">
              {e.text.split(new RegExp(`(\\b${e.word}\\b)`)).map((part, k) =>
                part === e.word ? (
                  <b key={k} className="text-brand-700">
                    {part}
                  </b>
                ) : (
                  part
                ),
              )}
            </span>
            <Volume2 size={14} className="mt-0.5 shrink-0 text-ink-soft" />
          </button>
        ))}
        <Button variant="soft" onClick={onClose}>
          Yopish
        </Button>
      </div>
    </div>
  )
}

export function VerbsLearnPage() {
  const query = useVerbData()
  const dash = useDashboard()
  const [level, setLevel] = useState<Level | 'all'>('all')
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState<Verb | null>(null)
  if (!query.data) return <Loading query={query} />
  const q = search.trim().toLowerCase()
  const verbs = query.data.verbs.filter(
    (v) =>
      (level === 'all' || v.level === level) &&
      (!q || [v.v1, v.v2, v.v3, v.uz].some((x) => x.toLowerCase().includes(q))),
  )
  return (
    <div className="flex flex-col gap-3">
      <PageHeader title="Learn" />
      <label className="card flex items-center gap-2 px-3 py-2">
        <Search size={18} className="text-ink-soft" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Qidirish: go, went, bormoq…"
          className="w-full bg-transparent py-1 outline-none"
        />
      </label>
      <div className="flex gap-1.5">
        {(['all', ...LEVELS] as const).map((l) => (
          <button
            key={l}
            type="button"
            onClick={() => setLevel(l)}
            className={clsx(
              'rounded-full px-3.5 py-1.5 text-sm font-bold',
              level === l ? 'bg-brand-500 text-white' : 'bg-white text-brand-700',
            )}
          >
            {l === 'all' ? 'Hammasi' : l}
          </button>
        ))}
      </div>
      <ul className="card divide-y divide-line">
        {verbs.map((v) => {
          const st = dash.data?.progress[v.id]?.status ?? 'new'
          return (
            <li key={v.id}>
              <button
                type="button"
                onClick={() => setOpen(v)}
                className="flex w-full items-center gap-3 px-4 py-3 text-left"
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-bold">
                    {v.v1} – {v.v2} – {v.v3}
                  </span>
                  <span className="block truncate text-xs text-ink-soft">{v.uz}</span>
                </span>
                <span
                  className={clsx(
                    'rounded-full px-2 py-0.5 text-[10px] font-bold',
                    STATUS[st].tone,
                  )}
                >
                  {STATUS[st].label}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      {open && <VerbDetail verb={open} onClose={() => setOpen(null)} />}
    </div>
  )
}

// --- flashcards -------------------------------------------------------------------------------

export function FlashcardDeck({ verbs, onExit }: { verbs: Verb[]; onExit(): void }) {
  const client = useQueryClient()
  const deck = useMemo(() => shuffle(verbs).slice(0, 20), [verbs])
  const [index, setIndex] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const [results, setResults] = useState<{ verb: string; correct: boolean }[]>([])
  const [xp, setXp] = useState<number | null>(null)
  const card = deck[index]

  // This card and the next one are ready before the student taps.
  useEffect(() => {
    if (deck[index]) preloadVerb(deck[index])
    if (deck[index + 1]) preloadVerb(deck[index + 1])
  }, [deck, index])

  useEffect(() => {
    if (index === deck.length && deck.length) {
      void client.invalidateQueries({ queryKey: ['verbs', 'dashboard'] })
    }
  }, [index, deck.length, client])

  if (!card)
    return (
      <div className="card flex flex-col items-center gap-3 p-6 text-center">
        <p className="text-4xl">🎉</p>
        <p className="text-xl font-extrabold">
          {results.filter((r) => r.correct).length} / {results.length} bilardingiz
        </p>
        {xp !== null && (
          <p className="rounded-full bg-amber-100 px-3 py-1 font-extrabold text-amber-700">
            +{xp} XP
          </p>
        )}
        <Button onClick={onExit}>Tayyor</Button>
      </div>
    )
  const answer = (knew: boolean) => {
    haptic(knew ? 'success' : 'light')
    // Saved at once: leaving the deck early keeps what was answered.
    void post<{ xp: number }>('/verbs/answers', {
      answers: [{ verb: card.id, correct: knew, mode: 'flashcard' }],
    })
      .then((r) => setXp((x) => (x ?? 0) + r.xp))
      .catch(() => undefined)
    setResults((r) => [...r, { verb: card.id, correct: knew }])
    setFlipped(false)
    window.setTimeout(() => setIndex((i) => i + 1), 150)
  }
  return (
    <div className="flex flex-col gap-4">
      <p className="text-center text-xs font-bold text-ink-soft">
        {index + 1} / {deck.length} · kartochkani bosib aylantiring
      </p>
      <div className="[perspective:1000px]">
        <button
          type="button"
          onClick={() => setFlipped(!flipped)}
          className={clsx(
            'relative h-72 w-full transition-transform duration-500 [transform-style:preserve-3d]',
            flipped && '[transform:rotateY(180deg)]',
          )}
        >
          <span className="card absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 [backface-visibility:hidden]">
            <span className="text-4xl font-extrabold">{card.v1}</span>
            <span className="text-sm text-ink-soft">{card.ipa.v1}</span>
            <span className="text-base font-bold text-brand-700">{card.uz}</span>
            <span className="mt-2 text-xs text-ink-soft">V2 va V3 ni eslang…</span>
          </span>
          <span className="card absolute inset-0 flex flex-col items-center justify-center gap-2 bg-gradient-to-b from-brand-50 to-white p-6 [backface-visibility:hidden] [transform:rotateY(180deg)]">
            <span className="text-2xl font-extrabold">
              {card.v1} – {card.v2} – {card.v3}
            </span>
            <span className="text-xs text-ink-soft">
              {card.ipa.v1} {card.ipa.v2} {card.ipa.v3}
            </span>
            <span className="text-sm italic">“{card.examples[1].text}”</span>
          </span>
        </button>
      </div>
      <div className="flex justify-center gap-2">
        {(['v1', 'v2', 'v3'] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => say(card, f)}
            className="flex items-center gap-1 rounded-full bg-brand-50 px-3 py-1.5 text-xs font-bold text-brand-700"
          >
            <Volume2 size={14} /> {card[f]}
          </button>
        ))}
      </div>
      {flipped ? (
        <div className="grid grid-cols-2 gap-2">
          <Button variant="soft" onClick={() => answer(false)}>
            😕 Bilmadim
          </Button>
          <Button onClick={() => answer(true)}>😀 Bilaman</Button>
        </div>
      ) : (
        <Button onClick={() => setFlipped(true)}>Javobni ko'rish</Button>
      )}
    </div>
  )
}

function useSet() {
  const [params] = useSearchParams()
  const data = useVerbData()
  const level = params.get('level') as Level | null
  const group = params.get('group') as Group | null
  const verbs = (data.data?.verbs ?? []).filter(
    (v) => (!level || v.level === level) && (!group || v.group === group),
  )
  return { data, verbs, level, group }
}

function SetPicker({ base }: { base: string }) {
  const [params] = useSearchParams()
  const current = params.get('level') ?? params.get('group') ?? ''
  return (
    <div className="flex gap-1.5 overflow-x-auto">
      {[
        ['', 'Hammasi'],
        ...LEVELS.map((l) => [`level=${l}`, l]),
        ...GROUPS.map((g) => [`group=${g}`, g.split('').join('-')]),
      ].map(([q, label]) => (
        <Link
          key={q}
          to={`${base}${q ? `?${q}` : ''}`}
          replace
          className={clsx(
            'shrink-0 rounded-full px-3 py-1.5 text-sm font-bold',
            (q.split('=')[1] ?? '') === current
              ? 'bg-brand-500 text-white'
              : 'bg-white text-brand-700',
          )}
        >
          {label}
        </Link>
      ))}
    </div>
  )
}

export function VerbsFlashcardsPage() {
  const { data, verbs } = useSet()
  const [round, setRound] = useState(0)
  if (!data.data) return <Loading query={data} />
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Flashcards" />
      <SetPicker base="/verbs/flashcards" />
      <FlashcardDeck
        key={`${round}-${verbs.length}-${verbs[0]?.id}`}
        verbs={verbs}
        onExit={() => setRound(round + 1)}
      />
    </div>
  )
}

// --- practice ---------------------------------------------------------------------------------

const KINDS: Kind[] = ['mcq', 'context', 'gap', 'type', 'build', 'match']

export function VerbsPracticePage() {
  const { data, verbs } = useSet()
  const [activity, setActivity] = useState<Kind | 'mixed' | 'timed' | null>(null)
  const [round, setRound] = useState(0)
  if (!data.data) return <Loading query={data} />
  const all = data.data.verbs
  if (activity) {
    const exit = () => {
      setActivity(null)
      setRound(round + 1)
    }
    return (
      <div className="flex flex-col gap-4">
        <PageHeader
          title={
            activity === 'timed'
              ? '⏱ Timed challenge'
              : activity === 'mixed'
                ? 'Aralash'
                : KIND_INFO[activity].title
          }
        />
        {activity === 'timed' ? (
          <Timed key={round} all={verbs.length >= 4 ? verbs : all} onExit={exit} />
        ) : (
          <Session
            key={round}
            verbs={verbs}
            all={all}
            kinds={activity === 'mixed' ? KINDS : [activity]}
            mode={activity === 'mixed' ? 'mcq' : activity}
            onExit={exit}
          />
        )}
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Practice" />
      <SetPicker base="/verbs/practice" />
      <p className="text-xs text-ink-soft">
        {verbs.length} ta fe'l tanlandi · har mashqda 10 ta savol
      </p>
      <div className="grid grid-cols-2 gap-2">
        {KINDS.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setActivity(k)}
            className="card pressable flex flex-col gap-1 p-4 text-left"
          >
            <span className="text-2xl">{KIND_INFO[k].icon}</span>
            <span className="font-extrabold">{KIND_INFO[k].title}</span>
            <span className="text-xs text-ink-soft">{KIND_INFO[k].text}</span>
          </button>
        ))}
        <button
          type="button"
          onClick={() => setActivity('mixed')}
          className="card pressable flex flex-col gap-1 p-4 text-left"
        >
          <span className="text-2xl">🎲</span>
          <span className="font-extrabold">Aralash</span>
          <span className="text-xs text-ink-soft">Hamma turdagi savollar</span>
        </button>
        <button
          type="button"
          onClick={() => setActivity('timed')}
          className="card pressable flex flex-col gap-1 bg-gradient-to-br from-rose-50 to-white p-4 text-left"
        >
          <span className="text-2xl">⏱️</span>
          <span className="font-extrabold">Timed challenge</span>
          <span className="text-xs text-ink-soft">60 soniyada imkon qadar ko'p · +5 XP bonus</span>
        </button>
      </div>
    </div>
  )
}

// --- groups ---------------------------------------------------------------------------------

export function VerbsGroupsPage() {
  const query = useVerbData()
  const [open, setOpen] = useState<Verb | null>(null)
  if (!query.data) return <Loading query={query} />
  const { groups, verbs } = query.data
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Verb Groups" />
      {GROUPS.map((g) => {
        const items = verbs.filter((v) => v.group === g)
        return (
          <section key={g} className="card flex flex-col gap-2 p-4">
            <div className="flex items-center justify-between">
              <p className="text-lg font-extrabold">{groups[g].name}</p>
              <span className="text-xs text-ink-soft">{items.length} ta</span>
            </div>
            <p className="text-sm text-ink-soft">{groups[g].text}</p>
            <div className="flex flex-wrap gap-1.5">
              {items.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setOpen(v)}
                  className="rounded-xl bg-brand-50 px-2.5 py-1 text-sm font-semibold text-brand-800"
                >
                  {v.v1}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Link to={`/verbs/flashcards?group=${g}`}>
                <Button variant="soft" className="py-2.5">
                  🃏 Kartochkalar
                </Button>
              </Link>
              <Link to={`/verbs/practice?group=${g}`}>
                <Button className="py-2.5">🎯 Mashq</Button>
              </Link>
            </div>
          </section>
        )
      })}
      {open && <VerbDetail verb={open} onClose={() => setOpen(null)} />}
    </div>
  )
}

// --- revision ----------------------------------------------------------------------------------

export function VerbsRevisionPage() {
  const data = useVerbData()
  const navigate = useNavigate()
  const queue = useQuery({
    queryKey: ['verbs', 'review'],
    queryFn: () => api<{ verbs: string[] }>('/verbs/review'),
    staleTime: Infinity,
    gcTime: 0,
  })
  if (!data.data) return <Loading query={data} />
  if (!queue.data) return <Loading query={queue} />
  const byId = new Map(data.data.verbs.map((v) => [v.id, v]))
  const verbs = queue.data.verbs.map((id) => byId.get(id)).filter((v): v is Verb => Boolean(v))
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Revision" />
      {verbs.length === 0 ? (
        <div className="card flex flex-col items-center gap-3 p-6 text-center">
          <p className="text-4xl">✅</p>
          <p className="font-extrabold">Bugun takrorlash shart emas</p>
          <p className="text-sm text-ink-soft">
            Fe'llar o'z vaqtida qaytib keladi: to'g'ri javob bergan sari kamroq, xato qilganlar esa
            tezroq.
          </p>
          <Button onClick={() => navigate('/verbs/practice')}>Yangi fe'llarni mashq qilish</Button>
        </div>
      ) : (
        <>
          <p className="text-sm text-ink-soft">
            {verbs.length} ta fe'l. Avval xato qilinganlari va eng qiyinlari.
          </p>
          <Session
            verbs={verbs}
            all={data.data.verbs}
            kinds={['mcq', 'context', 'type', 'gap']}
            mode="review"
            count={verbs.length}
            onExit={() => navigate('/verbs')}
          />
        </>
      )}
    </div>
  )
}

// --- my progress -------------------------------------------------------------------------------

export function VerbsProgressPage() {
  const query = useDashboard()
  const data = useVerbData()
  if (!query.data) return <Loading query={query} />
  const d = query.data
  const total = Object.values(d.counts).reduce((a, b) => a + b, 0)
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="My Progress" />
      <div className="grid grid-cols-2 gap-2 text-center">
        {[
          [d.xp.total, 'jami XP'],
          [d.accuracy === null ? '—' : `${d.accuracy}%`, `aniqlik (${d.answers} javob)`],
          [d.learned, 'yodlangan'],
          [d.streak.longest, 'eng uzun streak'],
        ].map(([v, l]) => (
          <div key={String(l)} className="card p-3">
            <p className="text-2xl font-extrabold text-brand-700">{v}</p>
            <p className="text-[11px] text-ink-soft">{l}</p>
          </div>
        ))}
      </div>
      <section className="card flex flex-col gap-2 p-4">
        <p className="text-sm font-extrabold">Holat bo'yicha</p>
        <div className="flex h-4 overflow-hidden rounded-full">
          {(['mastered', 'familiar', 'learning', 'new'] as const).map((s) => (
            <span
              key={s}
              className={clsx(STATUS[s].tone.split(' ')[0], 'h-full')}
              style={{ width: `${(100 * d.counts[s]) / total}%` }}
              title={`${STATUS[s].label}: ${d.counts[s]}`}
            />
          ))}
        </div>
        <div className="grid grid-cols-2 gap-1 text-xs">
          {(['mastered', 'familiar', 'learning', 'new'] as const).map((s) => (
            <span key={s} className="flex items-center gap-1.5">
              <span className={clsx('size-3 rounded', STATUS[s].tone.split(' ')[0])} />
              {STATUS[s].label}: <b>{d.counts[s]}</b>
            </span>
          ))}
        </div>
      </section>
      {d.difficult.length > 0 && (
        <section className="card flex flex-col gap-2 p-4">
          <p className="text-sm font-extrabold">😓 Qiyin fe'llar</p>
          {d.difficult.map((x) => {
            const v = data.data?.verbs.find((y) => y.id === x.verb)
            return (
              <div key={x.verb} className="flex items-center gap-2 text-sm">
                <span className="flex-1 font-bold">
                  {v ? `${v.v1} – ${v.v2} – ${v.v3}` : x.verb}
                </span>
                <span className="text-xs text-rose-600">✗ {x.wrong}</span>
                <span className="text-xs text-emerald-600">✓ {x.correct}</span>
                <span className="w-10 text-right text-xs font-bold">{x.mastery}%</span>
              </div>
            )
          })}
          <Link to="/verbs/revision">
            <Button variant="soft" className="py-2.5">
              Takrorlash
            </Button>
          </Link>
        </section>
      )}
      <section className="flex flex-col gap-2">
        <h2 className="px-1 font-extrabold">🏅 Nishonlar</h2>
        <div className="grid grid-cols-3 gap-2 md:grid-cols-5">
          {d.badges.map((b) => (
            <div
              key={b.code}
              title={b.text}
              className={clsx(
                'card flex flex-col items-center gap-1 p-3 text-center',
                !b.earned_at && 'opacity-45 grayscale',
              )}
            >
              <span className="text-3xl">{b.earned_at ? b.icon : '🔒'}</span>
              <span className="text-xs font-bold">{b.title}</span>
              <span className="text-[10px] leading-tight text-ink-soft">{b.text}</span>
            </div>
          ))}
        </div>
      </section>
      <section className="card flex flex-col p-2">
        <p className="px-2 py-1 text-sm font-extrabold">Har bir fe'l</p>
        {data.data?.verbs
          .filter((v) => d.progress[v.id])
          .map((v) => {
            const p = d.progress[v.id]
            return (
              <div
                key={v.id}
                className="flex items-center gap-2 border-t border-line px-2 py-2 text-xs"
              >
                <span className="flex-1 font-bold">{v.v1}</span>
                <span className={clsx('rounded-full px-2 py-0.5 font-bold', STATUS[p.status].tone)}>
                  {STATUS[p.status].label}
                </span>
                <span className="w-14 text-right text-ink-soft">
                  ✓{p.correct} ✗{p.wrong}
                </span>
                <span className="w-20 text-right text-ink-soft">
                  {p.next_review
                    ? `🔁 ${p.next_review.slice(5).split('-').reverse().join('.')}`
                    : ''}
                </span>
              </div>
            )
          })}
      </section>
    </div>
  )
}
