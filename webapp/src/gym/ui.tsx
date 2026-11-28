import clsx from 'clsx'
import { ChevronDown, ChevronUp, Lightbulb } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { ProgressBar } from '@/components/ui'

import type { FeedbackItem, Level, Status } from './api'
import { STATUS_STYLE } from './helpers'

export function StatusChip({ status }: { status: Status }) {
  const { t } = useTranslation()
  const s = STATUS_STYLE[status]
  return (
    <span
      className={clsx(
        'inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-extrabold',
        s.tone,
      )}
    >
      {s.emoji} {t(`gym.status.${status}`)}
    </span>
  )
}

export function LevelChip({ level }: { level: Level }) {
  const { t } = useTranslation()
  const tone = {
    beginner: 'bg-emerald-100 text-emerald-700',
    intermediate: 'bg-sky-100 text-sky-700',
    advanced: 'bg-rose-100 text-rose-700',
  }[level]
  return (
    <span className={clsx('rounded-full px-2 py-0.5 text-[11px] font-extrabold', tone)}>
      {t(`gym.levels.${level}`)}
    </span>
  )
}

/** A step card with a number and a title. */
export function Step({
  n,
  title,
  hint,
  children,
}: {
  n?: number | string
  title: string
  hint?: string
  children: ReactNode
}) {
  return (
    <section className="card flex flex-col gap-3 p-4">
      <div className="flex items-start gap-2.5">
        {n !== undefined && (
          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-brand-100 text-sm font-extrabold text-brand-700">
            {n}
          </span>
        )}
        <div className="min-w-0">
          <p className="leading-snug font-extrabold">{title}</p>
          {hint && <p className="mt-0.5 text-xs text-ink-soft">{hint}</p>}
        </div>
      </div>
      {children}
    </section>
  )
}

/** Text input with optional sentence starters that are added with one tap. */
export function TextBox({
  value,
  onChange,
  placeholder,
  starters,
  rows = 3,
  label,
}: {
  value: string
  onChange(v: string): void
  placeholder?: string
  starters?: string[]
  rows?: number
  label?: string
}) {
  return (
    <div className="flex flex-col gap-2">
      {label && <p className="text-xs font-bold text-ink-soft">{label}</p>}
      {starters && starters.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {starters.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onChange(value.trim() ? `${value.trim()} ${s} ` : `${s} `)}
              className="pressable rounded-full bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700"
            >
              {s}…
            </button>
          ))}
        </div>
      )}
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={rows}
        placeholder={placeholder}
        className="w-full resize-y rounded-2xl border-2 border-line bg-surface px-3.5 py-3 text-[15px] leading-relaxed outline-none focus:border-brand-400"
      />
    </div>
  )
}

export function Hint({ children }: { children: ReactNode }) {
  return (
    <p className="flex gap-2 rounded-2xl bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900">
      <Lightbulb size={14} className="mt-0.5 shrink-0" />
      <span>{children}</span>
    </p>
  )
}

export function Choice({
  selected,
  onClick,
  children,
  tone,
}: {
  selected: boolean
  onClick(): void
  children: ReactNode
  tone?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={clsx(
        'pressable w-full rounded-2xl border-2 px-3.5 py-3 text-left text-sm font-semibold transition-colors',
        selected ? (tone ?? 'border-brand-500 bg-brand-50') : 'border-line bg-surface',
      )}
    >
      {children}
    </button>
  )
}

export function Pills<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly T[]
  value: T | null | undefined
  onChange(v: T): void
  label: (v: T) => string
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          key={o}
          type="button"
          onClick={() => onChange(o)}
          className={clsx(
            'pressable rounded-full border-2 px-3 py-1.5 text-xs font-bold',
            value === o
              ? 'border-brand-500 bg-brand-500 text-white'
              : 'border-line bg-surface text-ink',
          )}
        >
          {label(o)}
        </button>
      ))}
    </div>
  )
}

/** Up / down reordering — reliable on phones where drag-and-drop is fiddly. */
export function Reorder<T>({
  items,
  onChange,
  render,
  keyOf,
}: {
  items: T[]
  onChange(items: T[]): void
  render(item: T, index: number): ReactNode
  keyOf(item: T): string | number
}) {
  const move = (from: number, to: number) => {
    if (to < 0 || to >= items.length) return
    const next = [...items]
    const [it] = next.splice(from, 1)
    next.splice(to, 0, it)
    onChange(next)
  }
  return (
    <ol className="flex flex-col gap-2">
      {items.map((item, i) => (
        <li
          key={keyOf(item)}
          className="flex items-center gap-2 rounded-2xl border-2 border-line bg-surface p-2 pl-3"
        >
          <span className="w-5 shrink-0 text-center text-sm font-extrabold text-brand-600">
            {i + 1}
          </span>
          <div className="min-w-0 flex-1 text-sm leading-snug">{render(item, i)}</div>
          <div className="flex shrink-0 flex-col gap-1">
            <button
              type="button"
              aria-label="Up"
              disabled={i === 0}
              onClick={() => move(i, i - 1)}
              className="pressable grid size-8 place-items-center rounded-xl bg-brand-50 text-brand-700 disabled:opacity-30"
            >
              <ChevronUp size={18} />
            </button>
            <button
              type="button"
              aria-label="Down"
              disabled={i === items.length - 1}
              onClick={() => move(i, i + 1)}
              className="pressable grid size-8 place-items-center rounded-xl bg-brand-50 text-brand-700 disabled:opacity-30"
            >
              <ChevronDown size={18} />
            </button>
          </div>
        </li>
      ))}
    </ol>
  )
}

export function FeedbackList({ items }: { items: FeedbackItem[] }) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-2">
      {items.map((f) => (
        <div key={f.key} className={clsx('rounded-2xl border-2 p-3', STATUS_STYLE[f.status].tone)}>
          <div className="flex items-start justify-between gap-2">
            <p className="text-sm font-extrabold">{f.label || f.key}</p>
            <StatusChip status={f.status} />
          </div>
          <p className="mt-1 text-sm leading-snug">{f.message}</p>
          {f.original && !f.teacher && (
            <p className="mt-1 text-[11px] font-semibold text-ink-soft">
              👩‍🏫 {t('gym.teacherWillReview')}
            </p>
          )}
          {f.teacher && (
            <p className="mt-1 text-[11px] font-semibold text-brand-700">
              👩‍🏫 {t('gym.teacherChanged')}
            </p>
          )}
        </div>
      ))}
    </div>
  )
}

export function DimensionBars({ scores }: { scores: Record<string, number> }) {
  const { t } = useTranslation()
  const keys = Object.keys(scores).sort((a, b) =>
    a === 'language' ? 1 : b === 'language' ? -1 : 0,
  )
  return (
    <div className="flex flex-col gap-2.5">
      {keys.map((d) => (
        <div key={d} className="flex items-center gap-3 text-sm">
          <span className={clsx('w-28 shrink-0 font-bold', d === 'language' && 'text-ink-soft')}>
            {t(`gym.dims.${d}`)}
          </span>
          <ProgressBar value={scores[d]} />
          <span className="w-9 shrink-0 text-right font-bold">{scores[d]}</span>
        </div>
      ))}
    </div>
  )
}

export function TimerPill({ left }: { left: number }) {
  return (
    <span
      className={clsx(
        'rounded-full px-3 py-1 text-sm font-extrabold tabular-nums',
        left <= 30 ? 'bg-rose-100 text-rose-600' : 'bg-brand-100 text-brand-700',
      )}
    >
      ⏱ {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
    </span>
  )
}
