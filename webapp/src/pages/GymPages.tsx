import { useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import {
  BarChart3,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  GraduationCap,
  RotateCcw,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'

import { PageHeader } from '@/components/layout'
import { Button, ErrorState, ProgressBar, Skeleton } from '@/components/ui'
import { ACTIVITY_COMPONENTS } from '@/gym/registry'
import {
  ACTIVITY_EMOJI,
  LEVELS,
  gymKey,
  useAttempt,
  useGymHome,
  useGymProgress,
  useGymSet,
  type ActivityKey,
  type Attempt,
  type Level,
} from '@/gym/api'
import { RevealView } from '@/gym/RevealView'
import { useCountdown } from '@/gym/helpers'
import { DimensionBars, FeedbackList, LevelChip, TimerPill } from '@/gym/ui'
import { post } from '@/lib/api'
import { haptic } from '@/lib/telegram'

const LEVEL_KEY = 'gym_level'
function savedLevel(): Level {
  try {
    const v = localStorage.getItem(LEVEL_KEY) as Level | null
    return v && LEVELS.includes(v) ? v : 'beginner'
  } catch {
    return 'beginner'
  }
}

// --- Gym home --------------------------------------------------------------------------------

export function GymHomePage() {
  const { t } = useTranslation()
  const query = useGymHome()
  const [level, setLevel] = useState<Level>(savedLevel)

  if (query.isPending) return <Skeleton className="h-96" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const data = query.data
  const pick = (l: Level) => {
    setLevel(l)
    try {
      localStorage.setItem(LEVEL_KEY, l)
    } catch {
      /* ignore */
    }
  }
  const open = data.assignments.filter((a) => !a.done)

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Critical Thinking Gym" />
      <div className="card relative overflow-hidden bg-gradient-to-br from-brand-500 to-brand-700 p-5 text-white">
        <span className="absolute -right-2 -bottom-4 text-8xl opacity-20">🏋️</span>
        <p className="text-xl font-extrabold">Think deeper. Explain better. Speak confidently.</p>
        <div className="mt-4 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-2xl bg-white/15 py-2">
            <p className="text-lg font-extrabold">
              {data.progress.completed}/{data.progress.total_activities}
            </p>
            <p className="text-[11px] opacity-80">{t('gym.completed')}</p>
          </div>
          <div className="rounded-2xl bg-white/15 py-2">
            <p className="text-lg font-extrabold">{data.progress.attempts}</p>
            <p className="text-[11px] opacity-80">{t('gym.attempts')}</p>
          </div>
          <div className="rounded-2xl bg-white/15 py-2">
            <p className="text-lg font-extrabold">{data.progress.average ?? '—'}</p>
            <p className="text-[11px] opacity-80">{t('gym.average')}</p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Link
          to="/gym/progress"
          className="card pressable flex items-center gap-2 p-3 text-sm font-extrabold"
        >
          <BarChart3 size={18} className="text-brand-600" /> {t('gym.myProgress')}
        </Link>
        {data.is_teacher ? (
          <Link
            to="/teacher"
            className="card pressable flex items-center gap-2 p-3 text-sm font-extrabold"
          >
            <GraduationCap size={18} className="text-amber-600" /> {t('gym.teacher')}
          </Link>
        ) : (
          <div />
        )}
      </div>

      <div className="card flex flex-col gap-2 p-4">
        <p className="text-sm font-extrabold">{t('gym.chooseLevel')}</p>
        <div className="grid grid-cols-3 gap-2">
          {LEVELS.map((l) => (
            <button
              key={l}
              type="button"
              onClick={() => pick(l)}
              className={clsx(
                'pressable rounded-2xl border-2 px-1 py-2 text-xs font-extrabold',
                level === l ? 'border-brand-500 bg-brand-50' : 'border-line',
              )}
            >
              {t(`gym.levels.${l}`)}
              <span className="block text-[10px] font-semibold text-ink-soft">
                {t(`gym.levelText.${l}`)}
              </span>
            </button>
          ))}
        </div>
      </div>

      {open.length > 0 && (
        <div className="card flex flex-col gap-2 border-2 border-amber-300 p-4">
          <p className="flex items-center gap-2 text-sm font-extrabold">
            <ClipboardList size={18} className="text-amber-600" /> {t('gym.assigned')}
          </p>
          {open.map((a) => {
            const activity = data.activities.find((x) => x.key === a.activity)
            const target =
              a.set_id ?? activity?.sets.find((s) => s.level === level)?.id ?? activity?.sets[0]?.id
            return (
              <Link
                key={a.id}
                to={`/gym/${a.activity}/${target}`}
                className="pressable flex items-center gap-3 rounded-2xl bg-amber-50 p-3"
              >
                <span className="text-2xl">{ACTIVITY_EMOJI[a.activity]}</span>
                <span className="min-w-0 flex-1">
                  <span className="block font-bold">{a.activity_title}</span>
                  {a.note && <span className="block text-xs text-ink-soft">{a.note}</span>}
                  {a.due && (
                    <span className="block text-[11px] font-bold text-amber-700">
                      {t('gym.due', { date: a.due })}
                    </span>
                  )}
                </span>
                {a.level && <LevelChip level={a.level} />}
              </Link>
            )
          })}
        </div>
      )}

      <div className="flex flex-col gap-2.5">
        {data.activities.map((a) => {
          const set = a.sets.find((s) => s.level === level) ?? a.sets[0]
          return (
            <Link
              key={a.key}
              to={`/gym/${a.key}`}
              className="card pressable flex items-center gap-3 p-3.5"
            >
              <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-brand-100 text-2xl">
                {ACTIVITY_EMOJI[a.key]}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-ink-soft">
                  {a.number}. {set?.topic}
                </p>
                <p className="truncate font-extrabold">{a.title}</p>
                <p className="text-xs text-ink-soft">
                  {a.attempts
                    ? t('gym.bestScore', { score: a.best })
                    : t(`gym.objectives.${a.key}`)}
                </p>
              </div>
              {a.sets_done === a.sets.length ? (
                <CheckCircle2 className="shrink-0 text-success" size={22} />
              ) : (
                <ChevronRight className="shrink-0 text-ink-soft" size={20} />
              )}
            </Link>
          )
        })}
      </div>
    </div>
  )
}

// --- Activity intro ----------------------------------------------------------------------------

export function GymActivityPage() {
  const { t } = useTranslation()
  const activity = useParams().activity as ActivityKey
  const query = useGymHome()
  if (query.isPending) return <Skeleton className="h-96" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const a = query.data.activities.find((x) => x.key === activity)
  if (!a) return <ErrorState error={new Error('not found')} />
  const level = savedLevel()

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={`${ACTIVITY_EMOJI[a.key]} ${a.title}`} />
      <div className="card flex flex-col gap-2 p-5">
        <p className="text-xs font-extrabold text-brand-600 uppercase">{t('gym.objective')}</p>
        <p className="leading-relaxed font-semibold">{t(`gym.objectives.${a.key}`)}</p>
        <p className="mt-2 text-xs font-extrabold text-brand-600 uppercase">
          {t('gym.instructions')}
        </p>
        <p className="text-sm leading-relaxed whitespace-pre-line text-ink-soft">
          {t(`gym.instructionText.${a.key}`)}
        </p>
        <div className="mt-2 flex flex-wrap gap-1">
          {a.dimensions.map((d) => (
            <span
              key={d}
              className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-bold text-brand-700"
            >
              {t(`gym.dims.${d}`)}
            </span>
          ))}
        </div>
      </div>
      <h2 className="px-1 text-lg font-extrabold">{t('gym.sets')}</h2>
      {[...a.sets]
        .sort((x, y) => LEVELS.indexOf(x.level) - LEVELS.indexOf(y.level))
        .map((s) => (
          <Link
            key={s.id}
            to={`/gym/${a.key}/${s.id}`}
            className={clsx(
              'card pressable flex items-center gap-3 p-4',
              s.level === level && 'ring-2 ring-brand-300',
            )}
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <LevelChip level={s.level} />
                <span className="text-[11px] font-bold text-ink-soft">
                  {t('gym.grades', { grades: s.grades.join(', ') })} · {s.topic}
                </span>
              </div>
              <p className="mt-1 font-extrabold">{s.title}</p>
            </div>
            {s.done ? (
              <CheckCircle2 className="text-success" size={22} />
            ) : (
              <ChevronRight className="text-ink-soft" size={20} />
            )}
          </Link>
        ))}
    </div>
  )
}

