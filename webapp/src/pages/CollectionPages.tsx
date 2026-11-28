import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import {
  BookOpen,
  Check,
  ChevronRight,
  ExternalLink,
  Lock,
  Play,
  Shuffle,
  Keyboard,
  Layers,
  Puzzle,
  Swords,
  Target,
  TextCursorInput,
  type LucideIcon,
} from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'

import {
  useCollection,
  useCollectionItems,
  useCollections,
  useRefreshCollection,
  type CollectionCard,
  type CollectionView,
  type GameId,
  type Round,
} from '@/collections/api'
import {
  FlashcardsGame,
  MatchGame,
  QuizGame,
  ResultScreen,
  SpeakIcon,
  TypingGame,
  type GameProps,
  type Played,
} from '@/collections/Play'
import { GAME_META } from '@/collections/speak'
import { PageHeader } from '@/components/layout'
import { useSchool } from '@/api/hooks'
import { EmptyState, ErrorState, IconTile, ProgressBar, Skeleton } from '@/components/ui'
import { post } from '@/lib/api'
import { openExternal } from '@/lib/telegram'

const GAME_UI: Record<GameId, (props: GameProps) => React.ReactNode> = {
  gap: QuizGame,
  flashcards: FlashcardsGame,
  quiz: QuizGame,
  reverse: QuizGame,
  match: MatchGame,
  typing: TypingGame,
}

const percent = (a: number, b: number) => (b ? Math.round((100 * a) / b) : 0)

/** The teacher's sections as Laylo-style cards (Extra Practice, Games or inside a course). */
export function CollectionTiles({
  placement,
  courseId,
  title,
}: {
  placement?: 'practice' | 'games'
  courseId?: number
  title?: string
}) {
  const query = useCollections({ placement, course_id: courseId })
  if (!query.data?.length) return null
  return (
    <div className="flex flex-col gap-2">
      {title && <h2 className="mt-1 px-1 text-lg font-extrabold">{title}</h2>}
      <div className="grid gap-3 md:grid-cols-2">
        {query.data.map((c) => (
          <CollectionTile key={c.id} c={c} />
        ))}
      </div>
    </div>
  )
}

