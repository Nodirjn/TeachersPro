import clsx from 'clsx'
import { FileText, RotateCcw, Timer, X } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router-dom'

import { PageHeader } from '@/components/layout'
import { Button, ErrorState, ProgressBar, Skeleton } from '@/components/ui'
import {
  COMPONENT_STYLE,
  criticalKey,
  useCriticalList,
  type CheckResult,
  type Component,
  type CriticalGame,
  type FinishResult,
} from '@/critical/api'
import { post } from '@/lib/api'
import { haptic } from '@/lib/telegram'
import { Stars } from '@/pages/CriticalHomePage'
import { OptionButton } from '@/vocab/components'

export function CriticalPlayPage() {
  const id = Number(useParams().id)
  const query = useCriticalList()
  const navigate = useNavigate()

  if (query.isPending) return <Skeleton className="h-96" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const game = query.data.games.find((g) => g.id === id)
  if (!game || !game.unlocked) {
    navigate('/critical', { replace: true })
    return null
  }
  const next = query.data.games.find((g) => g.id > id)
  return (
    <CaseRunner
      key={id}
      game={game}
      nextId={next?.id ?? null}
      seconds={query.data.seconds_per_question}
    />
  )
}

function ComponentChip({ component }: { component: Component }) {
  const { t } = useTranslation()
  const style = COMPONENT_STYLE[component]
  return (
    <span className={clsx('rounded-full px-3 py-1 text-xs font-extrabold', style.tone)}>
      {style.emoji} {t(`critical.components.${component}`)}
    </span>
  )
}

function TextSheet({ game, onClose }: { game: CriticalGame; onClose(): void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end bg-black/40" onClick={onClose}>
      <div
        className="max-h-[80dvh] w-full overflow-y-auto rounded-t-3xl bg-surface p-5 pb-8"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <p className="text-lg font-extrabold">
            {game.emoji} {game.title}
          </p>
          <button type="button" onClick={onClose} className="pressable p-1" aria-label="Close">
            <X size={22} />
          </button>
        </div>
        <CaseText text={game.text} />
      </div>
    </div>
  )
}

function CaseText({ text }: { text: string }) {
  return (
    <div className="flex flex-col gap-2.5 text-[15px] leading-relaxed">
      {text.split('\n').map((line, i) => (
        <p key={i} className={clsx(i > 0 && 'rounded-2xl bg-brand-50/70 px-3 py-2')}>
          {line}
        </p>
      ))}
    </div>
  )
}

type Answer = { n: number; choice: number | null; ms: number }

