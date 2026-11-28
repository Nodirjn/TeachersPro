import clsx from 'clsx'
import { Timer, Zap } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui'
import { haptic } from '@/lib/telegram'

import { UnitTag } from '../components'
import { LetterSlots } from '../LetterSlots'
import { isCorrectSpelling, shuffle, type Word } from '../logic'
import type { AnswerRecord } from '../rounds'
import { saveBest } from '../settingsStore'
import { blanks, mergeTyped, slotLayout } from '../slots'
import type { GameProps } from './types'

const DURATION_MS = 60_000
const REVEAL_MS = 1200

export function SpellingSprint({ words, scopeKey, showUnit, onAnswer, onFinish }: GameProps) {
  const { t } = useTranslation()
  const [started, setStarted] = useState(false)
  const [queue, setQueue] = useState<Word[]>(words)
  const [index, setIndex] = useState(0)
  const [input, setInput] = useState('')
  const [reveal, setReveal] = useState<{ ok: boolean } | null>(null)
  const [left, setLeft] = useState(DURATION_MS)
  const [score, setScore] = useState(0)
  const deadline = useRef(0)
  const answers = useRef<AnswerRecord[]>([])
  const finished = useRef(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const word = queue[index]

  useEffect(() => {
    if (!started) return
    const timer = window.setInterval(() => {
      const remaining = Math.max(0, deadline.current - Date.now())
      setLeft(remaining)
      if (remaining === 0 && !finished.current) {
        finished.current = true
        window.clearInterval(timer)
        const score = answers.current.filter((a) => a.correct).length
        void saveBest(`spell_best_${scopeKey}`, score, (a, b) => a > b).then(
          ({ previous, isNew }) =>
            onFinish({
              answers: answers.current,
              best: { label: 'score', value: score, previous, isNew },
            }),
        )
      }
    }, 100)
    return () => window.clearInterval(timer)
  }, [started, scopeKey, onFinish])

  const advance = () => {
    setReveal(null)
    setInput('')
    if (index + 1 >= queue.length) {
      setQueue((q) => [...q, ...shuffle(words)]) // keep going until the time runs out
    }
    setIndex((i) => i + 1)
    window.setTimeout(() => inputRef.current?.focus(), 0)
  }

  const answer = (given: string | null) => {
    if (!word || reveal || finished.current) return
    const ok = given !== null && isCorrectSpelling(given, word)
    haptic(ok ? 'success' : 'error')
    onAnswer(word, ok)
    answers.current.push({ word, correct: ok, points: ok ? 1 : 0 })
    if (ok) {
      setScore((n) => n + 1)
      advance()
    } else {
      setReveal({ ok })
      window.setTimeout(advance, REVEAL_MS)
    }
  }

  const layout = word ? slotLayout(word.primary) : []
  const complete = input.length > 0 && input.length === blanks(layout)
  const submit = () => {
    if (input) answer(mergeTyped(layout, input))
  }

  if (!started) {
    return (
      <div className="card flex flex-col items-center gap-4 p-6 text-center">
        <span className="grid size-16 place-items-center rounded-3xl bg-amber-100 text-amber-600">
          <Zap size={32} />
        </span>
        <p className="text-sm leading-relaxed text-ink-soft">{t('vocab.spellRules')}</p>
        <Button
          onClick={() => {
            deadline.current = Date.now() + DURATION_MS
            setStarted(true)
            window.setTimeout(() => inputRef.current?.focus(), 0)
          }}
        >
          {t('vocab.spellStart')}
        </Button>
      </div>
    )
  }

  if (!word) return null
  const seconds = Math.ceil(left / 1000)
  const over = left === 0

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <span
          className={clsx(
            'flex items-center gap-1.5 rounded-full px-3 py-1.5 font-mono text-lg font-extrabold',
            seconds <= 10 ? 'bg-rose-100 text-rose-700' : 'bg-surface shadow-card',
          )}
        >
          <Timer size={18} /> {seconds}
        </span>
        <span className="rounded-full bg-emerald-100 px-3 py-1.5 text-lg font-extrabold text-emerald-700">
          ✓ {score}
        </span>
      </div>
      <div className="card flex flex-col items-center gap-2 p-6 text-center">
        <UnitTag unit={word.unit} show={showUnit} />
        <p className="text-2xl font-extrabold break-words text-brand-700">{word.uzbek}</p>
        <p className="text-sm text-ink-soft italic">
          {word.pos} · {word.definition}
        </p>
        <div className="mt-3 w-full">
          <LetterSlots
            ref={inputRef}
            answer={word.primary}
            value={input}
            onChange={setInput}
            onSubmit={submit}
            disabled={Boolean(reveal) || over}
            result={reveal ? 'wrong' : null}
          />
        </div>
        <p className="mt-1 text-xs text-ink-soft">
          {t('vocab.letters', { count: word.primary.replace(/\s/g, '').length })}
        </p>
      </div>
      {reveal && (
        <p className="rounded-2xl bg-rose-50 p-3 text-center font-bold text-rose-700">
          {t('vocab.wrong')}: <span className="text-emerald-700">{word.primary}</span>
        </p>
      )}
      <div className="grid grid-cols-[1fr_2fr] gap-2">
        <Button
          type="button"
          variant="soft"
          disabled={Boolean(reveal) || over}
          onClick={() => answer(null)}
        >
          {t('vocab.skip')}
        </Button>
        <Button type="button" disabled={Boolean(reveal) || over || !complete} onClick={submit}>
          {t('vocab.check')}
        </Button>
      </div>
    </div>
  )
}
