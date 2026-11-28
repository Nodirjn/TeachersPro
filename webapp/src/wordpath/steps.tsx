import clsx from 'clsx'
import { Check, Ear, RotateCcw, Snail, Volume2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button, ProgressBar } from '@/components/ui'
import { haptic } from '@/lib/telegram'
import { OptionButton } from '@/vocab/components'
import { LetterSlots } from '@/vocab/LetterSlots'
import { blanks, mergeTyped, slotLayout } from '@/vocab/slots'

import {
  bareWord,
  fullSentence,
  isCorrectSpelling,
  type ChoiceQuestion,
  type PathWord,
} from './logic'
import { preloadWord, speak } from './speech'

export interface StepAnswer {
  word: PathWord
  correct: boolean
}

interface StepProps {
  onDone(answers: StepAnswer[]): void
}

export function SpeakButton({
  word,
  part = 'word',
  big,
  className,
}: {
  word: PathWord
  part?: 'word' | 'example'
  big?: boolean
  className?: string
}) {
  const [slow, setSlow] = useState(false)
  const text = part === 'word' ? word.english : fullSentence(word)
  return (
    <span className={clsx('inline-flex items-center gap-2', className)}>
      <button
        type="button"
        aria-label="Listen"
        onClick={(e) => {
          e.stopPropagation()
          void speak(word.id, text, { part, slow: false })
        }}
        className={clsx(
          'pressable grid place-items-center rounded-full bg-brand-500 text-white shadow-card',
          big ? 'size-16' : 'size-10',
        )}
      >
        <Volume2 size={big ? 30 : 18} />
      </button>
      {big && (
        <button
          type="button"
          aria-label="Slow"
          onClick={(e) => {
            e.stopPropagation()
            setSlow(true)
            void speak(word.id, text, { part, slow: true }).finally(() => setSlow(false))
          }}
          className={clsx(
            'pressable grid size-11 place-items-center rounded-full bg-brand-100 text-brand-700',
            slow && 'ring-2 ring-brand-300',
          )}
        >
          <Snail size={20} />
        </button>
      )}
    </span>
  )
}

function Header({ label, done, total }: { label: string; done: number; total: number }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex justify-between text-sm font-bold text-ink-soft">
        <span>{label}</span>
        <span>
          {Math.min(done + 1, total)} / {total}
        </span>
      </div>
      <ProgressBar value={total ? (100 * done) / total : 0} />
    </div>
  )
}

