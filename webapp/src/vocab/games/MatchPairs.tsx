import clsx from 'clsx'
import { Timer } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { haptic } from '@/lib/telegram'

import { RoundHeader } from '../components'
import { formatTime } from '../format'
import { shuffle, type Word } from '../logic'
import type { AnswerRecord } from '../rounds'
import { saveBest } from '../settingsStore'
import type { GameProps } from './types'

const PAIRS_PER_BOARD = 6
const PENALTY_MS = 3000
const SHAKE_MS = 450

type Side = 'en' | 'uz'

export function MatchPairs({ words, scopeKey, onAnswer, onFinish }: GameProps) {
  const { t } = useTranslation()
  const [boards] = useState(() => {
    const chunks: Word[][] = []
    for (let i = 0; i < words.length; i += PAIRS_PER_BOARD)
      chunks.push(words.slice(i, i + PAIRS_PER_BOARD))
    return chunks.map((left) => ({ left, right: shuffle(left) }))
  })

  const [boardIndex, setBoardIndex] = useState(0)
  const [matched, setMatched] = useState<Set<number>>(new Set())
  const [selected, setSelected] = useState<{ side: Side; id: number } | null>(null)
  const [shaking, setShaking] = useState<number[]>([])
  const [penalty, setPenalty] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  const [startedAt] = useState(() => Date.now())
  const missed = useRef(new Set<number>())
  const answers = useRef<AnswerRecord[]>([])
  const finished = useRef(false)

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 100)
    return () => window.clearInterval(timer)
  }, [])

  const board = boards[boardIndex]
  const elapsed = now - startedAt + penalty

  const finishBoardIfDone = (nextMatched: Set<number>) => {
    if (!board || nextMatched.size < board.left.length) return
    if (boardIndex + 1 < boards.length) {
      window.setTimeout(() => {
        setBoardIndex(boardIndex + 1)
        setMatched(new Set())
      }, 350)
      return
    }
    if (finished.current) return
    finished.current = true
    const total = Date.now() - startedAt + penalty
    void saveBest(`match_best_${scopeKey}`, total, (a, b) => a < b).then(({ previous, isNew }) =>
      onFinish({
        answers: answers.current,
        best: { label: 'time', value: total, previous, isNew },
      }),
    )
  }

  const tap = (side: Side, id: number) => {
    if (matched.has(id) || shaking.length) return
    if (!selected || selected.side === side) {
      setSelected({ side, id })
      return
    }
    const [enId, uzId] = side === 'uz' ? [selected.id, id] : [id, selected.id]
    setSelected(null)
    if (enId === uzId) {
      haptic('success')
      const word = board.left.find((w) => w.id === enId)!
      const correct = !missed.current.has(word.id)
      onAnswer(word, correct)
      answers.current.push({ word, correct, points: correct ? 1 : 0 })
      const next = new Set(matched).add(enId)
      setMatched(next)
      finishBoardIfDone(next)
    } else {
      haptic('error')
      missed.current.add(enId) // the English word the student was trying to match
      setPenalty((p) => p + PENALTY_MS)
      setShaking([enId, uzId])
      window.setTimeout(() => setShaking([]), SHAKE_MS)
    }
  }

  if (!board) return null

  const cell = (side: Side, word: Word) => {
    const isMatched = matched.has(word.id)
    const isSelected = selected?.side === side && selected.id === word.id
    const isShaking =
      shaking.includes(word.id) && (side === 'en' ? shaking[0] : shaking[1]) === word.id
    return (
      <button
        key={`${side}-${word.id}`}
        type="button"
        disabled={isMatched}
        onClick={() => tap(side, word.id)}
        className={clsx(
          'min-h-16 rounded-2xl border-2 px-2 py-2 text-sm leading-snug font-semibold break-words transition-all duration-300',
          isMatched && 'scale-90 border-transparent bg-emerald-50 text-emerald-700 opacity-0',
          !isMatched && isSelected && 'border-brand-500 bg-brand-50',
          !isMatched && !isSelected && 'border-line bg-surface',
          isShaking && 'animate-[shake_0.4s] border-rose-300 bg-rose-50',
        )}
      >
        {side === 'en' ? word.display : word.uzbek}
      </button>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-end justify-between gap-3">
        <div className="flex-1">
          <RoundHeader
            label={t('vocab.board', { n: boardIndex + 1, total: boards.length })}
            done={boardIndex * PAIRS_PER_BOARD + matched.size}
            total={words.length}
          />
        </div>
        <span className="flex items-center gap-1 rounded-full bg-surface px-3 py-1.5 font-mono text-sm font-bold shadow-card">
          <Timer size={15} /> {formatTime(elapsed)}
        </span>
      </div>
      {shaking.length > 0 && (
        <p className="text-center text-sm font-bold text-rose-600">{t('vocab.penalty')}</p>
      )}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="flex flex-col gap-2.5">{board.left.map((w) => cell('en', w))}</div>
        <div className="flex flex-col gap-2.5">{board.right.map((w) => cell('uz', w))}</div>
      </div>
    </div>
  )
}
