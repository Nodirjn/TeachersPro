import { BarChart3 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useProgress } from '@/api/hooks'
import type { Skill } from '@/api/types'
import { ACTIVITY_STYLE } from '@/components/activityStyle'
import { PageHeader } from '@/components/layout'
import {
  EmptyState,
  ErrorState,
  IconTile,
  ProgressRing,
  Segmented,
  Skeleton,
} from '@/components/ui'

const SKILL_COLORS: Record<Skill, string> = {
  vocabulary: 'bg-emerald-500',
  grammar: 'bg-brand-500',
  listening: 'bg-blue-500',
  reading: 'bg-pink-500',
  speaking: 'bg-emerald-400',
  writing: 'bg-amber-400',
}

export function ProgressPage() {
  const { t } = useTranslation()
  const [tab, setTab] = useState<'overview' | 'skills'>('overview')
  const { data, isPending, error, refetch } = useProgress()

  if (isPending) return <Skeleton className="h-96" />
  if (error) return <ErrorState error={error} onRetry={refetch} />

  const skills = Object.entries(data.skills) as [Skill, number | null][]

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t('progress.title')} back={false} />
      <Segmented<'overview' | 'skills'>
        value={tab}
        onChange={setTab}
        options={[
          { value: 'overview', label: t('progress.overview') },
          { value: 'skills', label: t('progress.skills') },
        ]}
      />

      {tab === 'overview' ? (
        <>
          {data.courses.length === 0 && <EmptyState icon={BarChart3} title={t('progress.empty')} />}
          {data.courses.map((course) => (
            <div key={course.id} className="card flex items-center gap-5 p-5">
              <ProgressRing value={course.percent} />
              <div>
                <h3 className="text-lg font-extrabold">{course.title}</h3>
                {course.enrollment?.month_total && (
                  <p className="text-sm text-ink-soft">
                    {t('course.monthOf', {
                      current: course.enrollment.month_current,
                      total: course.enrollment.month_total,
                    })}
                  </p>
                )}
                <p className="text-sm text-ink-soft">
                  {t('course.progressLabel', {
                    completed: course.completed_lessons,
                    total: course.total_lessons,
                  })}
                </p>
              </div>
            </div>
          ))}
          <div className="grid grid-cols-2 gap-3">
            <div className="card p-4">
              <p className="text-3xl font-extrabold text-brand-600">{data.lessons_completed}</p>
              <p className="text-sm text-ink-soft">{t('progress.lessonsDone')}</p>
            </div>
            <div className="card p-4">
              <p className="text-3xl font-extrabold text-brand-600">{data.activities_completed}</p>
              <p className="text-sm text-ink-soft">{t('progress.activitiesDone')}</p>
            </div>
          </div>
        </>
      ) : (
        <div className="card flex flex-col gap-4 p-5">
          {skills.map(([skill, value]) => {
            const style = ACTIVITY_STYLE[skill]
            return (
              <div key={skill} className="flex items-center gap-3">
                <IconTile icon={style.icon} tone={style.tone} />
                <div className="flex-1">
                  <div className="mb-1.5 flex justify-between text-sm font-bold">
                    <span>{t(`skills.${skill}`)}</span>
                    <span className={value === null ? 'font-medium text-ink-soft' : ''}>
                      {value === null ? t('progress.noData') : `${value}%`}
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-brand-50">
                    <div
                      className={`h-full rounded-full ${SKILL_COLORS[skill]}`}
                      style={{ width: `${value ?? 0}%` }}
                    />
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