// --- Play one set ------------------------------------------------------------------------------

const CHALLENGE_SECONDS = 8 * 60

export function GymPlayPage() {
  const { t } = useTranslation()
  const params = useParams()
  const activity = params.activity as ActivityKey
  const setId = params.setId as string
  const [search] = useSearchParams()
  const fromId = search.get('from') ? Number(search.get('from')) : null
  const query = useGymSet(activity, setId)
  const previous = useAttempt(fromId)
  const client = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [result, setResult] = useState<Attempt | null>(null)
  const timed = query.data?.level === 'advanced' && activity !== 'three_reasons' && !result
  const left = useCountdown(CHALLENGE_SECONDS, Boolean(timed))

  if (query.isPending || (fromId && previous.isPending)) return <Skeleton className="h-96" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const set = query.data
  const Component = ACTIVITY_COMPONENTS[activity]

  const submit = async (answers: Record<string, unknown>) => {
    setBusy(true)
    setError(null)
    try {
      const res = await post<Attempt>(`/gym/sets/${activity}/${setId}/attempts`, { answers })
      setResult(res)
      haptic('success')
      void client.invalidateQueries({ queryKey: gymKey })
      void client.invalidateQueries({ queryKey: ['gym', 'progress'] })
      window.scrollTo({ top: 0 })
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }

  if (result) return <ResultView attempt={result} onAgain={() => setResult(null)} />

  return (
    <div className="flex flex-col gap-3">
      <PageHeader title={`${ACTIVITY_EMOJI[activity]} ${set.title}`} />
      <div className="-mt-2 flex items-center justify-between">
        <LevelChip level={set.level} />
        {timed && <TimerPill left={left} />}
      </div>
      {timed && left === 0 && (
        <p className="rounded-2xl bg-rose-50 p-3 text-sm font-semibold text-rose-700">
          {t('gym.timeUp')}
        </p>
      )}
      {fromId && <p className="rounded-2xl bg-brand-50 p-3 text-sm">{t('gym.improving')}</p>}
      <Component
        key={`${setId}-${fromId}`}
        set={set}
        level={set.level}
        initial={fromId ? previous.data?.answers : undefined}
        busy={busy}
        onSubmit={submit}
      />
      {error !== null && <ErrorState error={error} />}
    </div>
  )
}

function ResultView({ attempt, onAgain }: { attempt: Attempt; onAgain(): void }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const counts = { relevant: 0, needs_development: 0, reconsider: 0 }
  for (const f of attempt.feedback ?? []) counts[f.status]++
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={attempt.activity_title} />
      <div className="card flex flex-col items-center gap-1 bg-gradient-to-br from-brand-50 to-white p-6 text-center">
        <span className="text-5xl">🏁</span>
        <p className="text-sm font-bold text-ink-soft">{t('gym.complete')}</p>
        <p className="text-4xl font-extrabold text-brand-700">{attempt.score}%</p>
        <p className="text-xs text-ink-soft">
          ✅ {counts.relevant} · 🟡 {counts.needs_development} · 🔁 {counts.reconsider}
        </p>
        {attempt.needs_review && (
          <p className="mt-1 text-xs font-semibold text-brand-700">👩‍🏫 {t('gym.sentToTeacher')}</p>
        )}
      </div>
      <div className="card p-4">
        <p className="mb-3 font-extrabold">{t('gym.bySkill')}</p>
        <DimensionBars scores={attempt.scores} />
        {attempt.scores.language !== undefined && (
          <p className="mt-2 text-[11px] text-ink-soft">{t('gym.languageNote')}</p>
        )}
      </div>
      <p className="px-1 font-extrabold">{t('gym.feedback')}</p>
      <FeedbackList items={attempt.feedback ?? []} />
      <RevealView activity={attempt.activity} reveal={attempt.reveal} />
      <div className="flex flex-col gap-2">
        <Button
          onClick={() => {
            onAgain()
            navigate(`/gym/${attempt.activity}/${attempt.set_id}?from=${attempt.id}`, {
              replace: true,
            })
          }}
        >
          <RotateCcw size={18} /> {t('gym.improve')}
        </Button>
        <Button
          variant="soft"
          onClick={() => navigate(`/gym/${attempt.activity}`, { replace: true })}
        >
          {t('gym.otherSets')}
        </Button>
        <Button variant="soft" onClick={() => navigate('/gym', { replace: true })}>
          {t('gym.backToGym')}
        </Button>
      </div>
    </div>
  )
}

