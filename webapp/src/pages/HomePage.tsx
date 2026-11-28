import clsx from 'clsx'
import {
  BarChart3,
  Bell,
  CalendarCheck,
  Crown,
  FolderOpen,
  Gamepad2,
  Play,
  PlaySquare,
  Target,
  Trophy,
  User as UserIcon,
  type LucideIcon,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { useBrand, useMyCourses, useSchool, type SectionKey } from '@/api/hooks'
import type { CourseCard } from '@/api/types'
import { FullscreenButton } from '@/components/FullscreenButton'
import { useAuth } from '@/auth/AuthProvider'
import { CourseCover } from '@/components/CourseCover'
import { SchoolLogo } from '@/components/SchoolLogo'
import { Button, ProgressBar, Skeleton } from '@/components/ui'

const TILES: { key: string; to: string; icon: LucideIcon; tone: string; section: SectionKey }[] = [
  {
    key: 'myCourse',
    to: '/courses',
    icon: PlaySquare,
    tone: 'from-violet-400 to-brand-600',
    section: 'courses',
  },
  {
    key: 'extraPractice',
    to: '/practice',
    icon: Target,
    tone: 'from-pink-400 to-rose-500',
    section: 'extra_practice',
  },
  {
    key: 'dailyTask',
    to: '/daily-task',
    icon: CalendarCheck,
    tone: 'from-amber-300 to-orange-500',
    section: 'daily_task',
  },
  {
    key: 'marathons',
    to: '/marathons',
    icon: Trophy,
    tone: 'from-yellow-300 to-amber-500',
    section: 'marathons',
  },
  {
    key: 'games',
    to: '/games',
    icon: Gamepad2,
    tone: 'from-sky-400 to-blue-600',
    section: 'games',
  },
  {
    key: 'myProgress',
    to: '/progress',
    icon: BarChart3,
    tone: 'from-emerald-300 to-green-600',
    section: 'progress',
  },
  {
    key: 'leaderboard',
    to: '/leaderboard',
    icon: Crown,
    tone: 'from-fuchsia-400 to-purple-600',
    section: 'leaderboard',
  },
  {
    key: 'resources',
    to: '/resources',
    icon: FolderOpen,
    tone: 'from-sky-300 to-blue-500',
    section: 'resources',
  },
]

function pickCurrentCourse(courses: CourseCard[]): CourseCard | undefined {
  return (
    courses.find((c) => c.access_state === 'enrolled' && c.percent < 100) ??
    courses.find((c) => c.percent < 100) ??
    courses[0]
  )
}

function ContinueCard({ course }: { course: CourseCard }) {
  const { t } = useTranslation()
  const target = course.next_lesson_id
    ? `/lessons/${course.next_lesson_id}`
    : `/course/${course.slug}`
  const month = course.enrollment?.month_total
    ? t('course.monthOf', {
        current: course.enrollment.month_current,
        total: course.enrollment.month_total,
      })
    : t('course.progressLabel', {
        completed: course.completed_lessons,
        total: course.total_lessons,
      })
  return (
    <Link
      to={target}
      className="card pressable relative flex items-center gap-4 overflow-hidden p-5"
    >
      <span className="grid size-14 shrink-0 place-items-center rounded-full bg-gradient-to-br from-brand-400 to-brand-600 text-white shadow-card">
        <Play size={24} fill="currentColor" className="ml-1" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-brand-600">{t('home.continue')}</p>
        <h2 className="truncate text-xl font-extrabold">{course.title}</h2>
        <p className="mb-2 text-sm text-ink-soft">{month}</p>
        <div className="flex items-center gap-3">
          <ProgressBar value={course.percent} />
          <span className="text-sm font-bold">{course.percent}%</span>
        </div>
      </div>
      <CourseCover src={course.cover_url} title={course.title} className="h-24 w-[72px] rotate-3" />
    </Link>
  )
}

export function HomePage() {
  const { t } = useTranslation()
  const { user } = useAuth()
  const { data: courses, isPending } = useMyCourses()
  const current = courses ? pickCurrentCourse(courses) : undefined
  const brand = useBrand()
  const { on } = useSchool()

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center gap-3">
        <Link
          to="/more"
          className="card grid size-11 place-items-center overflow-hidden rounded-full"
        >
          {user.photo_url ? (
            <img src={user.photo_url} alt="" className="size-full object-cover" />
          ) : (
            <UserIcon size={20} />
          )}
        </Link>
        <div className="flex flex-1 items-center justify-center gap-2">
          <SchoolLogo src={brand.logo} />
          <div className="min-w-0 leading-tight">
            <p className="truncate font-extrabold text-brand-700">{brand.title}</p>
            {brand.tagline && <p className="truncate text-[11px] text-ink-soft">{brand.tagline}</p>}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <FullscreenButton className="card size-11 bg-surface text-ink" />
          <button
            type="button"
            className="card relative grid size-11 place-items-center rounded-full"
            aria-label="Notifications"
          >
            <Bell size={20} />
          </button>
        </div>
      </header>

      <div>
        <h1 className="text-2xl font-extrabold">
          {t('home.hello', { name: user.first_name || '' })} 👋
        </h1>
        <p className="text-ink-soft">{t('home.subtitle')}</p>
      </div>

      {isPending ? (
        <Skeleton className="h-36" />
      ) : current ? (
        <ContinueCard course={current} />
      ) : (
        <div className="card flex flex-col gap-3 p-5">
          <h2 className="text-lg font-extrabold">{t('home.noCourseTitle')}</h2>
          <p className="text-sm text-ink-soft">{t('home.noCourseText')}</p>
          <Link to="/courses">
            <Button>{t('home.explore')}</Button>
          </Link>
        </div>
      )}

      <section className="grid grid-cols-4 gap-2.5 md:grid-cols-8">
        {TILES.filter((tile) => on(tile.section)).map(({ key, to, icon: Icon, tone }) => (
          <Link
            key={key}
            to={to}
            className="card pressable flex aspect-[0.85] flex-col items-center justify-center gap-2 rounded-2xl px-1 text-center"
          >
            <span
              className={clsx(
                'grid size-11 place-items-center rounded-2xl bg-gradient-to-br text-white shadow-card',
                tone,
              )}
            >
              <Icon size={22} strokeWidth={2.2} />
            </span>
            <span className="text-[11px] leading-tight font-bold">{t(`home.tiles.${key}`)}</span>
          </Link>
        ))}
      </section>
    </div>
  )
}
