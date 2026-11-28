import clsx from 'clsx'
import { Check, Lock, type LucideIcon } from 'lucide-react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

export function ProgressBar({ value, className }: { value: number; className?: string }) {
  return (
    <div className={clsx('h-2 w-full overflow-hidden rounded-full bg-brand-100', className)}>
      <div
        className="h-full rounded-full bg-gradient-to-r from-brand-400 to-brand-600 transition-[width] duration-500"
        style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
      />
    </div>
  )
}

export function ProgressRing({ value, size = 112 }: { value: number; size?: number }) {
  const stroke = 12
  const radius = (size - stroke) / 2
  const circumference = 2 * Math.PI * radius
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke="var(--color-brand-100)"
          strokeWidth={stroke}
          fill="none"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke="url(#ring)"
          strokeWidth={stroke}
          strokeLinecap="round"
          fill="none"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - value / 100)}
          className="transition-[stroke-dashoffset] duration-700"
        />
        <defs>
          <linearGradient id="ring" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="var(--color-brand-400)" />
            <stop offset="1" stopColor="var(--color-brand-700)" />
          </linearGradient>
        </defs>
      </svg>
      <span className="absolute inset-0 grid place-items-center text-2xl font-extrabold">
        {value}%
      </span>
    </div>
  )
}

/** Circular status badge used in unit and lesson lists. */
export function StatusBadge({
  completed,
  locked,
  percent,
}: {
  completed?: boolean
  locked?: boolean
  percent?: number
}) {
  if (locked)
    return (
      <span className="grid size-8 place-items-center rounded-full bg-brand-50 text-ink-soft">
        <Lock size={16} />
      </span>
    )
  if (completed)
    return (
      <span className="grid size-7 place-items-center rounded-full bg-success text-white">
        <Check size={16} strokeWidth={3} />
      </span>
    )
  if (percent !== undefined && percent > 0)
    return (
      <span className="grid size-7 place-items-center rounded-full border-[3px] border-brand-500 text-[10px] font-bold text-brand-600">
        {percent}
      </span>
    )
  return <span className="size-7 rounded-full border-2 border-brand-200" />
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T
  options: { value: NoInfer<T>; label: string }[]
  onChange(value: T): void
}) {
  return (
    <div className="flex rounded-full bg-brand-100/70 p-1">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => onChange(option.value)}
          className={clsx(
            'flex-1 rounded-full py-2 text-sm font-semibold transition-colors',
            value === option.value ? 'bg-brand-500 text-white shadow-card' : 'text-brand-700',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

export function Button({
  variant = 'primary',
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'soft' }) {
  return (
    <button
      type="button"
      {...props}
      className={clsx(
        'pressable flex w-full items-center justify-center gap-2 rounded-full px-5 py-3.5 font-semibold disabled:opacity-60',
        variant === 'primary'
          ? 'bg-gradient-to-r from-brand-500 to-brand-600 text-white shadow-card'
          : 'bg-brand-100 text-brand-700',
        className,
      )}
    />
  )
}

export function IconTile({ icon: Icon, tone }: { icon: LucideIcon; tone: string }) {
  return (
    <span className={clsx('grid size-11 shrink-0 place-items-center rounded-2xl', tone)}>
      <Icon size={22} strokeWidth={2.2} />
    </span>
  )
}

export function Spinner() {
  return (
    <div className="grid place-items-center py-16">
      <span className="size-9 animate-spin rounded-full border-4 border-brand-100 border-t-brand-500" />
    </div>
  )
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx('animate-pulse rounded-3xl bg-brand-100/70', className)} />
}

export function EmptyState({
  icon: Icon,
  title,
  text,
  action,
}: {
  icon: LucideIcon
  title: string
  text?: string
  action?: ReactNode
}) {
  return (
    <div className="card flex flex-col items-center gap-3 px-6 py-10 text-center">
      <IconTile icon={Icon} tone="bg-brand-100 text-brand-600" />
      <h3 className="text-lg font-bold">{title}</h3>
      {text && <p className="text-sm text-ink-soft">{text}</p>}
      {action}
    </div>
  )
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?(): void }) {
  const { t } = useTranslation()
  const detail = error instanceof Error ? error.message : ''
  const known = ['course_access_required', 'lesson_locked'].includes(detail)
  const offline = detail === 'timeout' || detail === 'network'
  const message = known
    ? t(`errors.${detail}`)
    : offline
      ? t('errors.timeout')
      : t('errors.generic')
  return (
    <div className="card flex flex-col items-center gap-3 px-6 py-10 text-center">
      <p className="font-semibold">{message}</p>
      {onRetry && !known && (
        <Button variant="soft" className="w-auto" onClick={onRetry}>
          {t('errors.retry')}
        </Button>
      )}
    </div>
  )
}
