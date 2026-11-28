import clsx from 'clsx'
import {
  Check,
  ChevronRight,
  Crown,
  ExternalLink,
  FileText,
  Film,
  Headphones,
  Link as LinkIcon,
  Lock,
  Play,
  Shuffle,
  StickyNote,
  Swords,
  Target,
  Trophy,
  Users,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router-dom'

import { useSchool } from '@/api/hooks'
import { PageHeader } from '@/components/layout'
import {
  Button,
  EmptyState,
  ErrorState,
  IconTile,
  ProgressBar,
  Segmented,
  Skeleton,
} from '@/components/ui'
import { answered, toPayload, type Answer } from '@/grammar/api'
import { Question } from '@/grammar/Question'
import { openExternal as openLink } from '@/lib/telegram'
import {
  useLeaderboard,
  useMarathon,
  useMarathonAction,
  useMarathons,
  usePracticeSet,
  usePracticeSets,
  useResources,
  useSubmitPracticeSet,
  type Leaderboard,
  type Marathon,
  type PracticeOutcome,
  type PracticeSetCard,
  type ResourceItem,
} from '@/sections/api'

const pct = (value: number) => Math.round(value * 100)

// --- Resources ---------------------------------------------------------------------------------

const RESOURCE_ICON = {
  link: { icon: LinkIcon, tone: 'bg-sky-100 text-sky-600' },
  video: { icon: Film, tone: 'bg-rose-100 text-rose-600' },
  audio: { icon: Headphones, tone: 'bg-violet-100 text-violet-600' },
  pdf: { icon: FileText, tone: 'bg-amber-100 text-amber-600' },
  note: { icon: StickyNote, tone: 'bg-emerald-100 text-emerald-600' },
} as const

function ResourceCard({ item }: { item: ResourceItem }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const style = RESOURCE_ICON[item.kind] ?? RESOURCE_ICON.link
  const isNote = item.kind === 'note'
  return (
    <div className="card flex flex-col gap-2 p-4">
      <button
        type="button"
        className="flex items-center gap-3 text-left"
        onClick={() => (isNote ? setOpen((v) => !v) : openLink(item.url))}
      >
        <IconTile icon={style.icon} tone={style.tone} />
        <span className="min-w-0 flex-1">
          <span className="block font-extrabold">{item.title}</span>
          <span className="block text-xs text-ink-soft">
            {[t(`sections.resources.kinds.${item.kind}`), item.tag].filter(Boolean).join(' · ')}
          </span>
        </span>
        {isNote ? (
          <ChevronRight className={clsx('text-ink-soft transition', open && 'rotate-90')} />
        ) : (
          <ExternalLink className="text-ink-soft" size={18} />
        )}
      </button>
      {item.description && <p className="text-sm text-ink-soft">{item.description}</p>}
      {isNote && open && (
        <p className="rounded-2xl bg-brand-50 p-3 text-sm whitespace-pre-line">{item.body}</p>
      )}
    </div>
  )
}

export function ResourcesPage() {
  const { t } = useTranslation()
  const { data, isPending, error, refetch } = useResources()
  return (
    <div className="flex flex-col gap-3">
      <PageHeader title={t('sections.resources.title')} />
      {isPending ? (
        <Skeleton className="h-40" />
      ) : error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : data.length === 0 ? (
        <EmptyState icon={FileText} title={t('sections.resources.empty')} />
      ) : (
        data.map((item) => <ResourceCard key={item.id} item={item} />)
      )}
    </div>
  )
}

// --- Extra Practice sets -----------------------------------------------------------------------

/** The teacher's practice sets, grouped (shown on the Extra Practice page). */
function useSetGroups() {
  const { t } = useTranslation()
  const { data } = usePracticeSets()
  return useMemo(() => {
    const out = new Map<string, NonNullable<typeof data>>()
    for (const item of data ?? []) {
      const key = item.group || t('sections.practice.fromTeacher')
      out.set(key, [...(out.get(key) ?? []), item])
    }
    return [...out.entries()]
  }, [data, t])
}

function SetRow({ item }: { item: PracticeSetCard }) {
  const { t } = useTranslation()
  const mixed = item.title.endsWith('· Mixed')
  return (
    <Link to={`/practice/sets/${item.id}`} className="card pressable flex items-center gap-3 p-4">
      <IconTile
        icon={mixed ? Shuffle : Target}
        tone={mixed ? 'bg-sky-100 text-sky-600' : 'bg-brand-100 text-brand-600'}
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-extrabold">{item.title}</span>
        <span className="block text-xs text-ink-soft">
          {t('sections.practice.questions', { count: item.questions })}
          {item.best !== null && ` · ${t('sections.practice.best', { score: pct(item.best) })}`}
        </span>
      </span>
      {item.best !== null && item.best >= 0.8 ? (
        <Check className="text-emerald-500" />
      ) : (
        <ChevronRight className="text-ink-soft" size={20} />
      )}
    </Link>
  )
}

const passed = (items: PracticeSetCard[]) =>
  items.length
    ? Math.round((100 * items.filter((i) => (i.best ?? 0) >= 0.6).length) / items.length)
    : 0

/** The teacher's question sets: one group as a list, many groups as unit cards (like Laylo). */
export function PracticeSetList() {
  const { t } = useTranslation()
  const groups = useSetGroups()
  if (!groups.length) return null
  if (groups.length === 1) {
    return (
      <section className="flex flex-col gap-2">
        <h2 className="px-1 text-lg font-extrabold">{t('sections.practice.title')}</h2>
        {groups[0][1].map((item) => (
          <SetRow key={item.id} item={item} />
        ))}
      </section>
    )
  }
  const next = groups.find(([, items]) => passed(items) < 100) ?? groups[0]
  return (
    <section className="flex flex-col gap-3">
      <h2 className="px-1 text-lg font-extrabold">{t('sections.practice.title')}</h2>
      <Link
        to={`/practice/unit/${encodeURIComponent(next[0])}`}
        className="card pressable flex items-center gap-4 bg-gradient-to-r from-brand-500 to-brand-700 p-4 text-white"
      >
        <span className="grid size-12 place-items-center rounded-full bg-white/20">
          <Play size={22} fill="currentColor" className="ml-0.5" />
        </span>
        <span className="flex-1">
          <span className="block text-xs font-semibold opacity-80">
            {t('sections.practice.continue')}
          </span>
          <span className="block text-lg font-extrabold">{next[0]}</span>
        </span>
        <span className="text-lg font-extrabold">{passed(next[1])}%</span>
      </Link>
      <div className="grid grid-cols-2 gap-3">
        {groups.map(([group, items]) => (
          <Link
            key={group}
            to={`/practice/unit/${encodeURIComponent(group)}`}
            className={clsx(
              'card pressable flex flex-col gap-1.5 p-4',
              group === next[0] && 'ring-2 ring-brand-300',
            )}
          >
            <span className="flex items-center justify-between font-extrabold">
              {group}
              <ChevronRight size={16} className="text-ink-soft" />
            </span>
            <span className="text-xs text-ink-soft">
              {t('sections.practice.topics', { count: items.length })}
            </span>
            <span className="flex items-center gap-2">
              <ProgressBar value={passed(items)} />
              <span className="text-xs font-bold">{passed(items)}%</span>
            </span>
          </Link>
        ))}
      </div>
    </section>
  )
}

/** One unit: its topics and the mixed test. */
export function PracticeUnitPage() {
  const group = decodeURIComponent(useParams().group ?? '')
  const groups = useSetGroups()
  const items = groups.find(([g]) => g === group)?.[1]
  return (
    <div className="flex flex-col gap-3">
      <PageHeader title={group} />
      {!items ? (
        <Skeleton className="h-40" />
      ) : (
        items.map((item) => <SetRow key={item.id} item={item} />)
      )}
    </div>
  )
}

export function PracticeSetPage() {
  const { t } = useTranslation()
  const id = Number(useParams().id)
  const { data, isPending, error, refetch } = usePracticeSet(id)
  const submit = useSubmitPracticeSet(id)
  const [answers, setAnswers] = useState<Record<string, Answer>>({})
  const [outcome, setOutcome] = useState<PracticeOutcome | null>(null)

  if (isPending) return <Skeleton className="h-64" />
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />

  const done = data.questions.filter((q) => answered(q, answers[q.id])).length
  const results = new Map(outcome?.results.map((r) => [r.id, r]) ?? [])
  const check = async () => {
    const payload = Object.fromEntries(
      data.questions.map((q) => [q.id, toPayload(q, answers[q.id])]),
    )
    setOutcome(await submit.mutateAsync(payload))
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const restart = () => {
    setAnswers({})
    setOutcome(null)
    void refetch()
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={data.title} />
      {data.description && (
        <p className="card p-4 text-sm whitespace-pre-line text-ink-soft">{data.description}</p>
      )}
      {outcome ? (
        <div className="card flex flex-col items-center gap-2 bg-gradient-to-b from-brand-50 to-white p-5 text-center">
          <Trophy className="text-amber-500" size={32} />
          <p className="text-2xl font-extrabold">
            {t('sections.practice.score', { score: pct(outcome.score) })}
          </p>
          <p className="text-sm text-ink-soft">
            {t('sections.practice.best', { score: pct(outcome.best) })}
          </p>
          <div className="mt-2 flex w-full gap-2">
            <Button variant="soft" onClick={restart}>
              {t('sections.practice.again')}
            </Button>
            <Link to="/practice" className="w-full">
              <Button>{t('sections.practice.back')}</Button>
            </Link>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-1">
          <ProgressBar value={data.questions.length ? (100 * done) / data.questions.length : 0} />
          <p className="text-right text-xs text-ink-soft">
            {t('sections.practice.answered', { done, total: data.questions.length })}
          </p>
        </div>
      )}
      {data.questions.map((q, i) => {
        const result = results.get(q.id) ?? null
        return (
          <div key={q.id} className="card flex flex-col gap-3 p-4">
            <div className="flex items-center justify-between text-xs font-bold text-ink-soft">
              <span>#{i + 1}</span>
              {result && (
                <span className={result.correct ? 'text-emerald-600' : 'text-rose-500'}>
                  {result.correct ? t('sections.practice.correct') : t('sections.practice.wrong')}
                </span>
              )}
            </div>
            <Question
              item={q}
              value={answers[q.id]}
              onChange={(value) => setAnswers((prev) => ({ ...prev, [q.id]: value }))}
              result={result}
            />
            {result && !result.correct && result.explanation && (
              <p className="rounded-2xl bg-amber-50 p-3 text-sm">{result.explanation}</p>
            )}
          </div>
        )
      })}
      {!outcome && (
        <Button disabled={submit.isPending || done === 0} onClick={() => void check()}>
          {t('sections.practice.submit')}
        </Button>
      )}
    </div>
  )
}

// --- Marathons ---------------------------------------------------------------------------------

/** How far the student is: tasks done, days in a row, points, or words learned. */
function MarathonProgress({ m }: { m: Marathon }) {
  const { t } = useTranslation()
  const goal = m.kind === 'tasks' ? m.total_days : m.goal
  const value = m.kind === 'tasks' ? m.completed : m.mine
  return (
    <div className="flex flex-col gap-1">
      {goal > 0 && <ProgressBar value={(100 * Math.min(value, goal)) / goal} />}
      <p className="text-xs text-ink-soft">
        {t(`sections.marathons.mine.${m.kind}`, { value, goal })}
      </p>
    </div>
  )
}

export function MarathonsPage() {
  const { t } = useTranslation()
  const { on, has } = useSchool()
  const { data, isPending, error, refetch } = useMarathons()
  return (
    <div className="flex flex-col gap-3">
      <PageHeader title={t('sections.marathons.title')} back={false} />
      {isPending ? (
        <Skeleton className="h-40" />
      ) : error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : data.length === 0 ? (
        <EmptyState icon={Trophy} title={t('sections.marathons.empty')} />
      ) : (
        data.map((m) => (
          <Link
            key={m.id}
            to={`/marathons/${m.id}`}
            className="card pressable flex flex-col gap-3 bg-gradient-to-br from-amber-50 to-white p-5"
          >
            <div className="flex items-start gap-3">
              <IconTile icon={Trophy} tone="bg-amber-100 text-amber-600" />
              <div className="min-w-0 flex-1">
                <p className="font-extrabold">{m.title}</p>
                <p className="text-xs text-ink-soft">
                  {t(`sections.marathons.kinds.${m.kind}`)} ·{' '}
                  {t('sections.marathons.participants', { count: m.participants })}
                </p>
              </div>
              <ChevronRight className="text-ink-soft" />
            </div>
            {m.joined && <MarathonProgress m={m} />}
          </Link>
        ))
      )}
      {on('games') && has('battle') && (
        <Link to="/battle" className="card pressable flex items-center gap-3 p-4">
          <IconTile icon={Swords} tone="bg-sky-100 text-sky-600" />
          <span className="flex-1">
            <span className="block font-extrabold">{t('sections.marathons.battle')}</span>
            <span className="block text-xs text-ink-soft">
              {t('sections.marathons.battleText')}
            </span>
          </span>
          <ChevronRight className="text-ink-soft" />
        </Link>
      )}
    </div>
  )
}

export function MarathonPage() {
  const { t } = useTranslation()
  const id = Number(useParams().id)
  const { data, isPending, error, refetch } = useMarathon(id)
  const action = useMarathonAction(id)
  if (isPending) return <Skeleton className="h-64" />
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />
  const today = data.days?.filter((d) => !d.locked).at(-1)
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={data.title} />
      <div className="card flex flex-col gap-2 bg-gradient-to-br from-amber-50 to-white p-5">
        {data.description && <p className="text-sm">{data.description}</p>}
        <div className="flex flex-wrap gap-2 text-xs font-semibold">
          <span className="rounded-full bg-white px-3 py-1">
            <Users size={12} className="mr-1 inline" />
            {t('sections.marathons.participants', { count: data.participants })}
          </span>
          <span className="rounded-full bg-white px-3 py-1">
            {t('sections.marathons.points', { points: data.day_points })}
          </span>
          {data.prize && (
            <span className="rounded-full bg-amber-100 px-3 py-1 text-amber-700">
              🏆 {data.prize}
            </span>
          )}
        </div>
        {data.kind !== 'tasks' && (
          <p className="text-sm font-semibold">
            {t(`sections.marathons.rules.${data.kind}`, {
              days: data.rules.days ?? 0,
              goal: data.goal,
              ends: data.ends ?? '',
            })}
          </p>
        )}
        {data.joined ? (
          <MarathonProgress m={data} />
        ) : (
          <Button disabled={action.isPending} onClick={() => action.mutate({ kind: 'join' })}>
            {t('sections.marathons.join')}
          </Button>
        )}
      </div>

      {data.joined && data.kind !== 'tasks' && (
        <Link
          to={
            data.kind === 'collection' && data.rules.collection_id
              ? `/c/${data.rules.collection_id}`
              : '/practice'
          }
          className="card pressable flex items-center gap-3 bg-gradient-to-r from-brand-500 to-brand-600 p-4 text-white"
        >
          <span className="grid size-11 place-items-center rounded-2xl bg-white/20 text-2xl">
            🚀
          </span>
          <span className="flex-1 font-extrabold">{t('sections.marathons.go')}</span>
          <ChevronRight />
        </Link>
      )}
      {data.standings.length > 0 && (
        <div className="card flex flex-col divide-y divide-line">
          <p className="px-4 py-3 font-extrabold">{t('sections.marathons.standings')}</p>
          {data.standings.map((row, i) => (
            <div
              key={row.user_id}
              className={clsx('flex items-center gap-3 px-4 py-2.5', row.me && 'bg-brand-50')}
            >
              <span className="w-8 text-center text-lg font-extrabold">{MEDALS[i] ?? i + 1}</span>
              <span className="flex-1 truncate font-semibold">{row.name}</span>
              <span className="font-extrabold text-brand-700">
                {row.value}
                {data.goal > 0 && <span className="text-xs text-ink-soft"> / {data.goal}</span>}
              </span>
            </div>
          ))}
        </div>
      )}

      {data.days?.map((day) => (
        <div
          key={day.day}
          className={clsx(
            'card flex flex-col gap-3 p-4',
            day.locked && 'opacity-60',
            today?.day === day.day && !day.done && 'ring-2 ring-brand-400',
          )}
        >
          <div className="flex items-center gap-3">
            <span
              className={clsx(
                'grid size-10 place-items-center rounded-2xl font-extrabold',
                day.done ? 'bg-emerald-500 text-white' : 'bg-brand-100 text-brand-700',
              )}
            >
              {day.done ? <Check size={20} /> : day.locked ? <Lock size={16} /> : day.day}
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-extrabold">{t('sections.marathons.day', { day: day.day })}</p>
              {day.title && <p className="truncate text-xs text-ink-soft">{day.title}</p>}
            </div>
            {day.locked && data.joined && (
              <span className="text-xs text-ink-soft">
                {t('sections.marathons.locked', { day: day.day })}
              </span>
            )}
          </div>
          {!day.locked && (
            <ul className="flex flex-col gap-2">
              {day.tasks.map((task, i) => (
                <li
                  key={i}
                  className="flex items-center gap-2 rounded-2xl bg-brand-50/60 p-3 text-sm"
                >
                  <span className="flex-1 font-semibold">{task.label}</span>
                  {task.kind === 'practice' && task.set_id && (
                    <Link to={`/practice/sets/${task.set_id}`} className="font-bold text-brand-600">
                      {t('sections.marathons.openSet')} →
                    </Link>
                  )}
                  {task.kind === 'link' && task.url && (
                    <button
                      type="button"
                      onClick={() => openLink(task.url!)}
                      className="font-bold text-brand-600"
                    >
                      {t('sections.marathons.openLink')} →
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {!day.locked && !day.done && (
            <Button
              variant="soft"
              disabled={action.isPending}
              onClick={() => action.mutate({ kind: 'done', day: day.day })}
            >
              {t('sections.marathons.markDone')}
            </Button>
          )}
        </div>
      ))}
    </div>
  )
}

// --- Leaderboard -------------------------------------------------------------------------------

const MEDALS = ['🥇', '🥈', '🥉']

export function LeaderboardPage() {
  const { t } = useTranslation()
  const { school } = useSchool()
  const [period, setPeriod] = useState<Leaderboard['period'] | null>(null)
  const current = period ?? school?.leaderboard_period ?? 'week'
  const { data, isPending, error, refetch } = useLeaderboard(current)
  return (
    <div className="flex flex-col gap-3">
      <PageHeader title={t('sections.leaderboard.title')} />
      <Segmented<Leaderboard['period']>
        value={current}
        onChange={setPeriod}
        options={(['week', 'month', 'all'] as const).map((p) => ({
          value: p,
          label: t(`sections.leaderboard.${p}`),
        }))}
      />
      {isPending ? (
        <Skeleton className="h-64" />
      ) : error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : data.rows.length === 0 ? (
        <EmptyState icon={Crown} title={t('sections.leaderboard.empty')} />
      ) : (
        <div className="card flex flex-col divide-y divide-line">
          {data.rows.map((row) => (
            <div
              key={row.rank}
              className={clsx('flex items-center gap-3 px-4 py-3', row.me && 'bg-brand-50')}
            >
              <span className="w-8 text-center text-lg font-extrabold">
                {MEDALS[row.rank - 1] ?? row.rank}
              </span>
              <span className="flex-1 truncate font-semibold">
                {row.name}
                {row.me && (
                  <span className="ml-2 rounded-full bg-brand-500 px-2 py-0.5 text-[10px] text-white">
                    {t('sections.leaderboard.you')}
                  </span>
                )}
              </span>
              <span className="font-extrabold text-brand-700">
                {t('sections.leaderboard.points', { points: row.points })}
              </span>
            </div>
          ))}
        </div>
      )}
      <p className="px-2 text-center text-xs text-ink-soft">{t('sections.leaderboard.how')}</p>
    </div>
  )
}
