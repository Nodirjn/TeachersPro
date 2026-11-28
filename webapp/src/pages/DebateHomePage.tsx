import clsx from 'clsx'
import { Lock } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { PageHeader } from '@/components/layout'
import { ErrorState, Skeleton } from '@/components/ui'
import { useDebates } from '@/critical/debateApi'
import { Stars } from '@/pages/CriticalHomePage'

/** Debate Club: ten motions, opened one after another. */
export function DebateHomePage() {
  const { t } = useTranslation()
  const query = useDebates()

  if (query.isPending) return <Skeleton className="h-96" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const data = query.data

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Debate Club" />
      <div className="card relative overflow-hidden bg-gradient-to-br from-fuchsia-500 to-rose-500 p-5 text-white">
        <span className="absolute -top-3 -right-2 text-7xl opacity-20">🎤</span>
        <p className="text-xs font-bold tracking-wide uppercase opacity-80">
          {t('debate.subtitle')}
        </p>
        <div className="mt-4 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-2xl bg-white/15 py-2">
            <p className="text-lg font-extrabold">
              ⭐ {data.total_stars}/{data.max_stars}
            </p>
            <p className="text-[11px] opacity-80">{t('critical.stars')}</p>
          </div>
          <div className="rounded-2xl bg-white/15 py-2">
            <p className="text-lg font-extrabold">{data.total_score}</p>
            <p className="text-[11px] opacity-80">{t('critical.points')}</p>
          </div>
          <div className="rounded-2xl bg-white/15 py-2">
            <p className="text-lg font-extrabold">
              {data.solved}/{data.debates.length}
            </p>
            <p className="text-[11px] opacity-80">{t('critical.solved')}</p>
          </div>
        </div>
      </div>

      <p className="px-1 text-sm text-ink-soft">{t('debate.howTo')}</p>

      <div className="flex flex-col gap-2.5">
        {data.debates.map((d) => {
          const body = (
            <>
              <span
                className={clsx(
                  'grid size-12 shrink-0 place-items-center rounded-2xl text-2xl',
                  d.unlocked ? 'bg-fuchsia-100' : 'bg-line/60',
                )}
              >
                {d.unlocked ? d.emoji : <Lock size={20} className="text-ink-soft" />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-ink-soft">
                  {t('debate.number', { n: d.id })} · {d.title}
                </p>
                <p className="line-clamp-2 text-sm leading-snug font-extrabold">“{d.motion}”</p>
                {d.best && (
                  <p className="text-xs text-ink-soft">
                    {d.best.score}/{data.max_score} {t('critical.points')}
                  </p>
                )}
              </div>
              {d.best && <Stars count={d.best.stars} size="text-sm" />}
            </>
          )
          return d.unlocked ? (
            <Link
              key={d.id}
              to={`/debate/${d.id}`}
              className="card pressable flex items-center gap-3 p-3.5"
            >
              {body}
            </Link>
          ) : (
            <div key={d.id} className="card flex items-center gap-3 p-3.5 opacity-60">
              {body}
            </div>
          )
        })}
      </div>
    </div>
  )
}
