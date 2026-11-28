import clsx from 'clsx'
import { ChevronRight, Lock, Trophy } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { PageHeader } from '@/components/layout'
import { ErrorState, Skeleton } from '@/components/ui'
import { useCriticalList } from '@/critical/api'

export function Stars({ count, size = 'text-base' }: { count: number; size?: string }) {
  return (
    <span className={clsx('tracking-tight', size)} aria-label={`${count} / 3`}>
      {[0, 1, 2].map((i) => (
        <span key={i} className={i < count ? '' : 'opacity-25 grayscale'}>
          ⭐
        </span>
      ))}
    </span>
  )
}

/** "Think Like a Detective": the 9 cases, one after another. */
export function CriticalHomePage() {
  const { t } = useTranslation()
  const query = useCriticalList()

  if (query.isPending) return <Skeleton className="h-96" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const data = query.data

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t('critical.title')} />

      <div className="card relative overflow-hidden bg-gradient-to-br from-brand-500 to-brand-700 p-5 text-white">
        <span className="absolute -top-3 -right-2 text-7xl opacity-20">🕵️</span>
        <p className="text-xs font-bold tracking-wide uppercase opacity-80">
          {t('critical.subtitle')}
        </p>
        <p className="mt-1 text-2xl font-extrabold">Think Like a Detective</p>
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
              {data.solved}/{data.games.length}
            </p>
            <p className="text-[11px] opacity-80">{t('critical.solved')}</p>
          </div>
        </div>
        {data.badge && (
          <p className="mt-3 rounded-2xl bg-white/20 px-3 py-2 text-center text-sm font-extrabold">
            🕵️ Master Detective
          </p>
        )}
      </div>

      <Link to="/critical/leaderboard" className="card pressable flex items-center gap-3 p-4">
        <span className="grid size-11 place-items-center rounded-2xl bg-amber-100 text-amber-600">
          <Trophy size={22} />
        </span>
        <span className="flex-1 font-extrabold">{t('critical.leaderboard')}</span>
        <ChevronRight className="text-ink-soft" size={20} />
      </Link>

      <p className="px-1 text-sm text-ink-soft">{t('critical.howTo')}</p>

      <div className="flex flex-col gap-2.5">
        {data.games.map((game) => {
          const body = (
            <>
              <span
                className={clsx(
                  'grid size-12 shrink-0 place-items-center rounded-2xl text-2xl',
                  game.unlocked ? 'bg-brand-100' : 'bg-line/60 grayscale',
                )}
              >
                {game.unlocked ? game.emoji : <Lock size={20} className="text-ink-soft" />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-ink-soft">
                  {t('critical.case', { n: game.id })}
                </p>
                <p className="truncate font-extrabold">{game.title}</p>
                {game.best ? (
                  <p className="text-xs text-ink-soft">
                    {game.best.correct}/{game.questions.length} · {game.best.score}{' '}
                    {t('critical.points')}
                  </p>
                ) : (
                  <p className="text-xs text-ink-soft">
                    {game.unlocked ? t('critical.notPlayed') : t('critical.locked')}
                  </p>
                )}
              </div>
              {game.best ? <Stars count={game.best.stars} size="text-sm" /> : null}
            </>
          )
          return game.unlocked ? (
            <Link
              key={game.id}
              to={`/critical/${game.id}`}
              className="card pressable flex items-center gap-3 p-3.5"
            >
              {body}
            </Link>
          ) : (
            <div key={game.id} className="card flex items-center gap-3 p-3.5 opacity-60">
              {body}
            </div>
          )
        })}
      </div>
    </div>
  )
}
