import { ChevronRight, Lock, Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { useCatalog } from '@/api/hooks'
import type { CourseCard } from '@/api/types'
import { CourseCover } from '@/components/CourseCover'
import { PageHeader } from '@/components/layout'
import { ErrorState, ProgressBar, Skeleton } from '@/components/ui'

const HAS_ACCESS = new Set(['enrolled', 'admin'])

function CourseRow({ course }: { course: CourseCard }) {
  const { t } = useTranslation()
  const mine =
    HAS_ACCESS.has(course.access_state) ||
    (course.access === 'public' && course.completed_lessons > 0)
  const subtitle = course.enrollment?.month_total
    ? t('course.monthOf', {
        current: course.enrollment.month_current,
        total: course.enrollment.month_total,
      })
    : t('course.lessonsCount', { count: course.total_lessons })

  return (
    <Link to={`/course/${course.slug}`} className="card pressable flex items-center gap-4 p-3 pr-4">
      <CourseCover src={course.cover_url} title={course.title} className="h-24 w-[72px]" />
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex items-center gap-2">
          <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[11px] font-bold text-brand-700">
            {course.level}
          </span>
          {course.access === 'public' ? (
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
              {t('course.free')}
            </span>
          ) : (
            !mine && (
              <span className="flex items-center gap-1 rounded-full bg-ink/5 px-2 py-0.5 text-[11px] font-bold text-ink-soft">
                <Lock size={11} /> {t('course.private')}
              </span>
            )
          )}
        </div>
        <h3 className="truncate text-lg font-extrabold">{course.title}</h3>
        <p className="mb-2 text-sm text-ink-soft">{subtitle}</p>
        {mine && (
          <div className="flex items-center gap-3">
            <ProgressBar value={course.percent} />
            <span className="text-sm font-bold">{course.percent}%</span>
          </div>
        )}
      </div>
      <ChevronRight className="shrink-0 text-ink-soft" size={20} />
    </Link>
  )
}

export function CoursesPage() {
  const { t } = useTranslation()
  const { data, isPending, error, refetch } = useCatalog()

  if (isPending) return <Skeleton className="h-64" />
  if (error) return <ErrorState error={error} onRetry={refetch} />

  const mine = data.filter((c) => HAS_ACCESS.has(c.access_state) || c.completed_lessons > 0)
  const others = data.filter((c) => !mine.includes(c))

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t('course.myCourses')} back={false} />
      {mine.map((course) => (
        <CourseRow key={course.id} course={course} />
      ))}
      {others.length > 0 && (
        <>
          <h2 className="mt-2 flex items-center gap-2 text-lg font-extrabold">
            <Plus size={20} className="text-brand-600" /> {t('course.explore')}
          </h2>
          {others.map((course) => (
            <CourseRow key={course.id} course={course} />
          ))}
        </>
      )}
    </div>
  )
}
