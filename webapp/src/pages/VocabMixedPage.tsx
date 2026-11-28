import clsx from 'clsx'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'

import { PageHeader } from '@/components/layout'
import { Button, Skeleton } from '@/components/ui'
import { readJson, writeJson } from '@/vocab/settingsStore'
import { useDeck } from '@/vocab/useVocab'

const LENGTHS = [20, 30, 50] as const

export function VocabMixedPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const deck = useDeck()
  const units = useMemo(
    () => [...new Set(deck.words.map((w) => w.unit))].sort((a, b) => a - b),
    [deck.words],
  )
  const [from, setFrom] = useState(1)
  const [to, setTo] = useState(5)
  const [length, setLength] = useState<number>(20)

  useEffect(() => {
    void readJson<{ from: number; to: number; length: number }>('mixed').then((saved) => {
      if (!saved) return
      setFrom(saved.from)
      setTo(saved.to)
      setLength(saved.length)
    })
  }, [])

  if (deck.isPending) return <Skeleton className="h-80" />

  const invalid = to < from
  const count = deck.words.filter((w) => w.unit >= from && w.unit <= to).length
  const select = (value: number, onChange: (n: number) => void, label: string) => (
    <label className="flex flex-1 flex-col gap-1.5">
      <span className="px-1 text-sm font-bold text-ink-soft">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full rounded-2xl border-2 border-line bg-surface px-3 py-3 text-base font-bold outline-none focus:border-brand-400"
      >
        {units.map((unit) => (
          <option key={unit} value={unit}>
            {t('vocab.unit', { n: unit })}
          </option>
        ))}
      </select>
    </label>
  )

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title={t('vocab.mixed')} />
      <div className="card flex flex-col gap-4 p-5">
        <div className="flex gap-3">
          {select(from, setFrom, t('vocab.from'))}
          {select(to, setTo, t('vocab.to'))}
        </div>
        {invalid ? (
          <p className="text-sm font-semibold text-rose-600">{t('vocab.rangeError')}</p>
        ) : (
          <p className="text-sm text-ink-soft">{t('vocab.words', { count })}</p>
        )}
      </div>
      <div className="card flex flex-col gap-3 p-5">
        <p className="font-bold">{t('vocab.length')}</p>
        <div className="grid grid-cols-3 gap-2">
          {LENGTHS.map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setLength(n)}
              className={clsx(
                'pressable rounded-2xl border-2 py-3 text-lg font-extrabold',
                n === length ? 'border-brand-500 bg-brand-500 text-white' : 'border-line',
              )}
            >
              {n}
            </button>
          ))}
        </div>
      </div>
      <Button
        disabled={invalid}
        onClick={() => {
          writeJson('mixed', { from, to, length })
          navigate(`/games/menu?scope=mixed:${from}-${to}:${length}`)
        }}
      >
        {t('vocab.start')}
      </Button>
    </div>
  )
}
