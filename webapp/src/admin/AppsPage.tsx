import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import {
  BarChart3,
  BookOpen,
  CalendarCheck,
  ChevronRight,
  Crown,
  FileText,
  FolderOpen,
  Gamepad2,
  Headphones,
  Layers,
  Mic,
  PenLine,
  PlaySquare,
  Target,
  Trophy,
  type LucideIcon,
} from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'

import { api } from '@/lib/api'

import { useAdminT } from './i18n'
import { PageTitle } from './OverviewPage'
import { APP_PAGES } from './appPages'
import { useCollections, usePracticeSets, useProfile } from './saasApi'
import { useSchoolId } from './useSchoolId'

interface Tile {
  key: string
  icon: LucideIcon
  tone: string
  to: string
  module: string
}

/** The same tiles, colours and order as the student's home screen. */
const APPS: Tile[] = [
  {
    key: 'courses',
    icon: PlaySquare,
    tone: 'from-violet-400 to-brand-600',
    to: 'courses',
    module: 'courses',
  },
  {
    key: 'extra_practice',
    icon: Target,
    tone: 'from-pink-400 to-rose-500',
    to: 'extra',
    module: 'extra_practice',
  },
  {
    key: 'daily_task',
    icon: CalendarCheck,
    tone: 'from-amber-300 to-orange-500',
    to: 'speaking',
    module: 'daily_task',
  },
  {
    key: 'marathons',
    icon: Trophy,
    tone: 'from-yellow-300 to-amber-500',
    to: 'marathons',
    module: 'marathons',
  },
  {
    key: 'games',
    icon: Gamepad2,
    tone: 'from-sky-400 to-blue-600',
    to: 'sections',
    module: 'games',
  },
  {
    key: 'progress',
    icon: BarChart3,
    tone: 'from-emerald-300 to-green-600',
    to: 'gradebook',
    module: 'progress',
  },
  {
    key: 'leaderboard',
    icon: Crown,
    tone: 'from-fuchsia-400 to-purple-600',
    to: 'leaderboard',
    module: 'leaderboard',
  },
  {
    key: 'resources',
    icon: FolderOpen,
    tone: 'from-sky-300 to-blue-500',
    to: 'resources',
    module: 'resources',
  },
]

function Grid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">{children}</div>
}

/** “Bo‘limlar”: the teacher sees the app the way students do and opens each part to fill it. */
export function AppsPage() {
  const { t } = useAdminT()
  const schoolId = useSchoolId()
  const profile = useProfile(schoolId)
  const modules = profile.data?.modules ?? {}
  return (
    <div className="flex max-w-5xl flex-col gap-4">
      <PageTitle title={t('apps.title')} sub={t('apps.sub')} />
      <Grid>
        {APPS.map(({ key, icon: Icon, tone, to, module }) => {
          const off = modules[module] === false
          return (
            <Link
              key={key}
              to={`/admin/s/${schoolId}/${to}`}
              className={clsx(
                'card pressable flex flex-col items-center gap-3 px-3 py-6 text-center',
                off && 'opacity-55',
              )}
            >
              <span
                className={clsx(
                  'grid size-14 place-items-center rounded-2xl bg-gradient-to-br text-white shadow-card',
                  tone,
                )}
              >
                <Icon size={28} strokeWidth={2.2} />
              </span>
              <span className="font-extrabold">{t(`apps.tiles.${key}.title`)}</span>
              <span className="text-xs text-ink-soft">{t(`apps.tiles.${key}.text`)}</span>
              {off && (
                <span className="rounded-full bg-line px-2.5 py-0.5 text-[11px] font-bold">
                  {t('apps.off')}
                </span>
              )}
            </Link>
          )
        })}
      </Grid>
      <Link
        to={`/admin/s/${schoolId}/profile`}
        className="self-start text-sm font-bold text-brand-600"
      >
        {t('apps.toggle')} →
      </Link>
    </div>
  )
}

interface Skill {
  key: 'vocabulary' | 'grammar' | 'reading' | 'listening' | 'speaking' | 'writing'
  icon: LucideIcon
  tone: string
  bg: string
  to: string | null
}

