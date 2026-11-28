import clsx from 'clsx'
import { Trophy } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { PageHeader } from '@/components/layout'
import { EmptyState, ErrorState, Segmented, Skeleton } from '@/components/ui'
import { useLeaderboard, type LeaderRow } from '@/critical/api'

const MEDALS = ['🥇', '🥈', '🥉']

function Row({ row }: { row: LeaderRow }) {
  const { t } = useTranslation()
  return (
    <li
      className={clsx(
        'flex items-center gap-3 px-4 py-3',
        row.me && 'rounded-2xl bg-brand-50 font-extrabold',
      )}
    >
      <span className="w-8 text-center text-lg font-extrabold">
        {MEDALS[row.rank - 1] ?? row.rank}
      </span>
      <span className="min-w-0 flex-1 truncate">
        {row.name}
        {row.me && <span className="ml-1 text-xs text-brand-600">({t('critical.you')})</span>}
      </span>
      <span className="text-sm">⭐ {row.stars}</span>
      <span className="w-14 text-right font-extrabold text-brand-700">{row.score}</span>
    </li>
  )
}

export function CriticalLeaderboardPage() {
  const { t } = useTranslation()
  const [mode, setMode] = useState<'detective' | 'debate'>('detective')
  const query = useLeaderboard(mode)
  const tabs = (
    <Segmented<'detective' | 'debate'>
      value={mode}
      onChange={setMode}
      options={[
        { value: 'detective', label: '🕵️ Detective' },
        { value: 'debate', label: '🎤 Debate Club' },
      ]}
    />
  )

  if (query.isPending)
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title={t('critical.leaderboard')} />
        {tabs}
        <Skeleton className="h-64" />
      </div>
    )
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const { rows, me } = query.data
  const meShown = rows.some((r) => r.me)

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t('critical.leaderboard')} />
      {tabs}
      {rows.length === 0 ? (
        <EmptyState
          icon={Trophy}
          title={t('critical.leaderboard')}
          text={t('critical.noLeaders')}
        />
      ) : (
        <ul className="card flex flex-col divide-y divide-line p-1.5">
          {rows.map((row) => (
            <Row key={row.rank} row={row} />
          ))}
        </ul>
      )}
      {me && !meShown && (
        <ul className="card p-1.5">
          <Row row={me} />
        </ul>
      )}
      <p className="px-1 text-center text-xs text-ink-soft">{t('critical.leaderNote')}</p>
    </div>
  )
}