// --- One saved attempt ----------------------------------------------------------------------------

export function GymAttemptPage() {
  const { t } = useTranslation()
  const id = Number(useParams().id)
  const query = useAttempt(id)
  const navigate = useNavigate()
  if (query.isPending) return <Skeleton className="h-96" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const a = query.data
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={`${ACTIVITY_EMOJI[a.activity]} ${a.set_title}`} />
      <div className="card flex items-center justify-between p-4">
        <div>
          <p className="font-extrabold">{a.activity_title}</p>
          <p className="text-xs text-ink-soft">{a.created_at?.slice(0, 10)}</p>
        </div>
        <p className="text-3xl font-extrabold text-brand-700">{a.score}%</p>
      </div>
      {a.teacher_comment && (
        <div className="card border-2 border-brand-300 p-4">
          <p className="text-xs font-extrabold text-brand-700">👩‍🏫 {t('gym.teacherComment')}</p>
          <p className="mt-1 text-sm">{a.teacher_comment}</p>
        </div>
      )}
      <div className="card p-4">
        <DimensionBars scores={a.scores} />
      </div>
      <FeedbackList items={a.feedback ?? []} />
      <AnswersView answers={a.answers ?? {}} />
      <RevealView activity={a.activity} reveal={a.reveal} />
      <Button onClick={() => navigate(`/gym/${a.activity}/${a.set_id}?from=${a.id}`)}>
        <RotateCcw size={18} /> {t('gym.improve')}
      </Button>
    </div>
  )
}

