import clsx from 'clsx'
import { Check, Download, Mic, X } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router-dom'

import { getWorksheetLink, useActivity, useCompleteActivity, useSubmitAnswers } from '@/api/hooks'
import type { ActivityDetail, SubmitResult } from '@/api/types'
import { ACTIVITY_STYLE } from '@/components/activityStyle'
import { PageHeader } from '@/components/layout'
import { Button, ErrorState, IconTile, Skeleton } from '@/components/ui'
import { haptic, openExternal } from '@/lib/telegram'

function QuestionsActivity({ activity }: { activity: ActivityDetail }) {
  const { t } = useTranslation()
  const questions = activity.payload.questions ?? []
  const [answers, setAnswers] = useState<Record<string, number>>({})
  const [result, setResult] = useState<SubmitResult | null>(null)
  const submit = useSubmitAnswers(activity.id)
  const byId = new Map(result?.results.map((r) => [r.id, r]))

  const check = () =>
    submit.mutate(answers, {
      onSuccess: (data) => {
        setResult(data)
        haptic(data.score >= 50 ? 'success' : 'error')
      },
    })

  return (
    <div className="flex flex-col gap-4">
      {activity.payload.audio_url && (
        <audio controls preload="none" src={activity.payload.audio_url} className="w-full" />
      )}
      {activity.payload.prompt && <p className="font-semibold">{activity.payload.prompt}</p>}
      {activity.payload.text && (
        <div className="card p-4 leading-relaxed whitespace-pre-line">{activity.payload.text}</div>
      )}
      {questions.map((question, index) => {
        const graded = byId.get(question.id)
        return (
          <div key={question.id} className="card flex flex-col gap-3 p-4">
            <p className="font-bold">
              <span className="text-brand-500">{index + 1}.</span> {question.prompt}
            </p>
            <div className="flex flex-col gap-2">
              {question.options.map((option, optionIndex) => {
                const chosen = answers[question.id] === optionIndex
                const isAnswer = graded?.answer === optionIndex
                return (
                  <button
                    key={option}
                    type="button"
                    disabled={Boolean(result)}
                    onClick={() => setAnswers((prev) => ({ ...prev, [question.id]: optionIndex }))}
                    className={clsx(
                      'flex items-center justify-between rounded-2xl border-2 px-4 py-3 text-left font-semibold transition-colors',
                      graded
                        ? isAnswer
                          ? 'border-emerald-400 bg-emerald-50'
                          : chosen
                            ? 'border-rose-300 bg-rose-50'
                            : 'border-line'
                        : chosen
                          ? 'border-brand-500 bg-brand-50'
                          : 'border-line',
                    )}
                  >
                    {option}
                    {graded && isAnswer && <Check size={18} className="text-emerald-600" />}
                    {graded && chosen && !isAnswer && <X size={18} className="text-rose-500" />}
                  </button>
                )
              })}
            </div>
            {graded?.explanation && (
              <p className="rounded-2xl bg-brand-50 p-3 text-sm text-ink-soft">
                {graded.explanation}
              </p>
            )}
          </div>
        )
      })}

      {result ? (
        <div className="card flex flex-col items-center gap-3 p-5 text-center">
          <p className="text-3xl font-extrabold text-brand-600">{result.score}%</p>
          <p className="font-semibold">
            {t('activity.result', { correct: result.correct, total: result.total })}
          </p>
          <div className="flex w-full gap-2">
            <Button
              variant="soft"
              onClick={() => {
                setResult(null)
                setAnswers({})
              }}
            >
              {t('activity.tryAgain')}
            </Button>
            <Link to={`/lessons/${activity.lesson_id}`} className="w-full">
              <Button>{t('activity.backToLesson')}</Button>
            </Link>
          </div>
        </div>
      ) : (
        <Button
          disabled={Object.keys(answers).length < questions.length || submit.isPending}
          onClick={check}
        >
          {t('activity.check')}
        </Button>
      )}
    </div>
  )
}

function TaskActivity({ activity }: { activity: ActivityDetail }) {
  const { t } = useTranslation()
  const complete = useCompleteActivity(activity.id)
  const [fileError, setFileError] = useState(false)

  const download = async () => {
    try {
      const { url } = await getWorksheetLink(activity.id)
      openExternal(url)
      if (!activity.completed) complete.mutate()
    } catch {
      setFileError(true)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {activity.payload.prompt && (
        <div className="card flex flex-col gap-3 p-5">
          <p className="text-lg leading-relaxed font-semibold">{activity.payload.prompt}</p>
          {activity.kind === 'speaking' && (
            <p className="flex items-start gap-2 rounded-2xl bg-emerald-50 p-3 text-sm text-emerald-800">
              <Mic size={18} className="mt-0.5 shrink-0" />
              {t('activity.speakingHint', {
                minutes: Math.ceil((activity.payload.max_seconds ?? 120) / 60),
              })}
            </p>
          )}
        </div>
      )}
      {activity.kind === 'worksheet' && (
        <Button onClick={download}>
          <Download size={18} /> {t('activity.download')}
        </Button>
      )}
      {fileError && (
        <p className="text-center text-sm text-rose-600">{t('activity.fileUnavailable')}</p>
      )}
      {activity.completed ? (
        <div className="flex items-center justify-center gap-2 rounded-full bg-emerald-50 py-3 font-semibold text-emerald-700">
          <Check size={18} /> {t('activity.done')}
        </div>
      ) : (
        <Button
          variant="soft"
          disabled={complete.isPending}
          onClick={() => complete.mutate(undefined, { onSuccess: () => haptic('success') })}
        >
          {t('activity.markDone')}
        </Button>
      )}
    </div>
  )
}

export function ActivityPage() {
  const id = Number(useParams().id)
  const { t } = useTranslation()
  const { data: activity, isPending, error, refetch } = useActivity(id)

  if (isPending) return <Skeleton className="h-96" />
  if (error) return <ErrorState error={error} onRetry={refetch} />

  const style = ACTIVITY_STYLE[activity.kind]
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={activity.title} />
      <div className="flex items-center gap-3 px-1">
        <IconTile icon={style.icon} tone={style.tone} />
        <span className="font-semibold text-ink-soft">{t(`kinds.${activity.kind}`)}</span>
        {activity.score !== null && (
          <span className="ml-auto text-sm font-bold text-brand-600">
            {t('activity.best', { score: activity.score })}
          </span>
        )}
      </div>
      {activity.payload.questions ? (
        <QuestionsActivity activity={activity} />
      ) : (
        <TaskActivity activity={activity} />
      )}
    </div>
  )
}
