import clsx from 'clsx'
import { Check, RotateCcw, Target, Trophy, Volume2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui'
import { haptic } from '@/lib/telegram'
import { OptionButton, RoundHeader, type OptionState } from '@/vocab/components'

import { useAnswer, type GameId, type Question, type Round, type Verdict } from './api'
import { useSpeak } from './speak'

export interface Played {
  item_id: number
  prompt: string
  solution: string
  correct: boolean
}

export interface GameProps {
  collectionId: number
  round: Round
  onFinish(played: Played[]): void
  /** Spelling Sprint: the round ends when the clock runs out. */
  seconds?: number
}

export function SpeakIcon({
  itemId,
  text,
  part = 'word',
  big,
}: {
  itemId: number
  text: string
  part?: 'word' | 'example' | 'forms'
  big?: boolean
}) {
  const speak = useSpeak()
  return (
    <button
      type="button"
      aria-label="Listen"
      onClick={(e) => {
        e.stopPropagation()
        speak(itemId, text, part)
      }}
      className={clsx(
        'pressable grid shrink-0 place-items-center rounded-full bg-brand-500 text-white shadow-card',
        big ? 'size-14' : 'size-9',
      )}
    >
      <Volume2 size={big ? 26 : 16} />
    </button>
  )
}

/** One question at a time; the server says whether the answer is right. */
function useSteps(collectionId: number, total: number, onFinish: (p: Played[]) => void) {
  const answer = useAnswer(collectionId)
  const [index, setIndex] = useState(0)
  const [played, setPlayed] = useState<Played[]>([])
  const [verdict, setVerdict] = useState<Verdict | null>(null)

  const submit = async (q: Question, value: unknown, game: GameId) => {
    const v = await answer.mutateAsync({ item_id: q.item_id, game, value, form: q.form })
    haptic(v.correct ? 'success' : 'error')
    setVerdict(v)
    setPlayed((list) => [
      ...list,
      { item_id: q.item_id, prompt: q.prompt, solution: v.solution, correct: v.correct },
    ])
    return v
  }
  const next = (extra?: Played[]) => {
    const all = extra ?? played
    setVerdict(null)
    if (index + 1 >= total) onFinish(all)
    else setIndex(index + 1)
  }
  return { index, verdict, submit, next, busy: answer.isPending, played }
}

function Prompt({ q, label }: { q: Question; label: string }) {
  return (
    <div className="card flex flex-col items-center gap-2 bg-gradient-to-b from-brand-50 to-white px-5 py-8 text-center">
      <p className="text-xs font-bold tracking-wide text-ink-soft uppercase">{label}</p>
      <p
        className={clsx(
          'font-extrabold break-words',
          q.game === 'gap' ? 'text-xl leading-relaxed' : 'text-3xl',
        )}
      >
        {q.prompt}
      </p>
      {q.transcription && <p className="text-sm text-ink-soft">[{q.transcription}]</p>}
      {q.hint && <p className="text-sm text-ink-soft">{q.hint}</p>}
      {q.ask && (
        <span className="mt-1 rounded-full bg-violet-100 px-3 py-1 text-sm font-extrabold text-violet-700">
          {q.ask}?
        </span>
      )}
      {q.game !== 'reverse' && q.game !== 'typing' && q.game !== 'gap' && (
        <SpeakIcon itemId={q.item_id} text={q.prompt} big />
      )}
    </div>
  )
}

export function QuizGame({ collectionId, round, onFinish }: GameProps) {
  const { t } = useTranslation()
  const qs = round.questions
  const steps = useSteps(collectionId, qs.length, onFinish)
  const [chosen, setChosen] = useState<string | null>(null)
  const q = qs[steps.index]
  const pick = async (option: string) => {
    if (steps.verdict || steps.busy) return
    setChosen(option)
    const v = await steps.submit(q, option, round.game)
    window.setTimeout(
      () => {
        setChosen(null)
        steps.next([
          ...steps.played,
          { item_id: q.item_id, prompt: q.prompt, solution: v.solution, correct: v.correct },
        ])
      },
      v.correct ? 700 : 1500,
    )
  }
  const stateOf = (option: string): OptionState => {
    if (!steps.verdict) return 'idle'
    if (option === steps.verdict.solution) return 'correct'
    if (option === chosen) return 'wrong'
    return 'dim'
  }
  return (
    <div key={steps.index} className="flex flex-col gap-4">
      <RoundHeader
        label={t('collections.question', { n: steps.index + 1, total: qs.length })}
        done={steps.index}
        total={qs.length}
      />
      <Prompt
        q={q}
        label={
          round.game === 'gap'
            ? t('collections.fillGap')
            : round.game === 'reverse'
              ? t('collections.whichWord')
              : t('collections.meaning')
        }
      />
      <div className="flex flex-col gap-2">
        {(q.options ?? []).map((o) => (
          <OptionButton key={o} state={stateOf(o)} onClick={() => void pick(o)}>
            {o}
          </OptionButton>
        ))}
      </div>
    </div>
  )
}

export function TypingGame({ collectionId, round, onFinish, seconds }: GameProps) {
  const { t } = useTranslation()
  const qs = round.questions
  const steps = useSteps(collectionId, qs.length, onFinish)
  const [value, setValue] = useState('')
  const [left, setLeft] = useState(seconds ?? 0)
  const latest = useRef(steps.played)
  useEffect(() => {
    latest.current = steps.played
  })
  useEffect(() => {
    if (!seconds) return
    const started = Date.now()
    const timer = window.setInterval(() => {
      const rest = Math.max(0, seconds - Math.floor((Date.now() - started) / 1000))
      setLeft(rest)
      if (rest === 0) {
        window.clearInterval(timer)
        onFinish(latest.current)
      }
    }, 250)
    return () => window.clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seconds])
  const q = qs[steps.index]
  const check = async () => {
    if (!value.trim() || steps.busy) return
    await steps.submit(q, value, 'typing')
  }
  return (
    <div className="flex flex-col gap-4">
      <RoundHeader
        label={t('collections.question', { n: steps.index + 1, total: qs.length })}
        done={steps.index}
        total={qs.length}
      />
      {seconds ? (
        <p
          className={clsx(
            'self-center rounded-full px-4 py-1 text-lg font-extrabold tabular-nums',
            left <= 10 ? 'bg-rose-100 text-rose-600' : 'bg-amber-100 text-amber-700',
          )}
        >
          ⏱ {left}s · ✓ {steps.played.filter((p) => p.correct).length}
        </p>
      ) : null}
      <Prompt q={q} label={q.ask ? t('collections.writeForm') : t('collections.writeWord')} />
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (steps.verdict) {
            setValue('')
            steps.next()
          } else void check()
        }}
      >
        <input
          key={steps.index}
          autoFocus
          value={value}
          readOnly={Boolean(steps.verdict)}
          onChange={(e) => setValue(e.target.value)}
          placeholder={q.letters ? t('collections.letters', { count: q.letters }) : ''}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          className={clsx(
            'w-full rounded-2xl border-2 bg-surface px-4 py-3.5 text-center text-xl font-bold outline-none',
            !steps.verdict && 'border-line focus:border-brand-400',
            steps.verdict?.correct && 'border-emerald-400 bg-emerald-50',
            steps.verdict && !steps.verdict.correct && 'border-rose-300 bg-rose-50',
          )}
        />
        {steps.verdict && !steps.verdict.correct && (
          <p className="text-center font-semibold">
            {t('collections.rightAnswer')}:{' '}
            <b className="text-emerald-700">{steps.verdict.solution}</b>
          </p>
        )}
        <Button type="submit" disabled={steps.busy}>
          {steps.verdict ? t('collections.next') : t('collections.check')}
        </Button>
      </form>
    </div>
  )
}

