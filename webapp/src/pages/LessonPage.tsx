import { CheckCircle2, ChevronRight, PlayCircle } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router-dom'

import { useCompleteLesson, useLesson } from '@/api/hooks'
import { ACTIVITY_STYLE } from '@/components/activityStyle'
import { PageHeader } from '@/components/layout'
import { TelegramVideoCard } from '@/components/TelegramVideoCard'
import { VideoPlayer } from '@/components/VideoPlayer'
import { Button, EmptyState, ErrorState, IconTile, Skeleton, StatusBadge } from '@/components/ui'
import { haptic } from '@/lib/telegram'

export function LessonPage() {
  const id = Number(useParams().id)
  const { t } = useTranslation()
  const { data: lesson, isPending, error, refetch } = useLesson(id)
  const complete = useCompleteLesson(id)

  if (isPending) return <Skeleton className="h-96" />
  if (error) return <ErrorState error={error} onRetry={refetch} />

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={`${t('course.lesson', { number: lesson.number })}: ${lesson.title}`} />

      {lesson.playback?.provider === 'telegram' ? (
        <TelegramVideoCard lessonId={lesson.id} title={lesson.title} />
      ) : lesson.playback ? (
        <VideoPlayer
          key={lesson.id}
          lessonId={lesson.id}
          playback={lesson.playback}
          progress={lesson.progress}
        />
      ) : (
        <div className="card flex aspect-video flex-col items-center justify-center gap-2 bg-gradient-to-br from-brand-100 to-white p-6 text-center">
          <PlayCircle size={44} className="text-brand-400" />
          <p className="text-sm text-ink-soft">{t('lesson.noVideo')}</p>
        </div>
      )}

      {lesson.description && (
        <p className="px-1 text-sm leading-relaxed text-ink-soft">{lesson.description}</p>
      )}

      {lesson.progress.completed ? (
        <div className="flex items-center justify-center gap-2 rounded-full bg-emerald-50 py-3 font-semibold text-emerald-700">
          <CheckCircle2 size={20} /> {t('lesson.completed')}
        </div>
      ) : (
        (!lesson.playback || lesson.playback.provider === 'telegram') && (
          <Button
            disabled={complete.isPending}
            onClick={() => complete.mutate(undefined, { onSuccess: () => haptic('success') })}
          >
            {lesson.playback ? t('lesson.watchedIt') : t('lesson.markComplete')}
          </Button>
        )
      )}

      <h2 className="mt-1 text-lg font-extrabold">{t('lesson.activities')}</h2>
      {lesson.activities.length ? (
        <div className="card divide-y divide-line overflow-hidden">
          {lesson.activities.map((activity) => {
            const style = ACTIVITY_STYLE[activity.kind]
            return (
              <Link
                key={activity.id}
                to={`/activities/${activity.id}`}
                className="flex items-center gap-3 px-4 py-3 active:bg-brand-50"
              >
                <IconTile icon={style.icon} tone={style.tone} />
                <span className="flex-1 font-bold">{activity.title}</span>
                {activity.score !== null && (
                  <span className="text-sm font-bold text-ink-soft">{activity.score}%</span>
                )}
                <StatusBadge completed={activity.completed} />
                <ChevronRight size={20} className="text-ink-soft" />
              </Link>
            )
          })}
        </div>
      ) : (
        <EmptyState icon={PlayCircle} title={t('lesson.noActivities')} />
      )}

      {lesson.next_lesson_id && lesson.progress.completed && (
        <Link to={`/lessons/${lesson.next_lesson_id}`}>
          <Button>
            {t('lesson.next')} <ChevronRight size={18} />
          </Button>
        </Link>
      )}
    </div>
  )
}