function CaseRunner({
  game,
  nextId,
  seconds,
}: {
  game: CriticalGame
  nextId: number | null
  seconds: number
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const client = useQueryClient()

  const [phase, setPhase] = useState<'read' | 'play' | 'result'>('read')
  const [index, setIndex] = useState(0)
  const [picked, setPicked] = useState<number | null>(null)
  const [check, setCheck] = useState<CheckResult | null>(null)
  const [left, setLeft] = useState(seconds)
  const [showText, setShowText] = useState(false)
  const [points, setPoints] = useState(0)
  const [result, setResult] = useState<FinishResult | null>(null)
  const [error, setError] = useState<unknown>(null)
  const answers = useRef<Answer[]>([])
  const startedAt = useRef(0)
  const busy = useRef(false)

  const q = game.questions[index]

  const submit = useCallback(
    async (choice: number | null) => {
      if (busy.current || check) return
      busy.current = true
      const ms = Date.now() - startedAt.current
      setPicked(choice)
      try {
        const res = await post<CheckResult>(`/critical/${game.id}/check`, { n: q.n, choice })
        answers.current.push({ n: q.n, choice, ms })
        setCheck(res)
        haptic(res.correct ? 'success' : 'error')
        if (res.correct) {
          const limit = seconds * 1000
          const bonus =
            ms >= limit ? 0 : Math.round(5 * Math.min(1, (limit - ms) / (limit - 10_000)))
          setPoints((p) => p + 10 + bonus)
        }
      } catch (e) {
        setPicked(null)
        setError(e)
      } finally {
        busy.current = false
      }
    },
    [check, game.id, q, seconds],
  )

  // Timer: 45 s per question; time up counts as a wrong answer.
  useEffect(() => {
    if (phase !== 'play' || check) return
    startedAt.current = Date.now()
    setLeft(seconds)
    const timer = window.setInterval(() => {
      const remaining = seconds - Math.floor((Date.now() - startedAt.current) / 1000)
      setLeft(Math.max(0, remaining))
      if (remaining <= 0) {
        window.clearInterval(timer)
        void submit(null)
      }
    }, 250)
    return () => window.clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, index])

  const finish = async () => {
    setPhase('result')
    try {
      const res = await post<FinishResult>(`/critical/${game.id}/finish`, {
        answers: answers.current,
      })
      setResult(res)
      haptic(res.stars ? 'success' : 'light')
      void client.invalidateQueries({ queryKey: criticalKey })
      void client.invalidateQueries({ queryKey: ['critical', 'leaderboard'] })
    } catch (e) {
      setError(e)
    }
  }

  const next = () => {
    if (index + 1 >= game.questions.length) return void finish()
    setIndex(index + 1)
    setPicked(null)
    setCheck(null)
  }

  const restart = () => {
    answers.current = []
    setIndex(0)
    setPicked(null)
    setCheck(null)
    setPoints(0)
    setResult(null)
    setError(null)
    setPhase('read')
  }

  const header = <PageHeader title={`${game.emoji} ${game.title}`} />

  if (phase === 'read') {
    return (
      <div className="flex flex-col gap-4">
        {header}
        <div className="card flex flex-col gap-3 p-5">
          <p className="text-xs font-bold text-ink-soft">
            {t('critical.case', { n: game.id })} · {game.units}
          </p>
          <CaseText text={game.text} />
        </div>
        <div className="card grid grid-cols-2 gap-2 p-4 text-xs">
          {(Object.keys(COMPONENT_STYLE) as Component[]).map((c) => (
            <ComponentChip key={c} component={c} />
          ))}
        </div>
        <p className="px-1 text-center text-sm text-ink-soft">
          {t('critical.rules', { count: game.questions.length, seconds })}
        </p>
        <Button onClick={() => setPhase('play')}>{t('critical.start')}</Button>
      </div>
    )
  }

  if (phase === 'result') {
    if (error) return <ErrorState error={error} onRetry={() => void finish()} />
    if (!result) return <Skeleton className="h-96" />
    return (
      <div className="flex flex-col gap-4">
        {header}
        <div className="card flex flex-col items-center gap-2 bg-gradient-to-br from-brand-50 to-white p-6 text-center">
          <Stars count={result.stars} size="text-4xl" />
          <p className="text-4xl font-extrabold text-brand-700">
            {result.correct} / {result.total}
          </p>
          <p className="font-semibold text-ink-soft">
            {result.score} {t('critical.points')}
            {result.is_best && result.best.attempts > 1 && (
              <span className="ml-2 text-brand-600">{t('vocab.newBest')}</span>
            )}
          </p>
          {!result.stars && <p className="text-sm text-rose-600">{t('critical.needStar')}</p>}
        </div>

        {result.badge && (
          <div className="card flex flex-col items-center gap-1 bg-gradient-to-br from-amber-50 to-white p-5 text-center">
            <span className="text-5xl">🕵️</span>
            <p className="text-lg font-extrabold">Master Detective</p>
            <p className="text-sm text-ink-soft">{t('critical.badgeText')}</p>
          </div>
        )}

        <div className="card flex flex-col gap-3 p-5">
          <p className="font-extrabold">{t('critical.byComponent')}</p>
          {(Object.keys(COMPONENT_STYLE) as Component[]).map((c) => {
            const [right, total] = result.components[c]
            return (
              <div key={c} className="flex items-center gap-3 text-sm">
                <span className="w-32 shrink-0 font-bold">
                  {COMPONENT_STYLE[c].emoji} {t(`critical.components.${c}`)}
                </span>
                <ProgressBar value={total ? (100 * right) / total : 0} />
                <span className="w-9 shrink-0 text-right font-bold">
                  {right}/{total}
                </span>
              </div>
            )
          })}
        </div>

        <div className="flex flex-col gap-2">
          {nextId && result.next_unlocked && (
            <Button onClick={() => navigate(`/critical/${nextId}`, { replace: true })}>
              {t('critical.nextCase')}
            </Button>
          )}
          <Button variant="soft" onClick={restart}>
            <RotateCcw size={18} /> {t('critical.tryAgain')}
          </Button>
          <Button variant="soft" onClick={() => navigate('/critical', { replace: true })}>
            {t('critical.allCases')}
          </Button>
        </div>
      </div>
    )
  }

  const urgent = left <= 10 && !check
  return (
    <div className="flex flex-col gap-4">
      {header}
      <div className="-mt-2 flex items-center gap-3">
        <ProgressBar value={(100 * (index + (check ? 1 : 0))) / game.questions.length} />
        <span className="shrink-0 text-sm font-bold text-ink-soft">
          {index + 1}/{game.questions.length}
        </span>
      </div>

      <div className="flex items-center justify-between gap-2">
        <ComponentChip component={q.component} />
        <div className="flex items-center gap-2">
          <span className="text-sm font-extrabold text-brand-700">{points}</span>
          <span
            className={clsx(
              'flex items-center gap-1 rounded-full px-2.5 py-1 text-sm font-extrabold tabular-nums',
              urgent ? 'animate-pulse bg-rose-100 text-rose-600' : 'bg-brand-100 text-brand-700',
            )}
          >
            <Timer size={14} /> {check ? '–' : left}
          </span>
        </div>
      </div>

      <div className="card flex flex-col gap-2 p-5">
        <p className="text-xs font-semibold text-ink-soft">{q.instruction}</p>
        <p className="text-lg leading-snug font-extrabold">{q.question}</p>
        <button
          type="button"
          onClick={() => setShowText(true)}
          className="mt-1 flex items-center gap-1.5 self-start rounded-full bg-brand-50 px-3 py-1.5 text-xs font-bold text-brand-700"
        >
          <FileText size={14} /> {t('critical.text')}
        </button>
      </div>

      <div className="flex flex-col gap-2.5">
        {q.options.map((option, i) => (
          <OptionButton
            key={i}
            disabled={Boolean(check) || busy.current}
            onClick={() => void submit(i)}
            state={
              !check
                ? picked === i
                  ? 'dim'
                  : 'idle'
                : i === check.answer
                  ? 'correct'
                  : i === picked
                    ? 'wrong'
                    : 'dim'
            }
          >
            <span className="mr-2 font-extrabold text-ink-soft">{'ABCD'[i]}</span>
            {option}
          </OptionButton>
        ))}
      </div>

      {error !== null && !check && <ErrorState error={error} />}

      {check && (
        <div
          className={clsx(
            'card flex flex-col gap-1.5 p-4',
            check.correct ? 'bg-emerald-50' : 'bg-rose-50',
          )}
        >
          <p className="font-extrabold">
            {check.correct
              ? `✔️ ${t('vocab.correct')}`
              : picked === null
                ? `⏰ ${t('critical.timeUp')}`
                : `❌ ${t('vocab.wrong')}`}
          </p>
          <p className="text-sm">{check.explanation}</p>
        </div>
      )}
      {check && (
        <Button onClick={next}>
          {index + 1 >= game.questions.length ? t('critical.seeResult') : t('vocab.next')}
        </Button>
      )}

      {showText && <TextSheet game={game} onClose={() => setShowText(false)} />}
    </div>
  )
}
