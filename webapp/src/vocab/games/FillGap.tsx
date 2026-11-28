import { Lightbulb } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui'
import { haptic } from '@/lib/telegram'

import { OptionButton, RoundHeader, UnitTag, type OptionState } from '../components'
import { distractors, findGap, inflectLike, shuffle, type Gap, type Word } from '../logic'
import type { AnswerRecord } from '../rounds'
import type { GameProps } from './types'

interface Question {
  word: Word
  gap: Gap
  options: { key: string; text: string; correct: boolean }[]
}

export function FillGap({ words, all, showUnit, onAnswer, onFinish }: GameProps) {
  const { t } = useTranslation()
  const [questions] = useState<Question[]>(() =>
    words.flatMap((word) => {
      const gap = findGap(word)
      if (!gap) return []
      const wrong = distractors(word, all, 3, (w) => w.primary).map((w) => ({
        key: String(w.id),
        text: inflectLike(word, gap.answer, w),
        correct: false,
      }))
      return [
        {
          word,
          gap,
          options: shuffle([{ key: 'answer', text: gap.answer, correct: true }, ...wrong]),
        },
      ]
    }),
  )

  const [index, setIndex] = useState(0)
  const [chosen, setChosen] = useState<string | null>(null)
  const [hinted, setHinted] = useState(false)
  const answers = useRef<AnswerRecord[]>([])
  const question = questions[index]

  const choose = (option: Question['options'][number]) => {
    if (chosen !== null) return
    setChosen(option.key)
    haptic(option.correct ? 'success' : 'error')
    onAnswer(question.word, option.correct)
    answers.current.push({
      word: question.word,
      correct: option.correct,
      points: option.correct ? (hinted ? 0.5 : 1) : 0,
    })
  }

  const next = () => {
    if (index + 1 >= questions.length) onFinish({ answers: answers.current })
    else {
      setIndex(index + 1)
      setChosen(null)
      setHinted(false)
    }
  }

  if (!question) return <p className="card p-6 text-center">{t('vocab.notEnough')}</p>

  const state = (option: Question['options'][number]): OptionState => {
    if (chosen === null) return 'idle'
    if (option.correct) return 'correct'
    return option.key === chosen ? 'wrong' : 'dim'
  }
  const answered = chosen !== null

  return (
    <div className="flex flex-col gap-4">
      <RoundHeader
        label={t('vocab.question', { n: index + 1, total: questions.length })}
        done={index}
        total={questions.length}
      />
      <div className="card flex flex-col gap-3 p-5">
        <UnitTag unit={question.word.unit} show={showUnit} />
        <p className="text-xl leading-relaxed font-semibold">
          {question.gap.before}
          {answered ? (
            <b className="rounded-md bg-emerald-100 px-1 text-emerald-800">{question.gap.answer}</b>
          ) : (
            <span className="mx-1 inline-block min-w-16 border-b-2 border-brand-400 text-transparent">
              _____
            </span>
          )}
          {question.gap.after}
        </p>
        {hinted || answered ? (
          <p className="text-sm font-semibold text-brand-700">💡 {question.word.uzbek}</p>
        ) : (
          <button
            type="button"
            onClick={() => setHinted(true)}
            className="flex items-center gap-1.5 self-start rounded-full bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800"
          >
            <Lightbulb size={14} /> {t('vocab.hint')}
          </button>
        )}
      </div>
      <div className="flex flex-col gap-2">
        {question.options.map((option) => (
          <OptionButton
            key={option.key}
            state={state(option)}
            disabled={answered}
            onClick={() => choose(option)}
          >
            {option.text}
          </OptionButton>
        ))}
      </div>
      {answered && <Button onClick={next}>{t('vocab.next')} →</Button>}
    </div>
  )
}
