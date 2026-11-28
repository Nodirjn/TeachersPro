import clsx from 'clsx'
import { RotateCcw } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router-dom'

import { PageHeader } from '@/components/layout'
import { Button, ErrorState, ProgressBar, Skeleton } from '@/components/ui'
import {
  debateKey,
  SIDE_STYLE,
  useDebates,
  type Debate,
  type DebateCheck,
  type DebateFinish,
  type Side,
  type Stage,
} from '@/critical/debateApi'
import { post } from '@/lib/api'
import { haptic } from '@/lib/telegram'
import { Stars } from '@/pages/CriticalHomePage'
import { OptionButton } from '@/vocab/components'

const SIDES: Side[] = ['for', 'against', 'irrelevant']

export function DebatePlayPage() {
  const id = Number(useParams().id)
  const query = useDebates()
  const navigate = useNavigate()

  if (query.isPending) return <Skeleton className="h-96" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const item = query.data.debates.find((d) => d.id === id)
  if (!item || !item.unlocked) {
    navigate('/debate', { replace: true })
    return null
  }
  const next = query.data.debates.find((d) => d.id > id)
  return <DebateRunner key={id} item={item} nextId={next?.id ?? null} />
}

function shuffled<T>(items: T[]): T[] {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

function Motion({ text }: { text: string }) {
  const { t } = useTranslation()
  return (
    <div className="card bg-gradient-to-br from-fuchsia-50 to-white p-4 text-center">
      <p className="text-[11px] font-extrabold tracking-wide text-fuchsia-600 uppercase">
        {t('debate.motion')}
      </p>
      <p className="mt-1 text-lg leading-snug font-extrabold">“{text}”</p>
    </div>
  )
}

function StageBar({ stage }: { stage: Stage }) {
  const { t } = useTranslation()
  const stages: Stage[] = ['sort', 'evidence', 'conclusion']
  const index = stages.indexOf(stage)
  return (
    <div className="flex gap-1.5">
      {stages.map((s, i) => (
        <div key={s} className="flex flex-1 flex-col gap-1">
          <ProgressBar value={i < index ? 100 : i === index ? 50 : 0} className="h-1.5" />
          <span
            className={clsx(
              'text-center text-[11px] font-bold',
              i === index ? 'text-ink' : 'text-ink-soft',
            )}
          >
            {i + 1}. {t(`debate.stages.${s}`)}
          </span>
        </div>
      ))}
    </div>
  )
}

function DebateRunner({ item, nextId }: { item: Debate; nextId: number | null }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const client = useQueryClient()

  const [order] = useState(() => shuffled(item.statements))
  const [stage, setStage] = useState<Stage | 'intro' | 'result'>('intro')
  const [index, setIndex] = useState(0)
  const [sorted, setSorted] = useState<{ n: number; text: string; side: Side; correct: boolean }[]>(
    [],
  )
  const [check, setCheck] = useState<DebateCheck | null>(null)
  const [picked, setPicked] = useState<Side | number | null>(null)
  const [result, setResult] = useState<DebateFinish | null>(null)
  const [error, setError] = useState<unknown>(null)
  const choices = useRef<{
    sort: Record<number, Side>
    evidence: number | null
    conclusion: number | null
  }>({ sort: {}, evidence: null, conclusion: null })
  const busy = useRef(false)

  const ask = async (body: object) => {
    busy.current = true
    try {
      const res = await post<DebateCheck>(`/debate/${item.id}/check`, body)
      setCheck(res)
      haptic(res.correct ? 'success' : 'error')
      return res
    } catch (e) {
      setError(e)
      setPicked(null)
      return null
    } finally {
      busy.current = false
    }
  }

  const sortAs = async (side: Side) => {
    if (busy.current || check) return
    const statement = order[index]
    setPicked(side)
    choices.current.sort[statement.n] = side
    const res = await ask({ stage: 'sort', n: statement.n, side })
    if (res) setSorted((s) => [...s, { ...statement, side, correct: res.correct }])
  }

  const choose = async (part: 'evidence' | 'conclusion', i: number) => {
    if (busy.current || check) return
    setPicked(i)
    choices.current[part] = i
    await ask({ stage: part, choice: i })
  }

  const finish = async () => {
    setStage('result')
    try {
      const res = await post<DebateFinish>(`/debate/${item.id}/finish`, choices.current)
      setResult(res)
      haptic(res.stars ? 'success' : 'light')
      void client.invalidateQueries({ queryKey: debateKey })
      void client.invalidateQueries({ queryKey: ['critical', 'leaderboard'] })
    } catch (e) {
      setError(e)
    }
  }

  const next = () => {
    setCheck(null)
    setPicked(null)
    if (stage === 'sort') {
      if (index + 1 < order.length) setIndex(index + 1)
      else setStage('evidence')
    } else if (stage === 'evidence') setStage('conclusion')
    else void finish()
    window.scrollTo({ top: 0 })
  }

  const restart = () => {
    choices.current = { sort: {}, evidence: null, conclusion: null }
    setSorted([])
    setIndex(0)
    setCheck(null)
    setPicked(null)
    setResult(null)
    setError(null)
    setStage('intro')
  }

  const header = <PageHeader title={`${item.emoji} ${item.title}`} />

  if (stage === 'intro') {
    return (
      <div className="flex flex-col gap-4">
        {header}
        <Motion text={item.motion} />
        <p className="px-1 text-center text-xs text-ink-soft">{item.units}</p>
        <div className="card flex flex-col gap-3 p-5 text-sm">
          {(['sort', 'evidence', 'conclusion'] as Stage[]).map((s, i) => (
            <div key={s} className="flex gap-3">
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-fuchsia-100 font-extrabold text-fuchsia-700">
                {i + 1}
              </span>
              <div>
                <p className="font-extrabold">{t(`debate.stages.${s}`)}</p>
                <p className="text-ink-soft">{t(`debate.stageText.${s}`)}</p>
              </div>
            </div>
          ))}
        </div>
        <Button onClick={() => setStage('sort')}>{t('critical.start')}</Button>
      </div>
    )
  }

  if (stage === 'result') {
    if (error) return <ErrorState error={error} onRetry={() => void finish()} />
    if (!result) return <Skeleton className="h-96" />
    return (
      <div className="flex flex-col gap-4">
        {header}
        <div className="card flex flex-col items-center gap-2 bg-gradient-to-br from-fuchsia-50 to-white p-6 text-center">
          <Stars count={result.stars} size="text-4xl" />
          <p className="text-4xl font-extrabold text-brand-700">
            {result.score} / {result.max_score}
          </p>
          {result.is_best && result.best.attempts > 1 && (
            <p className="text-sm font-semibold text-brand-600">{t('vocab.newBest')}</p>
          )}
          {!result.stars && <p className="text-sm text-rose-600">{t('debate.needStar')}</p>}
        </div>
        {result.all_done && (
          <div className="card flex flex-col items-center gap-1 bg-gradient-to-br from-amber-50 to-white p-5 text-center">
            <span className="text-5xl">🎤</span>
            <p className="text-lg font-extrabold">Debate Champion</p>
            <p className="text-sm text-ink-soft">{t('debate.badgeText')}</p>
          </div>
        )}
        <div className="card flex flex-col gap-3 p-5">
          <p className="font-extrabold">{t('critical.byComponent')}</p>
          {(['sort', 'evidence', 'conclusion'] as Stage[]).map((s) => {
            const [points, max] = result.parts[s]
            return (
              <div key={s} className="flex items-center gap-3 text-sm">
                <span className="w-32 shrink-0 font-bold">{t(`debate.stages.${s}`)}</span>
                <ProgressBar value={(100 * points) / max} />
                <span className="w-9 shrink-0 text-right font-bold">
                  {points}/{max}
                </span>
              </div>
            )
          })}
        </div>
        <div className="flex flex-col gap-2">
          {nextId && result.next_unlocked && (
            <Button onClick={() => navigate(`/debate/${nextId}`, { replace: true })}>
              {t('debate.next')}
            </Button>
          )}
          <Button variant="soft" onClick={restart}>
            <RotateCcw size={18} /> {t('critical.tryAgain')}
          </Button>
          <Button variant="soft" onClick={() => navigate('/debate', { replace: true })}>
            {t('debate.all')}
          </Button>
        </div>
      </div>
    )
  }

  const feedback = check && (
    <div
      className={clsx(
        'card flex flex-col gap-1.5 p-4',
        check.correct ? 'bg-emerald-50' : 'bg-rose-50',
      )}
    >
      <p className="font-extrabold">
        {check.correct ? `✔️ ${t('vocab.correct')}` : `❌ ${t('vocab.wrong')}`}
        {stage === 'sort' && !check.correct && (
          <span className="ml-1 font-semibold">
            → {SIDE_STYLE[check.answer as Side].emoji} {t(`debate.sides.${check.answer}`)}
          </span>
        )}
      </p>
      {check.why_picked && <p className="text-sm text-ink-soft">{check.why_picked}</p>}
      <p className="text-sm">
        <b>{t('debate.why')}</b> {check.why}
      </p>
    </div>
  )

  return (
    <div className="flex flex-col gap-4">
      {header}
      <StageBar stage={stage} />
      <Motion text={item.motion} />

      {stage === 'sort' && (
        <>
          <div className="card flex flex-col gap-4 p-5">
            <p className="text-xs font-bold text-ink-soft">
              {t('debate.statement', { n: index + 1, total: order.length })}
            </p>
            <p className="text-lg leading-snug font-bold">{order[index].text}</p>
            <div className="grid grid-cols-3 gap-2">
              {SIDES.map((side) => (
                <button
                  key={side}
                  type="button"
                  disabled={Boolean(check)}
                  onClick={() => void sortAs(side)}
                  className={clsx(
                    'flex flex-col items-center gap-1 rounded-2xl border-2 px-1 py-3 text-xs font-extrabold transition-colors',
                    !check && 'pressable',
                    check && picked !== side && check.answer !== side && 'opacity-40',
                    check && check.answer === side
                      ? 'border-emerald-400 bg-emerald-50 text-emerald-800'
                      : check && picked === side
                        ? 'border-rose-400 bg-rose-50 text-rose-700'
                        : SIDE_STYLE[side].tone,
                  )}
                >
                  <span className="text-2xl">{SIDE_STYLE[side].emoji}</span>
                  {t(`debate.sides.${side}`)}
                </button>
              ))}
            </div>
          </div>
          {feedback}
          {check && (
            <Button onClick={next}>
              {index + 1 < order.length ? t('vocab.next') : t('debate.toEvidence')}
            </Button>
          )}
          {sorted.length > 0 && <Board sorted={sorted} />}
        </>
      )}

      {(stage === 'evidence' || stage === 'conclusion') && (
        <>
          <div className="card p-5">
            <p className="text-lg leading-snug font-extrabold">{item[stage].question}</p>
            <p className="mt-1 text-xs text-ink-soft">{t(`debate.hint.${stage}`)}</p>
          </div>
          <div className="flex flex-col gap-2.5">
            {item[stage].options.map((option, i) => (
              <OptionButton
                key={i}
                disabled={Boolean(check)}
                onClick={() => void choose(stage, i)}
                state={
                  !check ? 'idle' : i === check.answer ? 'correct' : i === picked ? 'wrong' : 'dim'
                }
              >
                {option}
              </OptionButton>
            ))}
          </div>
          {feedback}
          {check && (
            <Button onClick={next}>
              {stage === 'evidence' ? t('debate.toConclusion') : t('critical.seeResult')}
            </Button>
          )}
        </>
      )}
      {error !== null && !check && <ErrorState error={error} />}
    </div>
  )
}

/** The board: sorted statements gathered under For / Against / Not relevant. */
function Board({
  sorted,
}: {
  sorted: { n: number; text: string; side: Side; correct: boolean }[]
}) {
  const { t } = useTranslation()
  return (
    <div className="card flex flex-col gap-3 p-4">
      <p className="text-sm font-extrabold">{t('debate.board')}</p>
      <div className="grid grid-cols-2 gap-2">
        {(['for', 'against'] as Side[]).map((side) => (
          <div
            key={side}
            className={clsx(
              'flex flex-col gap-1.5 rounded-2xl border-2 p-2',
              SIDE_STYLE[side].tone,
            )}
          >
            <p className="text-xs font-extrabold">
              {SIDE_STYLE[side].emoji} {t(`debate.sides.${side}`)}
            </p>
            {sorted
              .filter((s) => s.side === side)
              .map((s) => (
                <p
                  key={s.n}
                  className="rounded-xl bg-white/80 px-2 py-1.5 text-[11px] leading-snug text-ink"
                >
                  {s.correct ? '' : '⚠️ '}
                  {s.text}
                </p>
              ))}
          </div>
        ))}
      </div>
      {sorted.some((s) => s.side === 'irrelevant') && (
        <div
          className={clsx(
            'flex flex-col gap-1.5 rounded-2xl border-2 p-2',
            SIDE_STYLE.irrelevant.tone,
          )}
        >
          <p className="text-xs font-extrabold">🚫 {t('debate.sides.irrelevant')}</p>
          {sorted
            .filter((s) => s.side === 'irrelevant')
            .map((s) => (
              <p key={s.n} className="text-[11px] leading-snug line-through opacity-70">
                {s.text}
              </p>
            ))}
        </div>
      )}
    </div>
  )
}