export function FlashcardsGame({ collectionId, round, onFinish }: GameProps) {
  const { t } = useTranslation()
  const qs = round.questions
  const steps = useSteps(collectionId, qs.length, onFinish)
  const [flipped, setFlipped] = useState(false)
  const q = qs[steps.index]
  const rate = async (knew: boolean) => {
    const v = await steps.submit(q, knew, 'flashcards')
    setFlipped(false)
    steps.next([
      ...steps.played,
      { item_id: q.item_id, prompt: q.prompt, solution: q.back ?? v.solution, correct: knew },
    ])
  }
  return (
    <div className="flex flex-col gap-4">
      <RoundHeader
        label={t('collections.card', { n: steps.index + 1, total: qs.length })}
        done={steps.index}
        total={qs.length}
      />
      <button
        type="button"
        onClick={() => setFlipped((f) => !f)}
        className={clsx(
          'card pressable flex min-h-72 flex-col items-center justify-center gap-3 px-5 py-8 text-center transition-colors',
          flipped
            ? 'bg-gradient-to-b from-emerald-50 to-white'
            : 'bg-gradient-to-b from-brand-50 to-white',
        )}
      >
        <span className="flex items-center gap-3">
          <span className="text-3xl font-extrabold break-words">{q.prompt}</span>
          {!q.reversed && <SpeakIcon itemId={q.item_id} text={q.prompt} />}
        </span>
        {q.transcription && <span className="text-sm text-ink-soft">[{q.transcription}]</span>}
        {flipped ? (
          <>
            <span className="h-px w-16 bg-line" />
            <span className="flex items-center gap-3">
              <span className="text-2xl font-bold text-emerald-700">{q.back}</span>
              {q.reversed && q.back && <SpeakIcon itemId={q.item_id} text={q.back} />}
            </span>
            {q.hint && q.back !== q.hint && <span className="text-ink-soft">{q.hint}</span>}
            {q.example && (
              <span className="mt-1 text-sm">
                {q.example}
                {q.example_translation && (
                  <span className="block text-ink-soft">{q.example_translation}</span>
                )}
              </span>
            )}
          </>
        ) : (
          <span className="mt-2 text-xs font-semibold text-ink-soft">
            {t('collections.tapToFlip')}
          </span>
        )}
      </button>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={steps.busy}
          onClick={() => void rate(false)}
          className="pressable flex items-center justify-center gap-2 rounded-full bg-rose-100 py-3.5 font-extrabold text-rose-700"
        >
          <X size={18} /> {t('collections.dontKnow')}
        </button>
        <button
          type="button"
          disabled={steps.busy}
          onClick={() => void rate(true)}
          className="pressable flex items-center justify-center gap-2 rounded-full bg-emerald-500 py-3.5 font-extrabold text-white"
        >
          <Check size={18} /> {t('collections.know')}
        </button>
      </div>
    </div>
  )
}