/** 1. Flashcards: word, translation, example and sound. "Don't know" cards come back. */
export function FlashcardStep({ words, onDone }: StepProps & { words: PathWord[] }) {
  const { t } = useTranslation()
  const [queue, setQueue] = useState(words)
  const [flipped, setFlipped] = useState(false)
  const [answers, setAnswers] = useState<StepAnswer[]>([])
  const [known, setKnown] = useState(0)
  const word = queue[0]

  // Fetch every word's audio now, so each one starts the moment it is shown.
  useEffect(() => {
    words.forEach((w) => preloadWord(w.id, true))
  }, [words])

  useEffect(() => {
    if (word) void speak(word.id, word.english)
  }, [word])

  if (!word) return null

  const next = (knows: boolean) => {
    haptic(knows ? 'success' : 'light')
    const firstTime = !answers.some((a) => a.word.id === word.id)
    const nextAnswers = firstTime ? [...answers, { word, correct: knows }] : answers
    const rest = knows ? queue.slice(1) : [...queue.slice(1), word]
    if (knows) setKnown((k) => k + 1)
    setFlipped(false)
    if (!rest.length) return onDone(nextAnswers)
    setAnswers(nextAnswers)
    setQueue(rest)
  }

  return (
    <div className="flex flex-col gap-4">
      <Header label={t('path.steps.flashcards')} done={known} total={words.length} />
      <div
        role="button"
        tabIndex={0}
        onClick={() => setFlipped((f) => !f)}
        className="card pressable flex min-h-72 flex-col items-center justify-center gap-4 p-6 text-center"
      >
        <span className="rounded-full bg-brand-100 px-3 py-0.5 text-xs font-bold text-brand-700">
          {word.topic}
        </span>
        <p className="text-4xl font-extrabold break-words">{word.english}</p>
        <SpeakButton word={word} big />
        {flipped ? (
          <div className="flex flex-col gap-3">
            <p className="text-2xl font-bold text-brand-700">{word.uzbek}</p>
            <p className="flex items-center justify-center gap-2 text-ink-soft">
              <span>{word.example}</span>
              <SpeakButton word={word} part="example" />
            </p>
          </div>
        ) : (
          <p className="text-sm text-ink-soft">{t('vocab.tapToFlip')}</p>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Button variant="soft" onClick={() => next(false)}>
          <X size={18} /> {t('vocab.dontKnow')}
        </Button>
        <Button onClick={() => next(true)}>
          <Check size={18} /> {t('vocab.know')}
        </Button>
      </div>
    </div>
  )
}

/** 2–5 and review: one question, four options, instant feedback. */
export function ChoiceStep({
  label,
  questions,
  mode,
  onDone,
}: StepProps & {
  label: string
  questions: ChoiceQuestion[]
  mode: 'listen' | 'text' | 'gap'
}) {
  const { t } = useTranslation()
  const [index, setIndex] = useState(0)
  const [picked, setPicked] = useState<number | null>(null)
  const [answers, setAnswers] = useState<StepAnswer[]>([])
  const q = questions[index]

  useEffect(() => {
    questions.forEach((x) => preloadWord(x.word.id, mode === 'gap'))
  }, [questions, mode])

  useEffect(() => {
    if (q && mode === 'listen') void speak(q.word.id, q.word.english)
  }, [q, mode])

  if (!q) return null
  const done = picked !== null

  const pick = (i: number) => {
    if (done) return
    const correct = i === q.answer
    haptic(correct ? 'success' : 'error')
    setPicked(i)
    setAnswers((a) => [...a, { word: q.word, correct }])
    if (mode === 'gap') void speak(q.word.id, fullSentence(q.word), { part: 'example' })
    else if (mode === 'text') void speak(q.word.id, q.word.english)
  }

  const next = () => {
    if (index + 1 >= questions.length) return onDone(answers)
    setPicked(null)
    setIndex(index + 1)
  }

  return (
    <div className="flex flex-col gap-4">
      <Header label={label} done={index + (done ? 1 : 0)} total={questions.length} />
      <div className="card flex min-h-40 flex-col items-center justify-center gap-3 p-6 text-center">
        {mode === 'listen' ? (
          <>
            <Ear className="text-brand-500" size={22} />
            <SpeakButton word={q.word} big />
            {done && <p className="text-2xl font-extrabold">{q.word.english}</p>}
          </>
        ) : mode === 'gap' ? (
          <p className="text-xl leading-relaxed font-bold">
            {done ? fullSentence(q.word) : q.prompt}
          </p>
        ) : (
          <p className="text-3xl font-extrabold break-words">{q.prompt}</p>
        )}
      </div>
      <div className="flex flex-col gap-2.5">
        {q.options.map((option, i) => (
          <OptionButton
            key={option}
            onClick={() => pick(i)}
            disabled={done}
            state={!done ? 'idle' : i === q.answer ? 'correct' : i === picked ? 'wrong' : 'dim'}
          >
            {option}
          </OptionButton>
        ))}
      </div>
      {done && (
        <Button onClick={next}>
          {picked === q.answer ? t('vocab.correct') : t('vocab.wrong')} · {t('vocab.next')}
        </Button>
      )}
    </div>
  )
}

/** 6. Dictation: hear the word, type it. */
export function DictationStep({ words, onDone }: StepProps & { words: PathWord[] }) {
  const { t } = useTranslation()
  const [index, setIndex] = useState(0)
  const [value, setValue] = useState('')
  const [result, setResult] = useState<boolean | null>(null)
  const [answers, setAnswers] = useState<StepAnswer[]>([])
  const input = useRef<HTMLInputElement>(null)
  const word = words[index]

  useEffect(() => {
    words.forEach((w) => preloadWord(w.id))
  }, [words])

  useEffect(() => {
    if (word) void speak(word.id, word.english)
    input.current?.focus()
  }, [word])

  if (!word) return null

  const check = () => {
    if (result !== null || !value) return
    const correct = isCorrectSpelling(mergeTyped(slotLayout(bareWord(word.english)), value), word)
    haptic(correct ? 'success' : 'error')
    setResult(correct)
    setAnswers((a) => [...a, { word, correct }])
  }

  const next = () => {
    if (index + 1 >= words.length) return onDone(answers)
    setIndex(index + 1)
    setValue('')
    setResult(null)
  }

  return (
    <div className="flex flex-col gap-4">
      <Header
        label={t('path.steps.dictation')}
        done={index + (result !== null ? 1 : 0)}
        total={words.length}
      />
      <div className="card flex flex-col items-center gap-3 p-6 text-center">
        <SpeakButton word={word} big />
        <p className="text-sm text-ink-soft">
          {t('path.hint')}: <b>{word.uzbek}</b>
        </p>
      </div>
      <div className="flex flex-col gap-3">
        <div className="card p-4">
          <LetterSlots
            ref={input}
            answer={bareWord(word.english)}
            value={value}
            onChange={setValue}
            onSubmit={() => (result === null ? check() : next())}
            disabled={result !== null}
            result={result === null ? null : result ? 'right' : 'wrong'}
          />
        </div>
        {result === false && (
          <p className="text-center font-semibold">
            {t('path.rightAnswer')}: <b className="text-brand-700">{bareWord(word.english)}</b>
          </p>
        )}
        {result === null ? (
          <Button
            onClick={check}
            disabled={value.length < blanks(slotLayout(bareWord(word.english)))}
          >
            {t('path.check')}
          </Button>
        ) : (
          <Button onClick={next}>
            {result ? t('vocab.correct') : t('vocab.wrong')} · {t('vocab.next')}
          </Button>
        )}
        {result === null && (
          <button
            type="button"
            onClick={() => void speak(word.id, word.english, { slow: true })}
            className="mx-auto flex items-center gap-1.5 text-sm font-semibold text-brand-600"
          >
            <RotateCcw size={14} /> {t('path.listenAgain')}
          </button>
        )}
      </div>
    </div>
  )
}
