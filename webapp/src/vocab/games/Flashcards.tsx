import clsx from 'clsx'
import { RotateCw } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui'
import { haptic } from '@/lib/telegram'

import { Example, OptionButton, RoundHeader, UnitTag, type OptionState } from '../components'
import { distractors, shuffle, type Word } from '../logic'
import { quizLength, type AnswerRecord } from '../rounds'
import type { GameProps } from './types'

const MAX_REPEATS = 2
const FEEDBACK_MS = 1000
const SWIPE_PX = 70

export function Flashcards(props: GameProps) {
  const [phase, setPhase] = useState<'learn' | 'quiz'>('learn')
  return phase === 'learn' ? (
    <LearnPhase {...props} onDone={() => setPhase('quiz')} />
  ) : (
    <QuizPhase {...props} />
  )
}

function LearnPhase({ words, showUnit, onDone }: GameProps & { onDone(): void }) {
  const { t } = useTranslation()
  const [queue, setQueue] = useState<Word[]>(words)
  const [index, setIndex] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const repeats = useRef(new Map<number, number>())
  const start = useRef<number | null>(null)
  const word = queue[index]

  const advance = (known: boolean) => {
    haptic(known ? 'success' : 'light')
    let next = queue
    if (!known && (repeats.current.get(word.id) ?? 0) < MAX_REPEATS) {
      repeats.current.set(word.id, (repeats.current.get(word.id) ?? 0) + 1)
      next = [...queue, word] // "Bilmayman" cards come back at the end of the deck
      setQueue(next)
    }
    setFlipped(false)
    if (index + 1 >= next.length) onDone()
    else setIndex(index + 1)
  }

  if (!word) return null
  return (
    <div className="flex flex-col gap-4">
      <RoundHeader
        label={t('vocab.card', { n: index + 1, total: queue.length })}
        done={index}
        total={queue.length}
      />
      <button
        type="button"
        onClick={() => setFlipped((f) => !f)}
        onPointerDown={(e) => (start.current = e.clientX)}
        onPointerUp={(e) => {
          const dx = start.current === null ? 0 : e.clientX - start.current
          start.current = null
          if (Math.abs(dx) > SWIPE_PX) advance(dx > 0)
        }}
        className="card relative flex min-h-72 touch-pan-y flex-col items-center justify-center gap-3 p-6 text-center select-none"
      >
        <span className="absolute top-4 left-4">
          <UnitTag unit={word.unit} show={showUnit} />
        </span>
        {!flipped ? (
          <>
            <p className="text-3xl font-extrabold break-words">{word.display}</p>
            <span className="rounded-full bg-brand-50 px-3 py-1 text-sm font-semibold text-brand-700">
              {word.pos}
            </span>
            <span className="mt-4 flex items-center gap-1.5 text-xs text-ink-soft">
              <RotateCw size={14} /> {t('vocab.tapToFlip')}
            </span>
          </>
        ) : (
          <>
            <p className="text-2xl font-extrabold text-brand-700">{word.uzbek}</p>
            <p className="text-sm text-ink-soft italic">{word.definition}</p>
            <p className="mt-2 rounded-2xl bg-brand-50 p-3 text-sm leading-relaxed">
              <Example word={word} />
            </p>
          </>
        )}
      </button>
      <div className="grid grid-cols-2 gap-3">
        <Button variant="soft" className="bg-rose-50 text-rose-700" onClick={() => advance(false)}>
          {t('vocab.dontKnow')}
        </Button>
        <Button className="from-emerald-500 to-emerald-600" onClick={() => advance(true)}>
          {t('vocab.know')}
        </Button>
      </div>
      <button type="button" onClick={onDone} className="py-2 text-sm font-bold text-brand-600">
        {t('vocab.toQuiz')} →
      </button>
    </div>
  )
}

function QuizPhase({ words, all, scope, direction, showUnit, onAnswer, onFinish }: GameProps) {
  const { t } = useTranslation()
  // Built once per round (the component is keyed by round), never reshuffled mid-quiz.
  const [questions] = useState(() => {
    const picked = shuffle(words).slice(0, quizLength(scope, words.length))
    const text = (w: Word) => (direction === 'en-uz' ? w.uzbek : w.display)
    return picked.map((word) => ({
      word,
      options: shuffle([word, ...distractors(word, all, 3, text)]),
      text,
    }))
  })

  const [index, setIndex] = useState(0)
  const [chosen, setChosen] = useState<number | null>(null)
  const answers = useRef<AnswerRecord[]>([])
  const question = questions[index]

  const choose = (option: Word) => {
    if (chosen !== null) return
    const correct = option.id === question.word.id
    setChosen(option.id)
    haptic(correct ? 'success' : 'error')
    onAnswer(question.word, correct)
    answers.current.push({ word: question.word, correct, points: correct ? 1 : 0 })
    window.setTimeout(() => {
      if (index + 1 >= questions.length) onFinish({ answers: answers.current })
      else {
        setIndex(index + 1)
        setChosen(null)
      }
    }, FEEDBACK_MS)
  }

  if (!question) return null
  const state = (option: Word): OptionState => {
    if (chosen === null) return 'idle'
    if (option.id === question.word.id) return 'correct'
    return option.id === chosen ? 'wrong' : 'dim'
  }
  return (
    <div className="flex flex-col gap-4">
      <RoundHeader
        label={t('vocab.question', { n: index + 1, total: questions.length })}
        done={index}
        total={questions.length}
      />
      <div className="card flex flex-col items-center gap-2 p-6 text-center">
        <UnitTag unit={question.word.unit} show={showUnit} />
        <p
          className={clsx(
            'font-extrabold break-words',
            direction === 'en-uz' ? 'text-3xl' : 'text-2xl',
          )}
        >
          {direction === 'en-uz' ? question.word.display : question.word.uzbek}
        </p>
        {direction === 'en-uz' && (
          <span className="text-sm text-ink-soft">{question.word.pos}</span>
        )}
      </div>
      <div className="flex flex-col gap-2">
        {question.options.map((option) => (
          <OptionButton
            key={option.id}
            state={state(option)}
            disabled={chosen !== null}
            onClick={() => choose(option)}
          >
            {question.text(option)}
          </OptionButton>
        ))}
      </div>
    </div>
  )
}