/** The student's own answers, as text. */
export function AnswersView({ answers }: { answers: Record<string, unknown> }) {
  const { t } = useTranslation()
  const lines: [string, string][] = []
  const walk = (prefix: string, v: unknown) => {
    if (v === null || v === undefined || v === '') return
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean')
      lines.push([prefix, String(v)])
    else if (Array.isArray(v)) v.forEach((x, i) => walk(`${prefix} ${i + 1}`, x))
    else if (typeof v === 'object')
      Object.entries(v as object).forEach(([k, x]) => walk(prefix ? `${prefix} · ${k}` : k, x))
  }
  walk('', answers)
  if (!lines.length) return null
  return (
    <details className="card p-4">
      <summary className="cursor-pointer font-extrabold">{t('gym.yourAnswers')}</summary>
      <dl className="mt-3 flex flex-col gap-2 text-sm">
        {lines.map(([k, v], i) => (
          <div key={i}>
            <dt className="text-[11px] font-bold text-ink-soft">{k.replace(/_/g, ' ')}</dt>
            <dd className="whitespace-pre-line">{v}</dd>
          </div>
        ))}
      </dl>
    </details>
  )
}

// --- Progress dashboard ---------------------------------------------------------------------------

export function GymProgressPage() {
  const { t } = useTranslation()
  const query = useGymProgress()
  const home = useGymHome()
  useEffect(() => void home.refetch(), []) // eslint-disable-line react-hooks/exhaustive-deps
  if (query.isPending) return <Skeleton className="h-96" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const p = query.data
  const titles = Object.fromEntries((home.data?.activities ?? []).map((a) => [a.key, a.title]))

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t('gym.myProgress')} />
      <div className="grid grid-cols-3 gap-2 text-center">
        {[
          [`${p.completed}/${p.total_activities}`, t('gym.completed')],
          [p.attempts, t('gym.attempts')],
          [p.average ?? '—', t('gym.average')],
        ].map(([v, l]) => (
          <div key={String(l)} className="card p-3">
            <p className="text-xl font-extrabold text-brand-700">{v}</p>
            <p className="text-[11px] text-ink-soft">{l}</p>
          </div>
        ))}
      </div>
      <div className="card flex items-center justify-between p-4">
        <p className="font-extrabold">{t('gym.currentLevel')}</p>
        <LevelChip level={p.level} />
      </div>
      {Object.keys(p.dimensions).length > 0 && (
        <div className="card flex flex-col gap-3 p-4">
          <p className="font-extrabold">{t('gym.bySkill')}</p>
          <DimensionBars scores={p.dimensions} />
          {p.strongest.length > 0 && (
            <p className="text-sm">
              💪 <b>{t('gym.strongest')}:</b>{' '}
              {p.strongest.map((d) => t(`gym.dims.${d}`)).join(', ')}
            </p>
          )}
          {p.improve.length > 0 && (
            <p className="text-sm">
              🎯 <b>{t('gym.toImprove')}:</b> {p.improve.map((d) => t(`gym.dims.${d}`)).join(', ')}
            </p>
          )}
        </div>
      )}
      <div className="card p-4">
        <p className="mb-3 font-extrabold">{t('gym.badges')}</p>
        <div className="grid grid-cols-4 gap-2">
          {p.badges.map((b) => (
            <div
              key={b.key}
              className={clsx(
                'flex flex-col items-center gap-1 text-center',
                !b.earned && 'opacity-35 grayscale',
              )}
              title={b.text}
            >
              <span className="text-3xl">{b.emoji}</span>
              <span className="text-[10px] leading-tight font-bold">{b.title}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="card flex flex-col gap-2 p-4">
        <p className="font-extrabold">{t('gym.activities')}</p>
        {Object.entries(p.activities).map(([key, v]) => (
          <div key={key} className="flex items-center gap-3 text-sm">
            <span className="w-6 text-center">{ACTIVITY_EMOJI[key as ActivityKey]}</span>
            <span className="min-w-0 flex-1 truncate">{titles[key] ?? key}</span>
            <span className="w-16 shrink-0">
              <ProgressBar value={v.best ?? 0} />
            </span>
            <span className="w-9 text-right font-bold">{v.best ?? '—'}</span>
          </div>
        ))}
      </div>
      <div className="card flex flex-col gap-1 p-4">
        <p className="mb-1 font-extrabold">{t('gym.history')}</p>
        {(p.history ?? []).length === 0 && (
          <p className="text-sm text-ink-soft">{t('gym.noHistory')}</p>
        )}
        {(p.history ?? []).map((a) => (
          <Link
            key={a.id}
            to={`/gym/attempts/${a.id}`}
            className="pressable flex items-center gap-3 rounded-xl px-1 py-2"
          >
            <span className="text-xl">{ACTIVITY_EMOJI[a.activity]}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-bold">{a.set_title}</span>
              <span className="text-[11px] text-ink-soft">
                {a.created_at?.slice(0, 10)} {a.teacher_comment ? '· 👩‍🏫' : ''}
              </span>
            </span>
            <span className="font-extrabold text-brand-700">{a.score}%</span>
          </Link>
        ))}
      </div>
    </div>
  )
}
