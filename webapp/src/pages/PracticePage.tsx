import clsx from 'clsx'
import { ChevronRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { useSchool } from '@/api/hooks'
import type { Skill } from '@/api/types'
import { ACTIVITY_STYLE } from '@/components/activityStyle'
import { PageHeader } from '@/components/layout'
import { IconTile } from '@/components/ui'
import { CollectionTiles } from '@/pages/CollectionPages'
import { PracticeSetList } from '@/pages/SectionPages'

const SKILLS: { skill: Skill; bg: string }[] = [
  { skill: 'vocabulary', bg: 'from-brand-50' },
  { skill: 'grammar', bg: 'from-violet-50' },
  { skill: 'reading', bg: 'from-sky-50' },
  { skill: 'listening', bg: 'from-pink-50' },
  { skill: 'speaking', bg: 'from-emerald-50' },
  { skill: 'writing', bg: 'from-amber-50' },
]

/** Extra Practice: the six skills (like Laylo) for every school, filled by its teacher. */
export function PracticePage() {
  const { t } = useTranslation()
  const { school, on } = useSchool()
  const main = Boolean(school?.is_default)
  const f = school?.features
  // Where each skill opens and what the badge says; undefined = "coming soon".
  const ready: Partial<Record<Skill, { to: string; label: string }>> = {}
  if (main) ready.vocabulary = { to: '/practice/vocabulary', label: t('practice.vocabReady') }
  else if (f?.word_sections)
    ready.vocabulary = {
      to: '/practice/vocabulary',
      label: t('practice.sections', { count: f.word_sections }),
    }
  if (main && f?.grammar) ready.grammar = { to: '/grammar', label: t('grammar.ready') }
  else if (f?.practice_sets)
    ready.grammar = { to: '/practice/sets', label: t('practice.sets', { count: f.practice_sets }) }
  if (on('reading') && (main || f?.reading_books))
    ready.reading = {
      to: '/reading',
      label: main ? t('practice.readingReady') : t('practice.books', { count: f?.reading_books }),
    }
  if (on('daily_task')) ready.speaking = { to: '/daily-task', label: t('home.tiles.dailyTask') }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t('home.tiles.extraPractice')} back={false} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        {SKILLS.map(({ skill, bg }) => {
          const style = ACTIVITY_STYLE[skill]
          const go = ready[skill]
          return (
            <Link
              key={skill}
              to={go?.to ?? `/soon/practice-${skill}`}
              className={clsx(
                'card pressable flex flex-col items-center gap-2 bg-gradient-to-b to-white px-3 py-5 text-center',
                bg,
              )}
            >
              <IconTile icon={style.icon} tone={style.tone} />
              <span className="font-extrabold">{t(`skills.${skill}`)}</span>
              <span
                className={clsx(
                  'rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
                  go ? 'bg-brand-500 text-white' : 'text-ink-soft',
                )}
              >
                {go ? go.label : t('soon.title')}
              </span>
            </Link>
          )
        })}
      </div>
      {main && (
        <Link to="/verbs" className="card pressable flex items-center gap-3 p-4">
          <span className="grid size-11 place-items-center rounded-2xl bg-violet-100 text-2xl">
            🔤
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-extrabold">Irregular Verbs</span>
            <span className="block text-xs text-ink-soft">
              107 ta noto'g'ri fe'l · flashcards · mashqlar
            </span>
          </span>
          <ChevronRight className="text-ink-soft" size={20} />
        </Link>
      )}
      {/* Sections the teacher built (word paths, forms tables, outside activities). */}
      <CollectionTiles placement="practice" />
    </div>
  )
}

/** Vocabulary of a school that builds its own word sections. */
export function PracticeWordsPage() {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t('skills.vocabulary')} />
      <CollectionTiles placement="practice" />
    </div>
  )
}

/** The teacher's question sets (grammar and other skills), grouped by unit. */
export function PracticeSetsPage() {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t('skills.grammar')} />
      <PracticeSetList />
    </div>
  )
}