export function MatchGame({ collectionId, round, onFinish }: GameProps) {
  const { t } = useTranslation()
  const answer = useAnswer(collectionId)
  const pairs = round.pairs ?? { left: [], right: [] }
  const [left, setLeft] = useState<number | null>(null)
  const [solved, setSolved] = useState<number[]>([])
  const [wrong, setWrong] = useState<number | null>(null)
  const [played, setPlayed] = useState<Played[]>([])
  const term = (id: number) => pairs.left.find((p) => p.item_id === id)?.text ?? ''
  const meaning = (id: number) => pairs.right.find((p) => p.item_id === id)?.text ?? ''

  const pickRight = async (id: number) => {
    if (left === null || solved.includes(id)) return
    const ok = left === id
    // Each word counts once: its first try decides.
    const first = !played.some((p) => p.item_id === left)
    if (first) {
      void answer.mutateAsync({ item_id: left, game: 'match', value: ok })
    }
    const nextPlayed = first
      ? [...played, { item_id: left, prompt: term(left), solution: meaning(left), correct: ok }]
      : played
    setPlayed(nextPlayed)
    haptic(ok ? 'success' : 'error')
    if (ok) {
      const done = [...solved, id]
      setSolved(done)
      setLeft(null)
      if (done.length === pairs.left.length) window.setTimeout(() => onFinish(nextPlayed), 500)
    } else {
      setWrong(id)
      window.setTimeout(() => setWrong(null), 600)
    }
  }
  const cell = (active: boolean, done: boolean, bad: boolean) =>
    clsx(
      'min-h-14 rounded-2xl border-2 px-3 py-2.5 text-sm font-bold break-words transition-colors',
      done && 'border-emerald-300 bg-emerald-50 text-emerald-800 opacity-60',
      !done && bad && 'border-rose-300 bg-rose-50',
      !done && !bad && active && 'border-brand-500 bg-brand-50',
      !done && !bad && !active && 'pressable border-line bg-surface',
    )
  return (
    <div className="flex flex-col gap-4">
      <RoundHeader
        label={t('collections.matchPairs')}
        done={solved.length}
        total={pairs.left.length}
      />
      <div className="grid grid-cols-2 gap-2">
        <div className="flex flex-col gap-2">
          {pairs.left.map((p) => (
            <button
              key={p.item_id}
              type="button"
              disabled={solved.includes(p.item_id)}
              onClick={() => setLeft(p.item_id)}
              className={cell(left === p.item_id, solved.includes(p.item_id), false)}
            >
              {p.text}
            </button>
          ))}
        </div>
        <div className="flex flex-col gap-2">
          {pairs.right.map((p) => (
            <button
              key={p.item_id}
              type="button"
              disabled={solved.includes(p.item_id)}
              onClick={() => void pickRight(p.item_id)}
              className={cell(false, solved.includes(p.item_id), wrong === p.item_id)}
            >
              {p.text}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

export function ResultScreen({
  played,
  onAgain,
  onMistakes,
  onMenu,
}: {
  played: Played[]
  onAgain(): void
  onMistakes(): void
  onMenu(): void
}) {
  const { t } = useTranslation()
  const right = played.filter((p) => p.correct).length
  const mistakes = played.filter((p) => !p.correct)
  const accuracy = played.length ? Math.round((100 * right) / played.length) : 0
  return (
    <div className="flex flex-col gap-4">
      <div className="card flex flex-col items-center gap-2 bg-gradient-to-br from-brand-50 to-white p-6 text-center">
        <Trophy className="text-amber-500" size={36} />
        <p className="text-sm font-bold text-ink-soft">{t('vocab.result')}</p>
        <p className="text-4xl font-extrabold text-brand-700">
          {right} / {played.length}
        </p>
        <p className="font-semibold text-ink-soft">
          {t('vocab.accuracy')}: {accuracy}%
        </p>
      </div>
      <div className="card flex flex-col gap-3 p-5">
        <p className="font-extrabold">{t('vocab.yourMistakes')}</p>
        {mistakes.length === 0 ? (
          <p className="text-sm text-ink-soft">{t('vocab.noMistakes')}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {mistakes.map((m) => (
              <li key={m.item_id} className="flex items-center gap-3 py-2.5 text-sm">
                <SpeakIcon itemId={m.item_id} text={m.prompt} />
                <p>
                  <b>{m.prompt}</b> – {m.solution}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="flex flex-col gap-2">
        <Button onClick={onAgain}>
          <RotateCcw size={18} /> {t('vocab.playAgain')}
        </Button>
        {mistakes.length > 0 && (
          <Button variant="soft" onClick={onMistakes}>
            <Target size={18} /> {t('vocab.practiseMistakes')}
          </Button>
        )}
        <Button variant="soft" onClick={onMenu}>
          {t('vocab.menu')}
        </Button>
      </div>
    </div>
  )
}
