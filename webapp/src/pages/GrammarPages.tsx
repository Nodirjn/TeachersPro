import clsx from 'clsx'
import { ChevronDown, ChevronRight, Shuffle, Trophy } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { PageHeader } from '@/components/layout'
import { Button, ErrorState, ProgressBar, Skeleton } from '@/components/ui'
import {
  answered,
  toPayload,
  useGrammar,
  useTopic,
  useUnit,
  type Answer,
  type CheckResult,
  type Item,
  type Test,
  type TestOutcome,
  type TestResult,
} from '@/grammar/api'
import { Question } from '@/grammar/Question'
import { api, post } from '@/lib/api'
import { haptic } from '@/lib/telegram'

function Badge({ test }: { test: TestResult | null }) {
  if (!test) return null
  return (
    <span
      className={clsx(
        'shrink-0 rounded-full px-2 py-0.5 text-xs font-bold tabular-nums',
        test.passed ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700',
      )}
    >
      {test.passed ? '✓ ' : ''}
      {test.best}%
    </span>
  )
}

// --- home ---------------------------------------------------------------------------------

export function GrammarHomePage() {
  const { t } = useTranslation()
  const query = useGrammar()
  const [open, setOpen] = useState<number | null>(null)
  const [from, setFrom] = useState(1)
  const [to, setTo] = useState(5)
  if (query.isPending) return <Skeleton className="h-96" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const { units, mixed_count } = query.data
  const totalTopics = units.reduce((n, u) => n + u.topics.length, 0)
  const passed = units.reduce((n, u) => n + u.passed_topics, 0)
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Enterprise 3 Grammar" />
      <div className="card flex flex-col gap-2 p-4">
        <p className="flex justify-between text-sm font-bold">
          <span>{t('grammar.passedTopics')}</span>
          <span className="tabular-nums">
            {passed}/{totalTopics}
          </span>
        </p>
        <ProgressBar value={(100 * passed) / totalTopics} />
      </div>

      <div className="card flex flex-col gap-3 p-4">
        <p className="flex items-center gap-2 font-extrabold">
          <Shuffle size={18} className="text-brand-600" /> {t('grammar.mixed')}
        </p>
        <p className="text-xs text-ink-soft">{t('grammar.mixedText', { count: mixed_count })}</p>
        <div className="flex items-center gap-2 text-sm font-semibold">
          Unit
          <select
            value={from}
            onChange={(e) => setFrom(Number(e.target.value))}
            className="rounded-xl border-2 border-line bg-surface px-2 py-1.5"
          >
            {units.map((u) => (
              <option key={u.unit}>{u.unit}</option>
            ))}
          </select>
          —
          <select
            value={to}
            onChange={(e) => setTo(Number(e.target.value))}
            className="rounded-xl border-2 border-line bg-surface px-2 py-1.5"
          >
            {units.map((u) => (
              <option key={u.unit}>{u.unit}</option>
            ))}
          </select>
          <Link
            to={`/grammar/test?kind=mixed&ref=${Math.min(from, to)}-${Math.max(from, to)}`}
            className="ml-auto rounded-full bg-brand-500 px-4 py-2 text-white"
          >
            {t('grammar.start')}
          </Link>
        </div>
      </div>

      <ul className="flex flex-col gap-2">
        {units.map((u) => {
          const expanded = open === u.unit
          return (
            <li key={u.unit} className="card overflow-hidden">
              <button
                type="button"
                onClick={() => setOpen(expanded ? null : u.unit)}
                className="flex w-full items-center gap-3 p-4 text-left"
              >
                <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-violet-100 font-extrabold text-violet-700">
                  {u.unit}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 font-bold">{u.title}</span>
                  <span className="text-xs text-ink-soft">
                    {t('grammar.topicsPassed', { done: u.passed_topics, total: u.topics.length })}
                  </span>
                </span>
                <Badge test={u.test} />
                <ChevronDown
                  size={20}
                  className={clsx(
                    'shrink-0 text-ink-soft transition-transform',
                    expanded && 'rotate-180',
                  )}
                />
              </button>
              {expanded && (
                <div className="flex flex-col gap-1 border-t border-line px-3 pb-3 pt-2">
                  {u.topics.map((topic) => (
                    <Link
                      key={topic.id}
                      to={`/grammar/topics/${topic.id}`}
                      className="flex items-center gap-2 rounded-xl px-2 py-2.5 hover:bg-brand-50"
                    >
                      <span className="min-w-0 flex-1 font-semibold">{topic.title}</span>
                      <Badge test={topic.test} />
                      <ChevronRight size={18} className="text-ink-soft" />
                    </Link>
                  ))}
                  <Link
                    to={`/grammar/units/${u.unit}`}
                    className="mt-1 flex items-center gap-2 rounded-xl bg-violet-50 px-2 py-2.5 font-bold text-violet-700"
                  >
                    <Trophy size={18} />
                    <span className="flex-1">{t('grammar.unitPage')}</span>
                    <ChevronRight size={18} />
                  </Link>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

// --- practice: one question at a time, checked right away ----------------------------------

function Practice({ items, onDone }: { items: Item[]; onDone?(): void }) {
  const { t } = useTranslation()
  const [index, setIndex] = useState(0)
  const [value, setValue] = useState<Answer | undefined>(undefined)
  const [result, setResult] = useState<CheckResult | null>(null)
  const [right, setRight] = useState(0)
  const [busy, setBusy] = useState(false)
  const item = items[index]
  if (!item)
    return (
      <div className="card flex flex-col items-center gap-3 p-6 text-center">
        <p className="text-4xl">🎉</p>
        <p className="font-extrabold">
          {t('grammar.practiceDone', { right, total: items.length })}
        </p>
        {onDone && <Button onClick={onDone}>{t('grammar.takeTest')}</Button>}
        <Button
          variant="soft"
          onClick={() => {
            setIndex(0)
            setRight(0)
            setValue(undefined)
            setResult(null)
          }}
        >
          {t('grammar.again')}
        </Button>
      </div>
    )
  const check = async () => {
    setBusy(true)
    try {
      const res = await post<CheckResult>('/grammar/check', {
        id: item.id,
        answer: toPayload(item, value),
      })
      setResult(res)
      if (res.correct) setRight((r) => r + 1)
      haptic(res.correct ? 'success' : 'error')
    } finally {
      setBusy(false)
    }
  }
  const next = () => {
    setIndex((i) => i + 1)
    setValue(undefined)
    setResult(null)
  }
  return (
    <div className="card flex flex-col gap-4 p-4">
      <div className="flex items-center gap-3 text-xs font-bold text-ink-soft">
        <span className="tabular-nums">
          {index + 1}/{items.length}
        </span>
        <ProgressBar value={(100 * index) / items.length} className="flex-1" />
      </div>
      <Question key={item.id} item={item} value={value} onChange={setValue} result={result} />
      {result ? (
        <Button onClick={next}>
          {index + 1 < items.length ? t('grammar.next') : t('grammar.finish')}
        </Button>
      ) : (
        <Button disabled={busy || !answered(item, value)} onClick={() => void check()}>
          {t('grammar.check')}
        </Button>
      )}
    </div>
  )
}

export function GrammarTopicPage() {
  const { t } = useTranslation()
  const id = useParams().id ?? ''
  const navigate = useNavigate()
  const query = useTopic(id)
  const [practising, setPractising] = useState(false)
  if (query.isPending) return <Skeleton className="h-96" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const topic = query.data
  const startTest = () => navigate(`/grammar/test?kind=topic&ref=${topic.id}`)
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={topic.title} />
      <p className="-mt-3 text-center text-xs text-ink-soft">
        Unit {topic.unit} · {topic.unit_title}
      </p>
      <section className="card flex flex-col gap-3 p-4">
        {topic.lesson.formula && (
          <p className="rounded-2xl bg-violet-50 p-3 font-mono text-sm leading-relaxed font-semibold text-violet-900">
            {topic.lesson.formula}
          </p>
        )}
        {topic.lesson.explanation_uz && (
          <p className="leading-relaxed">{topic.lesson.explanation_uz}</p>
        )}
        {topic.lesson.examples && topic.lesson.examples.length > 0 && (
          <ul className="flex flex-col gap-1.5">
            {topic.lesson.examples.map((ex) => (
              <li key={ex} className="rounded-xl bg-canvas px-3 py-2 text-sm font-semibold">
                ▸ {ex}
              </li>
            ))}
          </ul>
        )}
      </section>
      {practising ? (
        <Practice items={topic.exercises} onDone={startTest} />
      ) : (
        <div className="flex flex-col gap-2">
          <Button onClick={() => setPractising(true)}>
            {t('grammar.practise', { count: topic.exercises.length })}
          </Button>
          <Button variant="soft" onClick={startTest}>
            {t('grammar.miniTest', {
              count: topic.mini_test.question_count,
              pass: topic.mini_test.pass_percent,
            })}
            {topic.test && ` · ${t('grammar.best', { best: topic.test.best })}`}
          </Button>
        </div>
      )}
      <div className="flex justify-between text-sm font-bold text-brand-600">
        {topic.prev ? (
          <Link to={`/grammar/topics/${topic.prev}`}>← {t('grammar.prev')}</Link>
        ) : (
          <span />
        )}
        {topic.next ? (
          <Link to={`/grammar/topics/${topic.next}`}>{t('grammar.nextTopic')} →</Link>
        ) : (
          <Link to={`/grammar/units/${topic.unit}`}>{t('grammar.unitPage')} →</Link>
        )}
      </div>
    </div>
  )
}

export function GrammarUnitPage() {
  const { t } = useTranslation()
  const n = Number(useParams().n)
  const navigate = useNavigate()
  const query = useUnit(n)
  const [practising, setPractising] = useState(false)
  if (query.isPending) return <Skeleton className="h-96" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const unit = query.data
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={`Unit ${unit.unit}`} />
      <p className="-mt-3 text-center text-sm font-semibold text-ink-soft">{unit.title}</p>
      <section className="card flex flex-col gap-1 p-3">
        {unit.topics.map((topic) => (
          <Link
            key={topic.id}
            to={`/grammar/topics/${topic.id}`}
            className="flex items-center gap-2 rounded-xl px-2 py-2 hover:bg-brand-50"
          >
            <span className="flex-1 font-semibold">{topic.title}</span>
            <Badge test={topic.test} />
          </Link>
        ))}
      </section>
      {unit.practice.length > 0 &&
        (practising ? (
          <Practice items={unit.practice} />
        ) : (
          <Button variant="soft" onClick={() => setPractising(true)}>
            📝 {t('grammar.unitPractice', { count: unit.practice.length })}
          </Button>
        ))}
      <Button onClick={() => navigate(`/grammar/test?kind=unit&ref=${unit.unit}`)}>
        🏆{' '}
        {t('grammar.unitTest', {
          count: unit.mini_test.question_count,
          pass: unit.mini_test.pass_percent,
        })}
        {unit.test && ` · ${t('grammar.best', { best: unit.test.best })}`}
      </Button>
    </div>
  )
}

// --- tests: all answers first, then the score -------------------------------------------------

export function GrammarTestPage() {
  const { t } = useTranslation()
  const [params] = useSearchParams()
  const kind = params.get('kind') ?? 'topic'
  const ref = params.get('ref') ?? ''
  const client = useQueryClient()
  const navigate = useNavigate()
  const [round, setRound] = useState(0)
  const query = useQuery({
    queryKey: ['grammar', 'test', kind, ref, round],
    queryFn: () => api<Test>(`/grammar/test?kind=${kind}&ref=${encodeURIComponent(ref)}`),
    staleTime: Infinity,
    gcTime: 0,
  })
  const [index, setIndex] = useState(0)
  const [answers, setAnswers] = useState<Record<string, Answer>>({})
  const [outcome, setOutcome] = useState<TestOutcome | null>(null)
  const [busy, setBusy] = useState(false)

  if (query.isPending) return <Skeleton className="h-96" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const test = query.data
  const title =
    kind === 'mixed'
      ? `${t('grammar.mixed')} · Unit ${ref}`
      : kind === 'unit'
        ? `Unit ${ref} test`
        : t('grammar.test')

  const restart = () => {
    setAnswers({})
    setOutcome(null)
    setIndex(0)
    setRound((r) => r + 1)
  }

  if (outcome) {
    const byId = new Map(outcome.results.map((r) => [r.id, r]))
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title={title} />
        <div className="card flex flex-col items-center gap-2 p-6 text-center">
          <p className="text-5xl font-extrabold tabular-nums text-brand-700">{outcome.score}%</p>
          <p className="font-bold">
            {t('grammar.result', { correct: outcome.correct, total: outcome.total })}
          </p>
          {kind !== 'mixed' && (
            <p
              className={clsx(
                'text-sm font-bold',
                outcome.passed ? 'text-emerald-600' : 'text-amber-600',
              )}
            >
              {outcome.passed
                ? `✓ ${t('grammar.passed')}`
                : t('grammar.notPassed', { pass: outcome.pass_percent })}
            </p>
          )}
          <p className="text-xs text-ink-soft">{t('grammar.best', { best: outcome.best })}</p>
          <div className="mt-2 flex w-full flex-col gap-2">
            <Button onClick={restart}>{t('grammar.again')}</Button>
            <Button variant="soft" onClick={() => navigate(-1)}>
              {t('grammar.back')}
            </Button>
          </div>
        </div>
        <h2 className="font-extrabold">{t('grammar.review')}</h2>
        {test.questions.map((q, i) => (
          <div key={q.id} className="card p-4">
            <p className="mb-2 text-xs font-bold text-ink-soft">{i + 1}.</p>
            <Question
              item={q}
              value={answers[q.id]}
              onChange={() => undefined}
              result={byId.get(q.id) ?? null}
            />
          </div>
        ))}
      </div>
    )
  }

  const q = test.questions[index]
  const last = index === test.questions.length - 1
  const submit = async () => {
    setBusy(true)
    try {
      const body = {
        kind,
        ref,
        answers: Object.fromEntries(test.questions.map((x) => [x.id, toPayload(x, answers[x.id])])),
      }
      const res = await post<TestOutcome>('/grammar/test', body)
      setOutcome(res)
      haptic(res.passed ? 'success' : 'error')
      void client.invalidateQueries({ queryKey: ['grammar'] })
      void client.invalidateQueries({ queryKey: ['me', 'progress'] })
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={title} />
      <div className="card flex flex-col gap-4 p-4">
        <div className="flex items-center gap-3 text-xs font-bold text-ink-soft">
          <span className="tabular-nums">
            {index + 1}/{test.questions.length}
          </span>
          <ProgressBar value={(100 * index) / test.questions.length} className="flex-1" />
        </div>
        <Question
          key={q.id}
          item={q}
          value={answers[q.id]}
          onChange={(v) => setAnswers((a) => ({ ...a, [q.id]: v }))}
          result={null}
        />
        <div className="flex gap-2">
          {index > 0 && (
            <Button variant="soft" className="w-auto" onClick={() => setIndex(index - 1)}>
              ←
            </Button>
          )}
          {last ? (
            <Button disabled={busy} onClick={() => void submit()}>
              {t('grammar.submit')}
            </Button>
          ) : (
            <Button onClick={() => setIndex(index + 1)}>
              {answered(q, answers[q.id]) ? t('grammar.next') : t('grammar.skip')}
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
