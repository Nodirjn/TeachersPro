import { useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { Check, Volume2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'

import { Button, ProgressBar } from '@/components/ui'
import { post } from '@/lib/api'
import { haptic } from '@/lib/telegram'

import { accepted, FORM_NAME, norm, preloadVerb, say, shuffle, type Mode, type Verb } from './api'
import { KIND_INFO, makeQuestion, pick, type Kind, type Question } from './questions'

// --- one question on screen -------------------------------------------------------------------

type Result = { verb: string; correct: boolean }

function Blanked({ text, word }: { text: string; word: string }) {
  const i = text.search(new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`))
  if (i < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, i)}
      <span className="mx-0.5 inline-block min-w-12 border-b-2 border-brand-400 text-center">
        ___
      </span>
      {text.slice(i + word.length)}
    </>
  )
}

function Feedback({ ok, children }: { ok: boolean; children?: React.ReactNode }) {
  return (
    <div
      className={clsx(
        'flex flex-col gap-1 rounded-2xl p-3 text-sm',
        ok ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-50 text-rose-900',
      )}
    >
      <p className="flex items-center gap-1.5 font-extrabold">
        {ok ? <Check size={18} /> : <X size={18} />} {ok ? "To'g'ri!" : "Noto'g'ri"}
      </p>
      {children}
    </div>
  )
}

function Forms({ verb }: { verb: Verb }) {
  return (
    <p>
      <b>
        {verb.v1} – {verb.v2} – {verb.v3}
      </b>{' '}
      · {verb.uz}
    </p>
  )
}

const input =
  'w-full rounded-2xl border-2 border-line bg-surface px-3.5 py-2.5 text-base font-semibold outline-none focus:border-brand-400'

export function QuestionView({
  q,
  onDone,
  instant = false,
}: {
  q: Question
  onDone(results: Result[]): void
  instant?: boolean
}) {
  const [choice, setChoice] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [text2, setText2] = useState('')
  const [built, setBuilt] = useState<number[]>([])
  const [pairs, setPairs] = useState<Record<number, number>>({})
  const [leftSel, setLeftSel] = useState<number | null>(null)
  const [checked, setChecked] = useState<Result[] | null>(null)
  useEffect(() => {
    if (q.kind !== 'match') preloadVerb(q.verb)
  }, [q])

  const check = (): Result[] => {
    switch (q.kind) {
      case 'mcq':
        return [{ verb: q.verb.id, correct: accepted(q.verb, q.form).includes(choice ?? '') }]
      case 'context': {
        const e = q.verb.examples[q.ex]
        return [{ verb: q.verb.id, correct: norm(choice ?? '') === norm(e.word) }]
      }
      case 'gap': {
        const e = q.verb.examples[q.ex]
        const ok = [e.word, ...accepted(q.verb, e.form)].map(norm).includes(norm(text))
        return [{ verb: q.verb.id, correct: ok }]
      }
      case 'type':
        return [
          {
            verb: q.verb.id,
            correct:
              accepted(q.verb, 'v2').map(norm).includes(norm(text)) &&
              accepted(q.verb, 'v3').map(norm).includes(norm(text2)),
          },
        ]
      case 'build': {
        const target = norm(q.verb.examples[q.ex].text.replace(/[.!?]$/, ''))
        return [
          { verb: q.verb.id, correct: norm(built.map((i) => q.words[i]).join(' ')) === target },
        ]
      }
      case 'match':
        return q.verbs.map((v, i) => ({
          verb: v.id,
          correct: pairs[i] !== undefined && q.right[pairs[i]] === v[q.form],
        }))
    }
  }

  const ready =
    q.kind === 'mcq' || q.kind === 'context'
      ? choice !== null
      : q.kind === 'gap'
        ? text.trim().length > 0
        : q.kind === 'type'
          ? text.trim() && text2.trim()
          : q.kind === 'build'
            ? built.length === q.words.length
            : Object.keys(pairs).length === q.verbs.length

  const submit = (forced?: string) => {
    if (forced !== undefined && (q.kind === 'mcq' || q.kind === 'context')) {
      const value = forced
      setChoice(value)
      const res =
        q.kind === 'mcq'
          ? [{ verb: q.verb.id, correct: accepted(q.verb, q.form).includes(value) }]
          : [{ verb: q.verb.id, correct: norm(value) === norm(q.verb.examples[q.ex].word) }]
      setChecked(res)
      haptic(res[0].correct ? 'success' : 'error')
      if (instant) window.setTimeout(() => onDone(res), 450)
      return
    }
    const res = check()
    setChecked(res)
    haptic(res.every((r) => r.correct) ? 'success' : 'error')
  }

  const ok = checked ? checked.every((r) => r.correct) : false
  let body: React.ReactNode

  if (q.kind === 'mcq' || q.kind === 'context') {
    const answer = q.kind === 'mcq' ? q.verb[q.form] : q.verb.examples[q.ex].word
    body = (
      <>
        {q.kind === 'mcq' ? (
          <p className="text-center text-lg font-bold">
            <span className="text-3xl font-extrabold">{q.verb.v1}</span>
            <span className="block text-sm text-ink-soft">
              {q.verb.uz} · {FORM_NAME[q.form]} qaysi?
            </span>
          </p>
        ) : (
          <p className="text-lg font-semibold">
            <Blanked text={q.verb.examples[q.ex].text} word={q.verb.examples[q.ex].word} />{' '}
            <span className="text-sm text-ink-soft">({q.verb.v1})</span>
          </p>
        )}
        <div className="grid grid-cols-2 gap-2">
          {q.options.map((o) => (
            <button
              key={o}
              type="button"
              disabled={Boolean(checked)}
              onClick={() => (instant ? submit(o) : setChoice(o))}
              className={clsx(
                'rounded-2xl border-2 px-3 py-3 text-lg font-bold',
                checked
                  ? norm(o) === norm(answer) ||
                    (q.kind === 'mcq' && accepted(q.verb, q.form).includes(o))
                    ? 'border-emerald-400 bg-emerald-50'
                    : o === choice
                      ? 'border-rose-300 bg-rose-50'
                      : 'border-line'
                  : o === choice
                    ? 'border-brand-500 bg-brand-50'
                    : 'border-line',
              )}
            >
              {o}
            </button>
          ))}
        </div>
      </>
    )
  } else if (q.kind === 'gap') {
    const e = q.verb.examples[q.ex]
    body = (
      <>
        <p className="text-lg font-semibold">
          <Blanked text={e.text} word={e.word} />
        </p>
        <p className="text-sm text-ink-soft">
          ({q.verb.v1} — {q.verb.uz})
        </p>
        <input
          value={text}
          onChange={(ev) => setText(ev.target.value)}
          disabled={Boolean(checked)}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder="Fe'lni yozing"
          className={clsx(input, checked && (ok ? 'border-emerald-400' : 'border-rose-300'))}
          onKeyDown={(ev) => ev.key === 'Enter' && ready && !checked && submit()}
        />
      </>
    )
  } else if (q.kind === 'type') {
    body = (
      <>
        <p className="text-center">
          <span className="text-3xl font-extrabold">{q.verb.v1}</span>
          <span className="block text-sm text-ink-soft">{q.verb.uz}</span>
        </p>
        <div className="grid grid-cols-2 gap-2">
          {[
            ['V2', text, setText],
            ['V3', text2, setText2],
          ].map(([label, value, set]) => (
            <label
              key={label as string}
              className="flex flex-col gap-1 text-xs font-bold text-ink-soft"
            >
              {label as string}
              <input
                value={value as string}
                onChange={(ev) => (set as (v: string) => void)(ev.target.value)}
                disabled={Boolean(checked)}
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                className={input}
              />
            </label>
          ))}
        </div>
      </>
    )
  } else if (q.kind === 'build') {
    body = (
      <>
        <p className="text-sm text-ink-soft">
          Gap tuzing: <b>{q.verb.v1}</b> ({q.verb.uz})
        </p>
        <div className="flex min-h-14 flex-wrap gap-1.5 rounded-2xl border-2 border-dashed border-brand-200 p-2">
          {built.map((i, k) => (
            <button
              key={`${i}-${k}`}
              type="button"
              disabled={Boolean(checked)}
              onClick={() => setBuilt(built.filter((_, j) => j !== k))}
              className="rounded-xl bg-brand-500 px-2.5 py-1.5 font-semibold text-white"
            >
              {q.words[i]}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {q.words.map((w, i) =>
            built.includes(i) ? null : (
              <button
                key={i}
                type="button"
                disabled={Boolean(checked)}
                onClick={() => setBuilt([...built, i])}
                className="rounded-xl border-2 border-line bg-surface px-2.5 py-1.5 font-semibold"
              >
                {w}
              </button>
            ),
          )}
        </div>
      </>
    )
  } else {
    const usedRight = new Set(Object.values(pairs))
    body = (
      <>
        <p className="text-sm text-ink-soft">
          Har bir V1 ni uning <b>{FORM_NAME[q.form]}</b> shakli bilan juftlang.
        </p>
        <div className="grid grid-cols-2 gap-2">
          <div className="flex flex-col gap-2">
            {q.verbs.map((v, i) => (
              <button
                key={v.id}
                type="button"
                disabled={Boolean(checked)}
                onClick={() => setLeftSel(i)}
                className={clsx(
                  'rounded-2xl border-2 px-3 py-2.5 text-left font-bold',
                  checked
                    ? checked[i].correct
                      ? 'border-emerald-400 bg-emerald-50'
                      : 'border-rose-300 bg-rose-50'
                    : leftSel === i
                      ? 'border-brand-500 bg-brand-50'
                      : pairs[i] !== undefined
                        ? 'border-brand-200 bg-brand-50/50'
                        : 'border-line',
                )}
              >
                {v.v1}
                {pairs[i] !== undefined && (
                  <span className="ml-1 text-sm text-brand-700">→ {q.right[pairs[i]]}</span>
                )}
                {checked && !checked[i].correct && (
                  <span className="block text-xs text-rose-700">✓ {v[q.form]}</span>
                )}
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-2">
            {q.right.map((w, j) => (
              <button
                key={`${w}-${j}`}
                type="button"
                disabled={Boolean(checked) || leftSel === null}
                onClick={() => {
                  if (leftSel === null) return
                  const next = { ...pairs }
                  for (const k of Object.keys(next))
                    if (next[Number(k)] === j) delete next[Number(k)]
                  next[leftSel] = j
                  setPairs(next)
                  setLeftSel(null)
                }}
                className={clsx(
                  'rounded-2xl border-2 px-3 py-2.5 font-bold',
                  usedRight.has(j) ? 'border-line bg-canvas text-ink-soft' : 'border-line',
                )}
              >
                {w}
              </button>
            ))}
          </div>
        </div>
      </>
    )
  }

  const single = q.kind !== 'match' ? q.verb : null
  return (
    <div className="flex flex-col gap-4">
      {body}
      {checked && (
        <Feedback ok={ok}>
          {single && <Forms verb={single} />}
          {single && 'ex' in q && <p className="text-ink-soft">“{single.examples[q.ex].text}”</p>}
          {single && (
            <button
              type="button"
              onClick={() => say(single, 'v1')}
              className="flex items-center gap-1 self-start text-xs font-bold text-brand-700"
            >
              <Volume2 size={14} /> talaffuz
            </button>
          )}
        </Feedback>
      )}
      {!instant &&
        (checked ? (
          <Button onClick={() => onDone(checked)}>Keyingisi</Button>
        ) : (
          <Button disabled={!ready} onClick={() => submit()}>
            Tekshirish
          </Button>
        ))}
    </div>
  )
}

// --- a session of questions ---------------------------------------------------------------------

async function send(results: Result[], mode: Mode, timed?: number) {
  if (!results.length) return { xp: 0, correct: 0, total: 0 }
  return post<{ xp: number; correct: number; total: number }>('/verbs/answers', {
    answers: results.slice(0, 100).map((r) => ({ ...r, mode })),
    timed_score: timed,
  })
}

export function Session({
  verbs,
  all,
  kinds,
  mode,
  count = 10,
  onExit,
}: {
  verbs: Verb[]
  all: Verb[]
  kinds: Kind[]
  mode: Mode
  count?: number
  onExit(): void
}) {
  const client = useQueryClient()
  const questions = useMemo(
    () =>
      shuffle(verbs)
        .slice(0, count)
        .map((v) => makeQuestion(pick(kinds), v, all)),
    // a new set only when the session starts
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )
  const [index, setIndex] = useState(0)
  const [results, setResults] = useState<Result[]>([])
  const [summary, setSummary] = useState<{ xp: number; correct: number; total: number } | null>(
    null,
  )

  // Every answer is saved at once, so leaving in the middle loses nothing.
  const [xp, setXp] = useState(0)
  const save = (r: Result[]) =>
    send(r, mode)
      .then((res) => setXp((x) => x + res.xp))
      .catch(() => undefined)
  const finish = (all: Result[]) => {
    setSummary({ xp: 0, correct: all.filter((r) => r.correct).length, total: all.length })
    void client.invalidateQueries({ queryKey: ['verbs', 'dashboard'] })
  }

  if (!questions.length)
    return (
      <p className="card p-6 text-center text-sm text-ink-soft">Bu yerda hozircha fe'l yo'q.</p>
    )
  if (summary)
    return (
      <div className="card flex flex-col items-center gap-3 p-6 text-center">
        <p className="text-4xl">{summary.correct === summary.total ? '🏆' : '🎉'}</p>
        <p className="text-xl font-extrabold">
          {summary.correct} / {summary.total} to'g'ri
        </p>
        <p className="rounded-full bg-amber-100 px-3 py-1 font-extrabold text-amber-700">
          +{xp} XP
        </p>
        <Button onClick={onExit}>Tayyor</Button>
      </div>
    )
  const q = questions[index]
  return (
    <div className="card flex flex-col gap-4 p-4">
      <div className="flex items-center gap-3 text-xs font-bold text-ink-soft">
        <span className="tabular-nums">
          {index + 1}/{questions.length}
        </span>
        <ProgressBar value={(100 * index) / questions.length} className="flex-1" />
        <span>{KIND_INFO[q.kind].icon}</span>
      </div>
      <QuestionView
        key={index}
        q={q}
        onDone={(r) => {
          void save(r)
          const next = [...results, ...r]
          setResults(next)
          if (index + 1 < questions.length) setIndex(index + 1)
          else finish(next)
        }}
      />
    </div>
  )
}

// --- timed challenge ------------------------------------------------------------------------------

export function Timed({
  all,
  onExit,
  seconds = 60,
}: {
  all: Verb[]
  onExit(): void
  seconds?: number
}) {
  const client = useQueryClient()
  const [left, setLeft] = useState(seconds)
  const [q, setQ] = useState<Question>(() =>
    makeQuestion(pick<Kind>(['mcq', 'context']), pick(all), all),
  )
  const [n, setN] = useState(0)
  const results = useRef<Result[]>([])
  const [score, setScore] = useState(0)
  const [done, setDone] = useState<{ xp: number; correct: number; total: number } | null>(null)

  useEffect(() => {
    if (done) return
    if (left <= 0) {
      const all = results.current
      const score = all.filter((r) => r.correct).length
      void post('/verbs/answers', { answers: [], timed_score: score }).finally(() => {
        setDone({ xp: score * 15, correct: score, total: all.length })
        void client.invalidateQueries({ queryKey: ['verbs', 'dashboard'] })
      })
      return
    }
    const t = window.setTimeout(() => setLeft((s) => s - 1), 1000)
    return () => window.clearTimeout(t)
  }, [left, done, client])

  if (left <= 0)
    return (
      <div className="card flex flex-col items-center gap-3 p-6 text-center">
        <p className="text-4xl">⏱️</p>
        {done ? (
          <>
            <p className="text-xl font-extrabold">
              {done.correct} ta to'g'ri / {done.total}
            </p>
            <p className="rounded-full bg-amber-100 px-3 py-1 font-extrabold text-amber-700">
              +{done.xp} XP
            </p>
          </>
        ) : (
          <p>…</p>
        )}
        <Button onClick={onExit}>Tayyor</Button>
      </div>
    )
  return (
    <div className="card flex flex-col gap-4 p-4">
      <div className="flex items-center gap-3">
        <span
          className={clsx(
            'rounded-full px-3 py-1 text-lg font-extrabold tabular-nums',
            left <= 10 ? 'bg-rose-100 text-rose-700' : 'bg-brand-100 text-brand-700',
          )}
        >
          ⏱ {left}s
        </span>
        <span className="ml-auto text-sm font-bold">✓ {score}</span>
      </div>
      <QuestionView
        key={n}
        q={q}
        instant
        onDone={(r) => {
          results.current.push(...r)
          void send(r, 'timed').catch(() => undefined)
          setScore((x) => x + r.filter((y) => y.correct).length)
          setN((x) => x + 1)
          setQ(makeQuestion(pick<Kind>(['mcq', 'context']), pick(all), all))
        }}
      />
    </div>
  )
}
