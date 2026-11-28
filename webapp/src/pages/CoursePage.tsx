import clsx from 'clsx'
import { CalendarClock, ChevronRight, Folder, Hourglass, Lock } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { CollectionTiles } from '@/pages/CollectionPages'
import { Link, useParams } from 'react-router-dom'

import { useCourse, useRequestEnrollment } from '@/api/hooks'
import type { CourseDetail } from '@/api/types'
import { CertificateCard } from '@/components/CertificateCard'
import { CourseCover } from '@/components/CourseCover'
import { PageHeader } from '@/components/layout'
import { Button, ErrorState, ProgressBar, Segmented, Skeleton, StatusBadge } from '@/components/ui'
import { formatDate } from '@/lib/format'
import { haptic } from '@/lib/telegram'

const CONTENT_STATES = new Set(['admin', 'public', 'enrolled'])

function AccessGate({ course }: { course: CourseDetail }) {
  const { t } = useTranslation()
  const request = useRequestEnrollment(course.slug)
  const pending = course.access_state === 'pending'
  const text = pending
    ? t('course.pendingText')
    : course.access_state === 'expired'
      ? t('course.expiredText')
      : t('course.lockedText')

  return (
    <div className="card flex flex-col gap-3 bg-gradient-to-br from-brand-50 to-white p-5">
      <div className="flex items-center gap-3">
        <span className="grid size-11 place-items-center rounded-2xl bg-brand-100 text-brand-600">
          {pending ? <Hourglass size={22} /> : <Lock size={22} />}
        </span>
        <p className="flex-1 text-sm text-ink-soft">{text}</p>
      </div>
      {!pending && (
        <Button
          disabled={request.isPending}
          onClick={() => request.mutate(undefined, { onSuccess: () => haptic('success') })}
        >
          {t('course.join')}
        </Button>
      )}
    </div>
  )
}

function UnitsList({ course }: { course: CourseDetail }) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-3">
      {course.units.map((unit) => {
        const content = (
          <>
            <span
              className={clsx(
                'grid size-12 place-items-center rounded-2xl',
                unit.locked ? 'bg-brand-50 text-brand-300' : 'bg-brand-100 text-brand-500',
              )}
            >
              <Folder size={26} fill="currentColor" strokeWidth={1.5} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-bold">{t('course.unit', { number: unit.number })}</p>
              <p className="truncate text-sm text-ink-soft">{unit.title}</p>
            </div>
            <div className="flex flex-col items-center gap-0.5">
              <StatusBadge
                locked={unit.locked}
                completed={unit.total_lessons > 0 && unit.percent === 100}
                percent={unit.percent}
              />
              {!unit.locked && unit.percent > 0 && (
                <span className="text-[10px] font-bold">{unit.percent}%</span>
              )}
            </div>
            <ChevronRight size={20} className="text-ink-soft" />
          </>
        )
        return (
          <Link
            key={unit.id}
            to={`/units/${unit.id}`}
            className={clsx(
              'card pressable flex items-center gap-3 p-3.5',
              unit.locked && 'opacity-80',
            )}
          >
            {content}
          </Link>
        )
      })}
    </div>
  )
}

function Overview({ course }: { course: CourseDetail }) {
  const { t, i18n } = useTranslation()
  const enrollment = course.enrollment
  return (
    <div className="flex flex-col gap-4">
      <div className="card flex gap-4 p-4">
        <CourseCover src={course.cover_url} title={course.title} className="h-32 w-24" />
        <div className="flex flex-1 flex-col justify-center gap-2">
          <h2 className="text-xl font-extrabold">{course.title}</h2>
          {course.subtitle && <p className="text-sm text-ink-soft">{course.subtitle}</p>}
          <ProgressBar value={course.percent} />
          <p className="text-sm font-semibold">
            {t('course.progressLabel', {
              completed: course.completed_lessons,
              total: course.total_lessons,
            })}
          </p>
        </div>
      </div>
      {enrollment && CONTENT_STATES.has(course.access_state) && (
        <div className="card flex items-center gap-3 p-4 text-sm font-semibold">
          <CalendarClock className="text-brand-600" size={22} />
          {enrollment.expires_at
            ? t('course.accessUntil', { date: formatDate(enrollment.expires_at, i18n.language) })
            : t('course.unlimited')}
        </div>
      )}
      {course.description && (
        <p className="card p-5 leading-relaxed text-ink-soft">{course.description}</p>
      )}
    </div>
  )
}

export function CoursePage() {
  const { slug = '' } = useParams()
  const { t } = useTranslation()
  const [tab, setTab] = useState<'units' | 'overview'>('units')
  const { data: course, isPending, error, refetch } = useCourse(slug)

  if (isPending) return <Skeleton className="h-96" />
  if (error) return <ErrorState error={error} onRetry={refetch} />

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={course.title} />
      {!CONTENT_STATES.has(course.access_state) && <AccessGate course={course} />}
      {course.percent === 100 && <CertificateCard slug={course.slug} />}
      <Segmented<'units' | 'overview'>
        value={tab}
        onChange={setTab}
        options={[
          { value: 'units', label: t('course.units') },
          { value: 'overview', label: t('course.overview') },
        ]}
      />
      {tab === 'units' ? <UnitsList course={course} /> : <Overview course={course} />}
      {CONTENT_STATES.has(course.access_state) && (
        <CollectionTiles courseId={course.id} title={t('collections.materials')} />
      )}
    </div>
  )
}