function CollectionTile({ c }: { c: CollectionCard }) {
  const { t } = useTranslation()
  return (
    <Link to={`/c/${c.id}`} className="card pressable flex items-center gap-3 p-4">
      <span
        className="grid size-12 shrink-0 place-items-center rounded-2xl text-2xl"
        style={{ background: `${c.color}22` }}
      >
        {c.icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-extrabold">{c.title}</span>
        <span className="block truncate text-xs text-ink-soft">
          {c.subtitle || t(`collections.kinds.${c.kind}`)}
        </span>
        {c.kind !== 'embed' && c.total > 0 && (
          <span className="mt-1.5 flex items-center gap-2">
            <ProgressBar value={percent(c.learned, c.total)} />
            <span className="shrink-0 text-[11px] font-bold text-ink-soft">
              {c.learned}/{c.total}
            </span>
          </span>
        )}
      </span>
      <ChevronRight className="shrink-0 text-ink-soft" size={20} />
    </Link>
  )
}

function Header({ c }: { c: CollectionView }) {
  const { t } = useTranslation()
  return (
    <div
      className="card flex flex-col gap-3 p-5"
      style={{ background: `linear-gradient(135deg, ${c.color}1f, white 70%)` }}
    >
      <div className="flex items-center gap-3">
        <span className="text-4xl">{c.icon}</span>
        <div className="min-w-0 flex-1">
          {c.subtitle && <p className="text-sm text-ink-soft">{c.subtitle}</p>}
          {c.kind !== 'embed' && (
            <p className="text-3xl font-extrabold" style={{ color: c.color }}>
              {c.learned}
              <span className="text-lg text-ink-soft"> / {c.total}</span>
            </p>
          )}
        </div>
      </div>
      {c.kind !== 'embed' && <ProgressBar value={percent(c.learned, c.total)} />}
      {c.description && <p className="text-sm text-ink-soft">{c.description}</p>}
      {c.kind !== 'embed' && (
        <p className="text-xs text-ink-soft">{t('collections.learnedHint')}</p>
      )}
    </div>
  )
}

function GameButtons({
  c,
  groups,
  mistakes,
}: {
  c: CollectionView
  groups?: number[]
  mistakes?: boolean
}) {
  const { t } = useTranslation()
  const query = new URLSearchParams()
  if (groups?.length) query.set('groups', groups.join(','))
  if (mistakes) query.set('mistakes', '1')
  return (
    <div className="grid grid-cols-2 gap-3">
      {c.games.map((g) => (
        <Link
          key={g}
          to={`/c/${c.id}/play/${g}?${query}`}
          className={clsx(
            'card pressable relative flex flex-col gap-1 overflow-hidden bg-gradient-to-br p-4 text-white',
            GAME_META[g].tone,
          )}
        >
          <span className="absolute -right-1 -bottom-3 text-5xl opacity-30">
            {GAME_META[g].emoji}
          </span>
          <span className="text-lg font-extrabold">{t(`collections.games.${g}.name`)}</span>
          <span className="max-w-[85%] text-xs opacity-90">{t(`collections.games.${g}.text`)}</span>
        </Link>
      ))}
    </div>
  )
}

function BattleLink({ c }: { c: CollectionView }) {
  const { t } = useTranslation()
  if (!c.battle || c.total < 8 || c.kind === 'forms') return null
  return (
    <Link
      to="/battle"
      onClick={() => {
        try {
          localStorage.setItem('battle_source', `c${c.id}`)
        } catch {
          /* storage unavailable */
        }
      }}
      className="card pressable flex items-center gap-3 bg-gradient-to-r from-orange-500 to-rose-500 p-4 text-white"
    >
      <span className="grid size-11 place-items-center rounded-2xl bg-white/20">
        <Swords size={22} />
      </span>
      <span className="flex-1">
        <span className="block font-extrabold">Battle</span>
        <span className="block text-xs opacity-90">{t('collections.battleText')}</span>
      </span>
      <ChevronRight size={20} />
    </Link>
  )
}

/** One section: days map, units, a forms table or an outside activity. */
export function CollectionPage() {
  const { t } = useTranslation()
  const id = Number(useParams().id)
  const query = useCollection(id)
  if (query.isPending) return <Skeleton className="h-96" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const c = query.data

  if (c.kind === 'embed') {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title={c.title} />
        <Header c={c} />
        <div className="card overflow-hidden">
          <iframe
            src={c.url}
            title={c.title}
            className="h-[70vh] w-full border-0"
            allow="autoplay; fullscreen; microphone"
            allowFullScreen
          />
        </div>
        <button
          type="button"
          onClick={() => openExternal(c.url)}
          className="pressable flex items-center justify-center gap-2 rounded-full bg-brand-100 py-3 font-bold text-brand-700"
        >
          <ExternalLink size={18} /> {t('collections.openOutside')}
        </button>
      </div>
    )
  }

  if (c.total === 0) {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title={c.title} />
        <EmptyState icon={BookOpen} title={c.title} text={t('collections.empty')} />
      </div>
    )
  }

  const today = c.groups.find((g) => !g.done && !g.locked)
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={c.title} />
      <Header c={c} />

      {c.kind === 'forms' ? (
        <>
          <Link to={`/c/${c.id}/learn`} className="card pressable flex items-center gap-3 p-4">
            <span className="grid size-11 place-items-center rounded-2xl bg-violet-100 text-2xl">
              📖
            </span>
            <span className="flex-1">
              <span className="block font-extrabold">{t('collections.learn')}</span>
              <span className="block text-xs text-ink-soft">{c.form_names.join(' · ')}</span>
            </span>
            <ChevronRight className="text-ink-soft" size={20} />
          </Link>
          <GameButtons c={c} />
        </>
      ) : (
        <>
          {c.kind === 'word_path' && today && (
            <Link
              to={`/c/${c.id}/g/${today.group}`}
              className="card pressable flex items-center gap-4 p-4 text-white"
              style={{ background: `linear-gradient(90deg, ${c.color}, ${c.color}cc)` }}
            >
              <span className="grid size-12 place-items-center rounded-full bg-white/20">
                <Play size={22} fill="currentColor" className="ml-0.5" />
              </span>
              <div className="flex-1">
                <p className="text-xs font-semibold opacity-80">{t('path.today')}</p>
                <p className="text-lg font-extrabold">{t('path.day', { n: today.group })}</p>
              </div>
              <span className="text-sm font-bold opacity-90">
                {t('vocab.words', { count: today.count })}
              </span>
            </Link>
          )}
          {c.kind === 'word_path' ? (
            <>
              <h2 className="mt-1 px-1 text-lg font-extrabold">{t('path.days')}</h2>
              <div className="grid grid-cols-5 gap-2">
                {c.groups.map((g) => {
                  const cls = clsx(
                    'flex aspect-square flex-col items-center justify-center gap-0.5 rounded-2xl border-2',
                    g.done && 'border-emerald-200 bg-emerald-50',
                    !g.done && !g.locked && 'pressable border-brand-400 bg-brand-50',
                    g.locked && 'border-line bg-surface opacity-60',
                  )
                  const inner = (
                    <>
                      <span className="text-sm font-extrabold">{g.group}</span>
                      {g.done ? (
                        <Check size={14} className="text-success" />
                      ) : g.locked ? (
                        <Lock size={12} className="text-ink-soft/60" />
                      ) : (
                        <Play size={12} className="text-brand-600" fill="currentColor" />
                      )}
                    </>
                  )
                  return g.locked ? (
                    <div key={g.group} className={cls}>
                      {inner}
                    </div>
                  ) : (
                    <Link key={g.group} to={`/c/${c.id}/g/${g.group}`} className={cls}>
                      {inner}
                    </Link>
                  )
                })}
              </div>
            </>
          ) : (
            <>
              {today && (
                <Link
                  to={`/c/${c.id}/g/${today.group}`}
                  className="card pressable flex items-center gap-4 p-4 text-white"
                  style={{ background: `linear-gradient(90deg, ${c.color}, ${c.color}bb)` }}
                >
                  <span className="grid size-12 place-items-center rounded-full bg-white/20">
                    <Play size={22} fill="currentColor" className="ml-0.5" />
                  </span>
                  <div className="flex-1">
                    <p className="text-xs font-semibold opacity-80">{t('collections.continue')}</p>
                    <p className="text-lg font-extrabold">{t('vocab.unit', { n: today.group })}</p>
                  </div>
                  <span className="text-lg font-extrabold">
                    {percent(today.learned, today.count)}%
                  </span>
                </Link>
              )}
              <div className="grid grid-cols-2 gap-3">
                <Link to={`/c/${c.id}/g/0`} className="card pressable flex flex-col gap-2 p-4">
                  <span className="grid size-11 place-items-center rounded-2xl bg-sky-100 text-sky-600">
                    <Shuffle size={22} />
                  </span>
                  <span className="font-extrabold">{t('collections.mixedTitle')}</span>
                  <span className="text-xs text-ink-soft">{t('collections.mixed')}</span>
                </Link>
                <Link
                  to={
                    c.mistakes
                      ? `/c/${c.id}/play/${c.games.includes('quiz') ? 'quiz' : c.games[0]}?mistakes=1`
                      : `/c/${c.id}`
                  }
                  className={clsx(
                    'card flex flex-col gap-2 p-4',
                    c.mistakes ? 'pressable' : 'opacity-60',
                  )}
                >
                  <span className="grid size-11 place-items-center rounded-2xl bg-rose-100 text-rose-600">
                    <Target size={22} />
                  </span>
                  <span className="font-extrabold">{t('vocab.practiseMistakes')}</span>
                  <span className="text-xs text-ink-soft">
                    {t('vocab.words', { count: c.mistakes })}
                  </span>
                </Link>
              </div>
              <h2 className="mt-1 px-1 text-lg font-extrabold">{t('collections.units')}</h2>
              <div className="grid grid-cols-2 gap-3">
                {c.groups.map((g) => (
                  <Link
                    key={g.group}
                    to={`/c/${c.id}/g/${g.group}`}
                    className={clsx(
                      'card pressable flex flex-col gap-1.5 p-4',
                      today?.group === g.group && 'ring-2',
                    )}
                    style={
                      today?.group === g.group
                        ? { ['--tw-ring-color' as string]: `${c.color}88` }
                        : undefined
                    }
                  >
                    <span className="flex items-center justify-between font-extrabold">
                      {t('vocab.unit', { n: g.group })}
                      <ChevronRight size={16} className="text-ink-soft" />
                    </span>
                    <span className="text-xs text-ink-soft">
                      {t('vocab.words', { count: g.count })}
                    </span>
                    <span className="flex items-center gap-2">
                      <ProgressBar value={percent(g.learned, g.count)} />
                      <span className="text-xs font-bold">{percent(g.learned, g.count)}%</span>
                    </span>
                  </Link>
                ))}
              </div>
            </>
          )}
        </>
      )}

      {c.mistakes > 0 && c.kind !== 'word_units' && (
        <Link
          to={`/c/${c.id}/play/${c.games.includes('quiz') ? 'quiz' : c.games[0]}?mistakes=1`}
          className="card pressable flex items-center gap-3 p-4"
        >
          <span className="grid size-11 place-items-center rounded-2xl bg-rose-100 text-rose-600">
            <Target size={22} />
          </span>
          <span className="flex-1">
            <span className="block font-extrabold">{t('collections.revision')}</span>
            <span className="block text-xs text-ink-soft">
              {t('collections.mistakesCount', { count: c.mistakes })}
            </span>
          </span>
          <ChevronRight className="text-ink-soft" size={20} />
        </Link>
      )}
      <BattleLink c={c} />
    </div>
  )
}