const SKILLS: Skill[] = [
  {
    key: 'vocabulary',
    icon: BookOpen,
    tone: 'bg-brand-100 text-brand-600',
    bg: 'from-brand-50',
    to: 'vocabulary',
  },
  {
    key: 'grammar',
    icon: Layers,
    tone: 'bg-violet-100 text-violet-600',
    bg: 'from-violet-50',
    to: 'practice',
  },
  {
    key: 'reading',
    icon: FileText,
    tone: 'bg-sky-100 text-sky-600',
    bg: 'from-sky-50',
    to: 'reading',
  },
  {
    key: 'listening',
    icon: Headphones,
    tone: 'bg-pink-100 text-pink-600',
    bg: 'from-pink-50',
    to: null,
  },
  {
    key: 'speaking',
    icon: Mic,
    tone: 'bg-emerald-100 text-emerald-600',
    bg: 'from-emerald-50',
    to: 'speaking',
  },
  {
    key: 'writing',
    icon: PenLine,
    tone: 'bg-amber-100 text-amber-600',
    bg: 'from-amber-50',
    to: null,
  },
]

/** Extra Practice opens into the six skills, like the student's Extra Practice screen. */
export function ExtraPracticeAdminPage() {
  const { t } = useAdminT()
  const schoolId = useSchoolId()
  const books = useQuery({
    queryKey: ['admin', 'reading', schoolId, 'materials'],
    queryFn: () =>
      api<{ id: number; active: boolean }[]>(`/admin/schools/${schoolId}/reading/materials`),
  })
  const sets = usePracticeSets(schoolId)
  const words = useCollections(schoolId)
  const count: Partial<Record<Skill['key'], string>> = {
    vocabulary: words.data
      ? t('apps.count.sections', {
          count: words.data.filter((c) => c.kind === 'word_units' || c.kind === 'word_path').length,
        })
      : '',
    grammar: sets.data ? t('apps.count.sets', { count: sets.data.length }) : '',
    reading: books.data
      ? t('apps.count.books', { count: books.data.filter((b) => b.active).length })
      : '',
    speaking: t('apps.count.daily'),
  }
  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <PageTitle title={t('apps.tiles.extra_practice.title')} sub={t('apps.extraSub')} />
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
        {SKILLS.map(({ key, icon: Icon, tone, bg, to }) => {
          const body = (
            <>
              <span className={clsx('grid size-14 place-items-center rounded-2xl', tone)}>
                <Icon size={26} strokeWidth={2.2} />
              </span>
              <span className="text-lg font-extrabold">{t(`apps.skills.${key}.title`)}</span>
              <span className="text-xs text-ink-soft">{t(`apps.skills.${key}.text`)}</span>
              {to ? (
                count[key] && (
                  <span className="rounded-full bg-brand-500 px-3 py-0.5 text-[11px] font-semibold text-white">
                    {count[key]}
                  </span>
                )
              ) : (
                <span className="text-xs font-semibold text-ink-soft">{t('apps.soon')}</span>
              )}
            </>
          )
          const cls = clsx(
            'card flex flex-col items-center gap-2 bg-gradient-to-b to-white px-4 py-6 text-center',
            bg,
          )
          return to ? (
            <Link key={key} to={`/admin/s/${schoolId}/${to}`} className={clsx(cls, 'pressable')}>
              {body}
            </Link>
          ) : (
            <div key={key} className={clsx(cls, 'opacity-70')}>
              {body}
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** “Bo‘limlar › Extra Practice › Reading” above a section's page. */
export function Crumbs() {
  const { t } = useAdminT()
  const schoolId = useSchoolId()
  const { pathname } = useLocation()
  const page = pathname.split('/')[4] ?? ''
  if (!(page in APP_PAGES)) return null
  const app = APP_PAGES[page]
  const base = `/admin/s/${schoolId}`
  const skill: Record<string, string> = {
    practice: 'grammar',
    reading: 'reading',
    sections: 'vocabulary',
    vocabulary: 'vocabulary',
  }
  return (
    <nav className="mb-3 flex flex-wrap items-center gap-1 text-sm font-bold text-ink-soft">
      <Link to={`${base}/apps`} className="text-brand-600">
        {t('apps.title')}
      </Link>
      <ChevronRight size={14} />
      {page === 'extra' || !(page in skill) ? (
        <span>{t(`apps.tiles.${app}.title`)}</span>
      ) : (
        <>
          <Link to={`${base}/extra`} className="text-brand-600">
            {t('apps.tiles.extra_practice.title')}
          </Link>
          <ChevronRight size={14} />
          <span>{t(`apps.skills.${skill[page]}.title`)}</span>
        </>
      )}
    </nav>
  )
}
