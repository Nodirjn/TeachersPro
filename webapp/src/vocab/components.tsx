import clsx from 'clsx'
import { Check, RotateCcw, Target, Trophy, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { Button, ProgressBar } from '@/components/ui'

import type { Word } from './logic'
import { formatTime } from './format'
import type { GameResult } from './rounds'

export type OptionState = 'idle' | 'correct' | 'wrong' | 'dim'

export function OptionButton({
  children,
  state = 'idle',
  disabled,
  onClick,
}: {
  children: ReactNode
  state?: OptionState
  disabled?: boolean
  onClick?(): void
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={clsx(
        'flex min-h-14 w-full items-center justify-between gap-2 rounded-2xl border-2 px-4 py-3 text-left font-semibold break-words transition-colors',
        state === 'correct' && 'border-emerald-400 bg-emerald-50 text-emerald-900',
        state === 'wrong' && 'border-rose-300 bg-rose-50 text-rose-900',
        state === 'dim' && 'border-line bg-surface opacity-50',
        state === 'idle' && 'pressable border-line bg-surface',
      )}
    >
      <span className="min-w-0 flex-1">{children}</span>
      {state === 'correct' && <Check size={18} className="shrink-0 text-emerald-600" />}
      {state === 'wrong' && <X size={18} className="shrink-0 text-rose-500" />}
    </button>
  )
}

export function RoundHeader({
  label,
  done,
  total,
}: {
  label: string
  done: number
  total: number
}) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-bold text-ink-soft">{label}</p>
      <ProgressBar value={total ? (100 * done) / total : 0} />
    </div>
  )
}

export function UnitTag({ unit, show }: { unit: number; show: boolean }) {
  const { t } = useTranslation()
  if (!show) return null
  return (
    <span className="rounded-full bg-brand-100 px-2.5 py-0.5 text-[11px] font-bold text-brand-700">
      {t('vocab.unit', { n: unit })}
    </span>
  )
}

/** Example sentence with the target word in bold. */
export function Example({ word, highlight }: { word: Word; highlight?: string }) {
  const target = highlight ?? word.primary
  const index = word.example.toLowerCase().indexOf(target.toLowerCase())
  if (!target || index < 0) return <>{word.example}</>
  return (
    <>
      {word.example.slice(0, index)}
      <b className="text-brand-700">{word.example.slice(index, index + target.length)}</b>
      {word.example.slice(index + target.length)}
    </>
  )
}

export function EndScreen({
  result,
  showUnits,
  onAgain,
  onMistakes,
  onMenu,
}: {
  result: GameResult
  showUnits: boolean
  onAgain(): void
  onMistakes(): void
  onMenu(): void
}) {
  const { t } = useTranslation()
  const { answers } = result
  const total = answers.length
  const points = answers.reduce((sum, a) => sum + a.points, 0)
  const correct = answers.filter((a) => a.correct).length
  const accuracy = total ? Math.round((100 * correct) / total) : 0

  const mistakes = [
    ...new Map(answers.filter((a) => !a.correct).map((a) => [a.word.id, a.word])).values(),
  ]

  const units = [...new Set(answers.map((a) => a.word.unit))].sort((a, b) => a - b)
  const byUnit = units.map((unit) => {
    const inUnit = answers.filter((a) => a.word.unit === unit)
    return { unit, right: inUnit.filter((a) => a.correct).length, total: inUnit.length }
  })

  return (
    <div className="flex flex-col gap-4">
      <div className="card flex flex-col items-center gap-2 bg-gradient-to-br from-brand-50 to-white p-6 text-center">
        <Trophy className="text-amber-500" size={36} />
        <p className="text-sm font-bold text-ink-soft">{t('vocab.result')}</p>
        <p className="text-4xl font-extrabold text-brand-700">
          {Number.isInteger(points) ? points : points.toFixed(1)} / {total}
        </p>
        <p className="font-semibold text-ink-soft">
          {t('vocab.accuracy')}: {accuracy}%
        </p>
        {result.best && (
          <p className="mt-1 text-sm font-semibold">
            {result.best.label === 'time' ? t('vocab.bestTime') : t('vocab.bestScore')}:{' '}
            {result.best.label === 'time'
              ? formatTime(
                  result.best.isNew
                    ? result.best.value
                    : (result.best.previous ?? result.best.value),
                )
              : result.best.isNew
                ? result.best.value
                : result.best.previous}
            {result.best.isNew && <span className="ml-2 text-brand-600">{t('vocab.newBest')}</span>}
          </p>
        )}
      </div>

      {showUnits && byUnit.length > 1 && (
        <div className="card flex flex-col gap-3 p-5">
          <p className="font-extrabold">{t('vocab.byUnit')}</p>
          {byUnit
            .sort((a, b) => a.right / a.total - b.right / b.total)
            .map(({ unit, right, total: n }) => (
              <div key={unit} className="flex items-center gap-3 text-sm">
                <span className="w-16 shrink-0 font-bold">{t('vocab.unit', { n: unit })}</span>
                <ProgressBar value={(100 * right) / n} />
                <span className="w-10 shrink-0 text-right font-bold">
                  {right}/{n}
                </span>
              </div>
            ))}
        </div>
      )}

      <div className="card flex flex-col gap-3 p-5">
        <p className="font-extrabold">{t('vocab.yourMistakes')}</p>
        {mistakes.length === 0 ? (
          <p className="text-sm text-ink-soft">{t('vocab.noMistakes')}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {mistakes.map((word) => (
              <li key={word.id} className="py-2.5 text-sm">
                <p>
                  <b>{word.display}</b> – {word.uzbek}
                </p>
                <p className="mt-0.5 text-ink-soft">
                  <Example word={word} />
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
