import { BookOpen, ChevronRight, Sprout } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { useSchool } from '@/api/hooks'
import { useCollections } from '@/collections/api'
import { PageHeader } from '@/components/layout'
import { IconTile } from '@/components/ui'

const SECTIONS: {
  to: string
  key: string
  feature: 'beginner1000' | 'enterprise3'
  icon: LucideIcon
  tone: string
}[] = [
  {
    to: '/words',
    key: 'beginner',
    feature: 'beginner1000',
    icon: Sprout,
    tone: 'bg-emerald-100 text-emerald-600',
  },
  {
    to: '/games/enterprise3',
    key: 'enterprise',
    feature: 'enterprise3',
    icon: BookOpen,
    tone: 'bg-sky-100 text-sky-600',
  },
]

/** Extra Practice → Vocabulary: Beginner 1000 and the Enterprise 3 word games. */
export function VocabularyHubPage() {
  const { t } = useTranslation()
  const { has, school } = useSchool()
  // Built-in decks belong to the main school; every school adds its own vocabulary types.
  const sections = SECTIONS.filter((s) => school?.is_default && has(s.feature))
  const own = useCollections({})
  const types = (own.data ?? []).filter(
    (c) => (c.kind === 'word_path' || c.kind === 'word_units') && c.placement !== 'course',
  )
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t('skills.vocabulary')} />
      {sections.length === 0 && !types.length && !own.isPending && (
        <div className="card p-6 text-center text-sm text-ink-soft">{t('errors.emptySection')}</div>
      )}
      {sections.map(({ to, key, icon, tone }) => (
        <Link key={key} to={to} className="card pressable flex items-center gap-4 p-4">
          <IconTile icon={icon} tone={tone} />
          <div className="min-w-0 flex-1">
            <p className="font-extrabold">{t(`hub.${key}.title`)}</p>
            <p className="text-xs text-ink-soft">{t(`hub.${key}.text`)}</p>
          </div>
          <ChevronRight className="text-ink-soft" size={20} />
        </Link>
      ))}
      {types.map((c) => (
        <Link key={c.id} to={`/c/${c.id}`} className="card pressable flex items-center gap-4 p-4">
          <span
            className="grid size-11 shrink-0 place-items-center rounded-2xl text-2xl"
            style={{ background: `${c.color}22` }}
          >
            {c.icon}
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-extrabold">{c.title}</p>
            <p className="text-xs text-ink-soft">
              {c.subtitle ||
                (c.kind === 'word_path'
                  ? t('collections.pathLine', { per: c.per_day, days: c.groups })
                  : t('collections.unitsLine', { count: c.groups }))}
            </p>
          </div>
          <ChevronRight className="text-ink-soft" size={20} />
        </Link>
      ))}
    </div>
  )
}
