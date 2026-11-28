import clsx from 'clsx'
import { BookOpen, Check, Crown, Flame, Lock, Medal, Play } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { PageHeader } from '@/components/layout'
import { EmptyState, ErrorState, ProgressBar, Skeleton } from '@/components/ui'
import { ApiError } from '@/lib/api'
import { usePathState } from '@/wordpath/api'

/** Beginner 1000: the 100-day map, streak and topic badges. */
export function WordPathPage() {
  const { t } = useTranslation()
  const query = usePathState()

  if (query.isPending) return <Skeleton className="h-96" />
  if (query.error) {
    if (query.error instanceof ApiError && query.error.status === 404) {
      return <EmptyState icon={BookOpen} title="Beginner 1000" text={t('vocab.notLoaded')} />
    }
    return <ErrorState error={query.error} onRetry={query.refetch} />
  }
  const s = query.data
  const done = new Map(s.completed.map((d) => [d.day, d]))
  const percent = s.total_words ? Math.round((100 * s.learned) / s.total_words) : 0
  const topicsDone = s.topics.filter((tp) => tp.learned >= tp.total).length

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={s.title} />
      <p className="-mt-3 text-center text-sm text-ink-soft">{t('path.subtitle')}</p>

      <div className="card flex flex-col gap-3 bg-gradient-to-br from-brand-50 to-white p-5">
        <div className="flex items-end justify-between">
          <div>
            <p className="text-xs font-bold text-ink-soft">{t('path.learned')}</p>
            <p className="text-3xl font-extrabold text-brand-700">
              {s.learned}
              <span className="text-lg text-ink-soft"> / {s.total_words}</span>
            </p>
          </div>
          <div
            className={clsx(
              'flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-extrabold',
              s.streak ? 'bg-orange-100 text-orange-600' : 'bg-line/60 text-ink-soft',
            )}
          >
            <Flame size={18} fill={s.streak ? 'currentColor' : 'none'} />
            {t('path.streak', { count: s.streak })}
          </div>
        </div>
        <ProgressBar value={percent} />
        <p className="text-xs text-ink-soft">
          {t('path.topicsDone', { done: topicsDone, total: s.topics.length })}
          {s.premium && (
            <span className="ml-2 inline-flex items-center gap-1 font-bold text-amber-600">
              <Crown size={12} /> Premium
            </span>
          )}
        </p>
      </div>

      {s.finished ? (
        <div className="card p-5 text-center font-extrabold">🎉 {t('path.allDone')}</div>
      ) : s.can_start_new ? (
        <Link
          to={`/words/day/${s.current_day}`}
          className="card pressable flex items-center gap-4 bg-gradient-to-r from-brand-500 to-brand-600 p-4 text-white"
        >
          <span className="grid size-12 place-items-center rounded-full bg-white/20">
            <Play size={22} fill="currentColor" className="ml-0.5" />
          </span>
          <div className="flex-1">
            <p className="text-xs font-semibold opacity-80">{t('path.today')}</p>
            <p className="text-lg font-extrabold">{t('path.day', { n: s.current_day })}</p>
          </div>
          <span className="text-sm font-bold opacity-90">
            {t('vocab.words', { count: s.words_per_day })}
          </span>
        </Link>
      ) : (
        <div className="card flex items-center gap-3 p-4">
          <span className="text-2xl">🌙</span>
          <div className="flex-1">
            <p className="font-extrabold">{t('path.comeBack')}</p>
            <p className="text-xs text-ink-soft">{t('path.comeBackText', { n: s.current_day })}</p>
          </div>
        </div>
      )}

      <h2 className="mt-1 px-1 text-lg font-extrabold">{t('path.days')}</h2>
      <div className="grid grid-cols-5 gap-2">
        {Array.from({ length: s.total_days }, (_, i) => i + 1).map((day) => {
          const finished = done.get(day)
          const open = Boolean(finished) || (day === s.current_day && s.can_start_new)
          const content = (
            <>
              <span className="text-sm font-extrabold">{day}</span>
              {finished ? (
                <Check size={14} className="text-success" />
              ) : open ? (
                <Play size={12} className="text-brand-600" fill="currentColor" />
              ) : (
                <Lock size={12} className="text-ink-soft/60" />
              )}
            </>
          )
          const cls = clsx(
            'flex aspect-square flex-col items-center justify-center gap-0.5 rounded-2xl border-2',
            finished && 'border-emerald-200 bg-emerald-50',
            !finished && open && 'border-brand-400 bg-brand-50',
            !open && 'border-line bg-surface opacity-60',
          )
          return open ? (
            <Link key={day} to={`/words/day/${day}`} className={clsx(cls, 'pressable')}>
              {content}
            </Link>
          ) : (
            <div key={day} className={cls}>
              {content}
            </div>
          )
        })}
      </div>

      <h2 className="mt-1 px-1 text-lg font-extrabold">{t('path.topics')}</h2>
      <div className="flex flex-col gap-2">
        {s.topics.map((tp) => {
          const complete = tp.learned >= tp.total
          return (
            <div key={tp.name} className="card flex items-center gap-3 p-3.5">
              <Medal
                size={22}
                className={complete ? 'text-amber-500' : 'text-ink-soft/40'}
                fill={complete ? 'currentColor' : 'none'}
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold">{tp.name}</p>
                <ProgressBar value={(100 * tp.learned) / tp.total} />
              </div>
              <span className="w-14 shrink-0 text-right text-xs font-bold">
                {tp.learned}/{tp.total}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