/** Laylo's four vocabulary games, built from the teacher's CSV. */
type VocabGame = 'learn' | 'gap' | 'match' | 'spelling'
const VOCAB_GAMES: { id: VocabGame; icon: LucideIcon; tone: string; needs: GameId }[] = [
  { id: 'learn', icon: Layers, tone: 'bg-violet-100 text-violet-600', needs: 'flashcards' },
  { id: 'gap', icon: TextCursorInput, tone: 'bg-sky-100 text-sky-600', needs: 'gap' },
  { id: 'match', icon: Puzzle, tone: 'bg-emerald-100 text-emerald-600', needs: 'match' },
  { id: 'spelling', icon: Keyboard, tone: 'bg-amber-100 text-amber-600', needs: 'typing' },
]

/** "TR → UZ" / "UZ → TR": the language taught and the students' language. */
function useDirectionNames() {
  const { school } = useSchool()
  const target = (school?.target_language.code ?? 'en').toUpperCase()
  const own = (school?.default_language ?? 'uz').toUpperCase()
  return { fwd: `${target} → ${own}`, rev: `${own} → ${target}` }
}

/** A day or a unit (or every unit, "Mixed"): direction and the four games, like Laylo. */
export function CollectionGroupPage() {
  const { t } = useTranslation()
  const params = useParams()
  const id = Number(params.id)
  const group = Number(params.group)
  const c = useCollection(id)
  const items = useCollectionItems(id, group || null)
  const names = useDirectionNames()
  const [direction, setDirection] = useState<'fwd' | 'rev'>(() => {
    try {
      return localStorage.getItem('collections.direction') === 'rev' ? 'rev' : 'fwd'
    } catch {
      return 'fwd'
    }
  })
  const [showWords, setShowWords] = useState(false)
  if (c.isPending || items.isPending) return <Skeleton className="h-96" />
  if (c.error) return <ErrorState error={c.error} onRetry={c.refetch} />
  if (items.error) return <ErrorState error={items.error} onRetry={items.refetch} />
  const label =
    group === 0
      ? t('collections.mixedTitle')
      : c.data.kind === 'word_path'
        ? t('path.day', { n: group })
        : t('vocab.unit', { n: group })
  const hasGap = group
    ? c.data.groups.find((g) => g.group === group)?.gap
    : c.data.groups.some((g) => g.gap)
  const games = VOCAB_GAMES.filter(
    (g) => c.data.games.includes(g.needs) && (g.id !== 'gap' || hasGap),
  )
  const pick = (d: 'fwd' | 'rev') => {
    setDirection(d)
    try {
      localStorage.setItem('collections.direction', d)
    } catch {
      /* storage unavailable */
    }
  }
  const query = new URLSearchParams({ dir: direction })
  if (group) query.set('groups', String(group))
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={label} />
      <p className="-mt-3 text-center text-sm text-ink-soft">
        {t('vocab.words', { count: items.data.length })}
      </p>
      <div className="card flex items-center justify-between gap-3 p-4">
        <span className="font-extrabold">{t('collections.direction')}</span>
        <span className="flex gap-1 rounded-full bg-brand-50 p-1">
          {(['fwd', 'rev'] as const).map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => pick(d)}
              className={clsx(
                'rounded-full px-3 py-1.5 text-sm font-extrabold whitespace-nowrap',
                direction === d ? 'bg-brand-500 text-white shadow-card' : 'text-brand-700',
              )}
            >
              {names[d]}
            </button>
          ))}
        </span>
      </div>
      <h2 className="px-1 text-lg font-extrabold">{t('collections.chooseGame')}</h2>
      <div className="flex flex-col gap-3">
        {games.map(({ id: game, icon: Icon, tone }) => (
          <Link
            key={game}
            to={`/c/${id}/play/${game}?${query}`}
            className="card pressable flex items-center gap-3 p-4"
          >
            <IconTile icon={Icon} tone={tone} />
            <span className="min-w-0 flex-1">
              <span className="block font-extrabold">{t(`collections.vocab.${game}.name`)}</span>
              <span className="block text-xs text-ink-soft">
                {t(`collections.vocab.${game}.text`)}
              </span>
            </span>
            <ChevronRight className="text-ink-soft" size={20} />
          </Link>
        ))}
      </div>
      {group > 0 && (
        <button
          type="button"
          onClick={() => setShowWords((v) => !v)}
          className="self-center text-sm font-bold text-brand-600"
        >
          {showWords ? t('collections.hideWords') : t('collections.showWords')}
        </button>
      )}
      {showWords && (
        <div className="card flex flex-col divide-y divide-line">
          {items.data.map((w) => (
            <div key={w.id} className="flex items-center gap-3 px-4 py-3">
              <SpeakIcon itemId={w.id} text={w.term} />
              <div className="min-w-0 flex-1">
                <p className="font-extrabold break-words">
                  {w.term}
                  {w.transcription && (
                    <span className="ml-2 text-xs font-normal text-ink-soft">
                      [{w.transcription}]
                    </span>
                  )}
                </p>
                <p className="text-sm text-ink-soft">{w.translation}</p>
                {w.example && <p className="mt-0.5 text-xs">{w.example}</p>}
              </div>
              {w.box > 0 && <Check size={18} className="shrink-0 text-success" />}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/** Forms table: every word with all its forms (like the Irregular Verbs "Learn" page). */
export function CollectionLearnPage() {
  const { t } = useTranslation()
  const id = Number(useParams().id)
  const c = useCollection(id)
  const items = useCollectionItems(id)
  const [filter, setFilter] = useState('')
  if (c.isPending || items.isPending) return <Skeleton className="h-96" />
  if (c.error) return <ErrorState error={c.error} onRetry={c.refetch} />
  if (items.error) return <ErrorState error={items.error} onRetry={items.refetch} />
  const needle = filter.trim().toLowerCase()
  const rows = items.data.filter(
    (w) =>
      !needle ||
      (w.forms ?? []).some((f) => f.toLowerCase().includes(needle)) ||
      w.translation.toLowerCase().includes(needle),
  )
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={`${c.data.title} · ${t('collections.learn')}`} />
      <input
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        placeholder={t('collections.search')}
        className="w-full rounded-2xl border-2 border-line bg-surface px-4 py-3 outline-none focus:border-brand-400"
      />
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-ink-soft">
              <th className="p-3" />
              {c.data.form_names.map((n) => (
                <th key={n} className="p-3 font-bold">
                  {n}
                </th>
              ))}
              <th className="p-3 font-bold">{t('collections.translation')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((w) => (
              <tr key={w.id} className="border-b border-line/60 last:border-0">
                <td className="p-2">
                  <SpeakIcon itemId={w.id} text={(w.forms ?? []).join(', ')} part="forms" />
                </td>
                {c.data.form_names.map((n, i) => (
                  <td key={n} className={clsx('p-3', i === 0 ? 'font-extrabold' : 'font-semibold')}>
                    {w.forms?.[i] ?? '—'}
                  </td>
                ))}
                <td className="p-3 text-ink-soft">{w.translation}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/** A round of one game. The server builds and grades it.
 * learn = Flashcards, then a Quiz on the same words; spelling = typing against a 60 s clock. */
export function CollectionPlayPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const params = useParams()
  const [search] = useSearchParams()
  const id = Number(params.id)
  const game = params.game as GameId | VocabGame
  const direction = search.get('dir') === 'rev' ? 'rev' : 'fwd'
  const groups = (search.get('groups') ?? '')
    .split(',')
    .map(Number)
    .filter((n) => n > 0)
  const [mistakes, setMistakes] = useState(search.get('mistakes') === '1')
  const [nonce, setNonce] = useState(0)
  const [stage, setStage] = useState<'cards' | 'quiz'>('cards')
  const [cardsPlayed, setCardsPlayed] = useState<Played[]>([])
  const [played, setPlayed] = useState<Played[] | null>(null)
  const refresh = useRefreshCollection(id)
  const c = useCollection(id)
  const server: GameId =
    game === 'learn'
      ? stage === 'cards'
        ? 'flashcards'
        : 'quiz'
      : game === 'spelling'
        ? 'typing'
        : (game as GameId)
  const round = useQuery({
    queryKey: ['collection', id, 'round', server, groups.join(','), mistakes, direction, nonce],
    queryFn: () =>
      post<Round>(`/collections/${id}/round`, {
        game: server,
        groups: groups.length ? groups : undefined,
        mistakes,
        direction,
        size: game === 'spelling' ? 50 : 10,
        items: stage === 'quiz' ? cardsPlayed.map((p) => p.item_id) : undefined,
      }),
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  })
  const Game = GAME_UI[server]
  const title = `${
    VOCAB_GAMES.some((g) => g.id === game)
      ? t(`collections.vocab.${game}.name`)
      : t(`collections.games.${game}.name`)
  } · ${c.data?.title ?? ''}`
  const again = (onlyMistakes: boolean) => {
    setPlayed(null)
    setStage('cards')
    setCardsPlayed([])
    setMistakes(onlyMistakes)
    setNonce((n) => n + 1)
  }
  const finish = (p: Played[]) => {
    if (game === 'learn' && stage === 'cards') {
      setCardsPlayed(p)
      setStage('quiz')
      return
    }
    setPlayed(p)
    refresh()
  }
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={title} />
      {game === 'learn' && !played && (
        <p className="-mt-2 text-center text-xs font-bold text-ink-soft">
          {stage === 'cards' ? t('collections.step1') : t('collections.step2')}
        </p>
      )}
      {!Game ? (
        <ErrorState error={new Error('not_found')} />
      ) : played ? (
        <ResultScreen
          played={played}
          onAgain={() => again(false)}
          onMistakes={() => again(true)}
          onMenu={() => navigate(-1)}
        />
      ) : round.isPending ? (
        <Skeleton className="h-96" />
      ) : round.error ? (
        <p className="card p-6 text-center">{t('collections.nothingHere')}</p>
      ) : (
        <Game
          key={`${nonce}-${stage}`}
          collectionId={id}
          round={round.data}
          onFinish={finish}
          seconds={game === 'spelling' ? 60 : undefined}
        />
      )}
    </div>
  )
}
