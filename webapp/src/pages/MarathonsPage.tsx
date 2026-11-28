import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { useSchool } from '@/api/hooks'
import { PageHeader } from '@/components/layout'
import { Skeleton } from '@/components/ui'
import { api } from '@/lib/api'

interface Row {
  rank: number
  name: string
  wins: number
  robot_wins: number
  battles: number
  points: number
  me: boolean
}

const MEDALS = ['🥇', '🥈', '🥉']

/** Marathons: live Battle duels and the Battle leaderboard. */
export function MarathonsPage() {
  const { t } = useTranslation()
  const stats = useQuery({
    queryKey: ['battle', 'stats'],
    queryFn: () => api<{ online: number; me: Row | null; rows: Row[] }>('/battle/stats'),
    refetchInterval: 15_000,
  })
  const me = stats.data?.me
  const { has } = useSchool()

  if (!has('battle'))
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title={t('home.tiles.marathons')} />
        <div className="card p-6 text-center text-sm text-ink-soft">{t('errors.emptySection')}</div>
      </div>
    )

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t('home.tiles.marathons')} />

      <Link
        to="/battle"
        className="card pressable relative flex flex-col gap-1 overflow-hidden bg-gradient-to-br from-orange-500 to-rose-600 p-5 text-white"
      >
        <span className="absolute -right-3 -bottom-5 text-8xl opacity-25">⚔️</span>
        <p className="text-2xl font-extrabold">Battle</p>
        <p className="max-w-[80%] text-sm opacity-90">{t('battle.card')}</p>
        <div className="mt-3 flex flex-wrap gap-2 text-sm font-bold">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1">
            <span className="size-2 rounded-full bg-emerald-300" />
            {t('battle.online', { count: stats.data?.online ?? 0 })}
          </span>
          {me && (
            <span className="rounded-full bg-white/20 px-3 py-1">
              🏆 {me.wins + me.robot_wins} · {me.points}
            </span>
          )}
        </div>
        <span className="mt-3 self-start rounded-full bg-white px-5 py-2 font-extrabold text-rose-600">
          ⚔️ {t('battle.play')}
        </span>
      </Link>

      <h2 className="mt-1 px-1 text-lg font-extrabold">{t('battle.leaderboard')}</h2>
      {stats.isPending ? (
        <Skeleton className="h-48" />
      ) : !stats.data?.rows.length ? (
        <div className="card p-6 text-center text-sm text-ink-soft">{t('battle.noLeaders')}</div>
      ) : (
        <ul className="card flex flex-col divide-y divide-line p-1.5">
          {[...stats.data.rows, ...(me && !stats.data.rows.some((r) => r.me) ? [me] : [])].map(
            (row) => (
              <li
                key={row.rank}
                className={clsx(
                  'flex items-center gap-3 px-3 py-3',
                  row.me && 'rounded-2xl bg-brand-50',
                )}
              >
                <span className="w-8 text-center text-lg font-extrabold">
                  {MEDALS[row.rank - 1] ?? row.rank}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold">
                    {row.name}
                    {row.me && (
                      <span className="ml-1 text-xs text-brand-600">({t('critical.you')})</span>
                    )}
                  </span>
                  <span className="text-xs text-ink-soft">
                    {t('battle.rowText', {
                      wins: row.wins,
                      robot: row.robot_wins,
                      battles: row.battles,
                    })}
                  </span>
                </span>
                <span className="font-extrabold text-brand-700">{row.points}</span>
              </li>
            ),
          )}
        </ul>
      )}
      <p className="px-2 text-center text-xs text-ink-soft">{t('battle.leaderNote')}</p>
    </div>
  )
}
