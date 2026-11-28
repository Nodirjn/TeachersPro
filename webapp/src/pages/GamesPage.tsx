import { ChevronRight, Trophy } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { useSchool } from '@/api/hooks'
import { useCollections } from '@/collections/api'
import { PageHeader } from '@/components/layout'
import { CollectionTiles } from '@/pages/CollectionPages'
import { useCriticalList } from '@/critical/api'
import { useDebates } from '@/critical/debateApi'

/** Games: the two critical-thinking games and their leaderboard. */
export function GamesPage() {
  const { t } = useTranslation()
  const { has } = useSchool()
  const detective = useCriticalList()
  const debates = useDebates()
  const own = useCollections({ placement: 'games' })

  const cards = [
    {
      feature: 'detective' as const,
      to: '/critical',
      emoji: '🕵️',
      title: 'Think Like a Detective',
      text: t('games.detective'),
      stars: detective.data ? `${detective.data.total_stars}/${detective.data.max_stars}` : '…',
      tone: 'from-brand-500 to-brand-700',
    },
    {
      feature: 'debate' as const,
      to: '/debate',
      emoji: '🎤',
      title: 'Debate Club',
      text: t('games.debate'),
      stars: debates.data ? `${debates.data.total_stars}/${debates.data.max_stars}` : '…',
      tone: 'from-fuchsia-500 to-rose-500',
    },
  ].filter((card) => has(card.feature))

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t('home.tiles.games')} />
      <CollectionTiles placement="games" />
      {(has('gym') || cards.length > 0) && (
        <p className="text-center text-sm text-ink-soft">Critical Thinking</p>
      )}
      {!has('gym') && cards.length === 0 && !own.data?.length && (
        <div className="card p-6 text-center text-sm text-ink-soft">{t('errors.emptySection')}</div>
      )}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {has('gym') && (
          <Link
            to="/gym"
            className="card pressable relative flex flex-col gap-1 overflow-hidden bg-gradient-to-br from-emerald-500 to-teal-600 p-5 text-white"
          >
            <span className="absolute -right-2 -bottom-4 text-7xl opacity-25">🏋️</span>
            <p className="text-xl font-extrabold">Critical Thinking Gym</p>
            <p className="max-w-[80%] text-sm opacity-90">{t('games.gym')}</p>
          </Link>
        )}
        {cards.map((card) => (
          <Link
            key={card.to}
            to={card.to}
            className={`card pressable relative flex flex-col gap-1 overflow-hidden bg-gradient-to-br p-5 text-white ${card.tone}`}
          >
            <span className="absolute -right-2 -bottom-4 text-7xl opacity-25">{card.emoji}</span>
            <p className="text-xl font-extrabold">{card.title}</p>
            <p className="max-w-[80%] text-sm opacity-90">{card.text}</p>
            <span className="mt-2 self-start rounded-full bg-white/20 px-3 py-1 text-sm font-extrabold">
              ⭐ {card.stars}
            </span>
          </Link>
        ))}
      </div>
      {cards.length > 0 && (
        <Link to="/critical/leaderboard" className="card pressable flex items-center gap-3 p-4">
          <span className="grid size-11 place-items-center rounded-2xl bg-amber-100 text-amber-600">
            <Trophy size={22} />
          </span>
          <span className="flex-1 font-extrabold">{t('critical.leaderboard')}</span>
          <ChevronRight className="text-ink-soft" size={20} />
        </Link>
      )}
    </div>
  )
}
