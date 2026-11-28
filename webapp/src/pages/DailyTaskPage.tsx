import clsx from 'clsx'
import { CalendarCheck, Check, Flame, MessageCircle, Mic, Sparkles } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { useAskSpeaking, useSetSpeakingLevel, useSpeakingToday } from '@/api/hooks'
import { PageHeader } from '@/components/layout'
import { Button, ErrorState, Skeleton } from '@/components/ui'
import { ApiError } from '@/lib/api'
import { closeToChat, haptic, isTelegram } from '@/lib/telegram'

export function DailyTaskPage() {
  const { t } = useTranslation()
  const { data, isPending, error, refetch, isFetching } = useSpeakingToday()
  const ask = useAskSpeaking()
  const setLevel = useSetSpeakingLevel()

  if (isPending)
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title={t('daily.title')} />
        <Skeleton className="h-24" />
        <Skeleton className="h-64" />
      </div>
    )
  if (error) return <ErrorState error={error} onRetry={refetch} />

  const weekdays = t('daily.week', { returnObjects: true }) as string[]
  // While a new level's topic loads, the card shows a placeholder instead of the old topic.
  const topicLoading = !data.title
  const limitReached = data.attempts_used >= data.attempts_max
  const askError =
    ask.error instanceof ApiError && ask.error.detail === 'bot_not_started'
      ? t('daily.botNotStarted')
      : ask.error
        ? t('daily.failed')
        : null

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t('daily.title')} />

      <div className="flex flex-col gap-2">
        <p className="px-1 text-sm font-bold text-ink-soft">{t('daily.level')}</p>
        <div className="grid grid-cols-4 gap-2">
          {data.levels.map((level) => (
            <button
              key={level}
              type="button"
              disabled={setLevel.isPending}
              onClick={() =>
                level !== data.level && setLevel.mutate(level, { onSuccess: () => haptic() })
              }
              className={clsx(
                'pressable flex flex-col items-center rounded-2xl border-2 py-2 transition-colors',
                level === data.level
                  ? 'border-brand-500 bg-brand-500 text-white shadow-card'
                  : 'border-line bg-surface text-ink',
              )}
            >
              <span className="text-lg font-extrabold">{level}</span>
              <span
                className={clsx(
                  'text-[10px] leading-tight font-semibold',
                  level === data.level ? 'text-white/80' : 'text-ink-soft',
                )}
              >
                {t(`daily.levelNames.${level}`)}
              </span>
            </button>
          ))}
        </div>
        {setLevel.isError && (
          <p className="px-1 text-xs font-semibold text-rose-600">{t('daily.failed')}</p>
        )}
      </div>

      <div className="card flex items-center justify-between gap-1 p-3">
        {data.week.map((day, index) => (
          <div key={day.date} className="flex flex-1 flex-col items-center gap-1.5">
            <span
              className={clsx(
                'text-xs font-semibold',
                day.is_today ? 'text-brand-600' : 'text-ink-soft',
              )}
            >
              {weekdays[index]}
            </span>
            <span
              className={clsx(
                'grid size-8 place-items-center rounded-full',
                day.done
                  ? 'bg-success text-white'
                  : day.is_today
                    ? 'bg-brand-500 text-white'
                    : 'bg-brand-50 text-brand-200',
              )}
            >
              {day.done ? (
                <Check size={16} strokeWidth={3} />
              ) : (
                <span className="size-1.5 rounded-full bg-current" />
              )}
            </span>
          </div>
        ))}
      </div>

      <div className="flex gap-3">
        <div className="card flex flex-1 items-center gap-3 p-4">
          <Flame className={data.streak ? 'text-orange-500' : 'text-brand-200'} />
          <span className="text-sm font-bold">
            {data.streak ? t('daily.streak', { count: data.streak }) : t('daily.noStreak')}
          </span>
        </div>
        {data.best_score !== null && (
          <div className="card flex flex-col items-center justify-center px-4 py-2">
            <span className="text-xl font-extrabold text-brand-600">{data.best_score}/10</span>
            <span className="text-[11px] text-ink-soft">{t('daily.best')}</span>
          </div>
        )}
      </div>

      {topicLoading ? (
        <div className="card flex flex-col gap-3 p-5">
          <p className="text-sm font-bold text-brand-600">{t('daily.newTopic')}</p>
          {isFetching || setLevel.isPending ? (
            <>
              <Skeleton className="h-8 w-2/3" />
              <Skeleton className="h-16" />
              <Skeleton className="h-24" />
            </>
          ) : (
            <Button variant="soft" onClick={() => refetch()}>
              {t('errors.retry')}
            </Button>
          )}
        </div>
      ) : (
        <div className="card flex flex-col gap-3 p-5">
          <p className="flex items-center gap-2 text-sm font-bold text-brand-600">
            <CalendarCheck size={18} /> {t('daily.today')}
            <span className="ml-auto rounded-full bg-brand-100 px-2.5 py-0.5 text-xs font-extrabold text-brand-700">
              {data.level}
            </span>
          </p>
          <h2 className="text-2xl font-extrabold">{data.title}</h2>
          <p className="leading-relaxed text-ink-soft">{data.prompt}</p>
          {data.questions.length > 0 && (
            <div className="mt-1 rounded-2xl bg-brand-50 p-4">
              <p className="mb-2 text-xs font-bold tracking-wide text-brand-700 uppercase">
                {t('daily.questions')}
              </p>
              <ul className="flex flex-col gap-1.5">
                {data.questions.map((question) => (
                  <li key={question} className="flex gap-2 text-sm leading-relaxed">
                    <span className="mt-2 size-1.5 shrink-0 rounded-full bg-brand-400" />
                    {question}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {!data.ai_enabled && (
        <p className="rounded-2xl bg-amber-50 p-3 text-center text-sm text-amber-800">
          {t('daily.aiOff')}
        </p>
      )}

      {topicLoading ? null : limitReached ? (
        <p className="rounded-2xl bg-brand-50 p-4 text-center font-semibold text-brand-700">
          {t('daily.limit')}
        </p>
      ) : ask.isSuccess ? (
        <div className="card flex flex-col items-center gap-3 p-5 text-center">
          <MessageCircle className="text-brand-500" size={32} />
          <p className="font-semibold">{t('daily.sent')}</p>
          {isTelegram && <Button onClick={closeToChat}>{t('daily.goToChat')}</Button>}
        </div>
      ) : (
        <div className="flex flex-col items-center gap-3">
          <button
            type="button"
            disabled={ask.isPending}
            onClick={() => ask.mutate(undefined, { onSuccess: () => haptic('success') })}
            className="pressable grid size-24 place-items-center rounded-full bg-gradient-to-br from-brand-400 to-brand-700 text-white shadow-card ring-8 ring-brand-100 disabled:opacity-60"
            aria-label={t('daily.answer')}
          >
            <Mic size={40} />
          </button>
          <p className="font-bold">{t('daily.answer')}</p>
          <p className="px-4 text-center text-sm text-ink-soft">
            {t('daily.answerHint', { minutes: Math.round(data.max_seconds / 60) })}
          </p>
          <p className="text-xs font-semibold text-ink-soft">
            {t('daily.attempts', { used: data.attempts_used, max: data.attempts_max })}
          </p>
        </div>
      )}
      {askError && <p className="text-center text-sm font-semibold text-rose-600">{askError}</p>}

      {data.latest && (
        <div className="card flex flex-col gap-2 p-5">
          <p className="flex items-center gap-2 text-sm font-bold text-brand-600">
            <Sparkles size={18} /> {t('daily.lastResult')}
          </p>
          <p className="text-3xl font-extrabold">
            {data.latest.score}/10
            {data.latest.level && (
              <span className="ml-2 align-middle text-sm font-bold text-ink-soft">
                {data.latest.level}
              </span>
            )}
          </p>
          <p className="text-sm leading-relaxed text-ink-soft">{data.latest.summary}</p>
        </div>
      )}
    </div>
  )
}
