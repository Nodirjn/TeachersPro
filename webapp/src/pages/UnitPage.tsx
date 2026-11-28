import clsx from 'clsx'
import { ChevronRight, FileText, Play } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router-dom'

import { useUnit } from '@/api/hooks'
import { PageHeader } from '@/components/layout'
import { EmptyState, ErrorState, Segmented, Skeleton, StatusBadge } from '@/components/ui'
import { formatDuration } from '@/lib/format'

export function UnitPage() {
  const id = Number(useParams().id)
  const { t } = useTranslation()
  const [tab, setTab] = useState<'lessons' | 'materials'>('lessons')
  const { data: unit, isPending, error, refetch } = useUnit(id)

  if (isPending) return <Skeleton className="h-96" />
  if (error) return <ErrorState error={error} onRetry={refetch} />

  const current = unit.lessons.find((lesson) => !lesson.completed && !lesson.locked)

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={`${t('course.unit', { number: unit.number })}: ${unit.title}`} />
      <Segmented<'lessons' | 'materials'>
        value={tab}
        onChange={setTab}
        options={[
          { value: 'lessons', label: t('course.lessons') },
          { value: 'materials', label: t('course.materials') },
        ]}
      />

      {tab === 'lessons' ? (
        <div className="flex flex-col gap-3">
          {unit.lessons.map((lesson) => {
            const isCurrent = lesson.id === current?.id
            const body = (
              <>
                <span
                  className={clsx(
                    'grid size-11 place-items-center rounded-2xl',
                    isCurrent ? 'bg-brand-500 text-white' : 'bg-brand-100 text-brand-500',
                  )}
                >
                  <Play size={18} fill="currentColor" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-bold">{t('course.lesson', { number: lesson.number })}</p>
                  <p className="truncate text-sm text-ink-soft">
                    {lesson.title}
                    {lesson.duration_seconds > 0 && ` · ${formatDuration(lesson.duration_seconds)}`}
                  </p>
                </div>
                {(lesson.completed || lesson.locked) && (
                  <StatusBadge completed={lesson.completed} locked={lesson.locked} />
                )}
                <ChevronRight size={20} className="text-ink-soft" />
              </>
            )
            const className = clsx(
              'card flex items-center gap-3 p-3.5',
              isCurrent && 'bg-brand-100/80 ring-2 ring-brand-300',
              lesson.locked ? 'opacity-75' : 'pressable',
            )
            return lesson.locked ? (
              <div key={lesson.id} className={className} aria-disabled>
                {body}
              </div>
            ) : (
              <Link key={lesson.id} to={`/lessons/${lesson.id}`} className={className}>
                {body}
              </Link>
            )
          })}
        </div>
      ) : unit.materials.length ? (
        <div className="flex flex-col gap-3">
          {unit.materials.map((material) => (
            <Link
              key={material.id}
              to={`/activities/${material.id}`}
              className="card pressable flex items-center gap-3 p-3.5"
            >
              <span className="grid size-11 place-items-center rounded-2xl bg-rose-100 text-rose-500">
                <FileText size={20} />
              </span>
              <p className="flex-1 font-bold">{material.title}</p>
              <ChevronRight size={20} className="text-ink-soft" />
            </Link>
          ))}
        </div>
      ) : (
        <EmptyState icon={FileText} title={t('course.materials')} text={t('course.noMaterials')} />
      )}
    </div>
  )
}
