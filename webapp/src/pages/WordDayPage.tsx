import { Crown, RotateCcw, Trophy } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router-dom'

import { PageHeader } from '@/components/layout'
import { Button, ErrorState, ProgressBar, Skeleton } from '@/components/ui'
import { haptic } from '@/lib/telegram'
import { sendAnswers, useCompleteDay, usePathSession, usePathWords } from '@/wordpath/api'
import {
  gapQuestion,
  quizEnUz,
  quizUzEn,
  reviewQuestions,
  shuffle,
  STEPS,
  type PathWord,
  type StepKind,
} from '@/wordpath/logic'
import {
  ChoiceStep,
  DictationStep,
  FlashcardStep,
  SpeakButton,
  type StepAnswer,
} from '@/wordpath/steps'

/** One day of Beginner 1000: every exercise in order, then a result screen. */
export function WordDayPage() {
  const { t } = useTranslation()
  const day = Number(useParams().day)
  const words = usePathWords()
  const session = usePathSession(day)

  if (words.isPending || session.isPending) return <Skeleton className="h-96" />
  if (words.error) return <ErrorState error={words.error} onRetry={words.refetch} />
  if (session.error) {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title={t('path.day', { n: day })} />
        <ErrorState error={session.error} />
      </div>
    )
  }
  return <DayRunner key={day} day={day} pool={words.data} session={session.data} />
}

function DayRunner({
  day,
  pool,
  session,
}: {
  day: number
  pool: PathWord[]
  session: { word_ids: number[]; review_ids: number[]; premium: boolean }
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const complete = useCompleteDay()

  const byId = useMemo(() => new Map(pool.map((w) => [w.id, w])), [pool])
  const fresh = useMemo(
    () => session.word_ids.map((id) => byId.get(id)).filter((w): w is PathWord => Boolean(w)),
    [session, byId],
  )
  const review = useMemo(
    () => session.review_ids.map((id) => byId.get(id)).filter((w): w is PathWord => Boolean(w)),
    [session, byId],
  )

  const steps = useMemo(
    () =>
      STEPS.filter((s) => session.premium || !s.premium)
        .map((s) => s.kind)
        .filter((kind) => kind !== 'review' || review.length > 0),
    [session.premium, review.length],
  )
  const locked = STEPS.filter((s) => s.premium && !session.premium).length

  // Questions are built once per day so they don't reshuffle on re-render.
  const [questions] = useState(() => ({
    listening: shuffle(fresh).map((w) => quizEnUz(w, pool)),
    quizEnUz: shuffle(fresh).map((w) => quizEnUz(w, pool)),
    quizUzEn: shuffle(fresh).map((w) => quizUzEn(w, pool)),
    gap: shuffle(fresh).map((w) => gapQuestion(w, pool)),
    review: reviewQuestions(review, pool),
    dictation: shuffle(fresh),
  }))

  const [stepIndex, setStepIndex] = useState(0)
  const [answers, setAnswers] = useState<StepAnswer[]>([])
  const [finished, setFinished] = useState<null | { correct: number; total: number }>(null)
  const [round, setRound] = useState(0)
  const saving = useRef(false)

  const onStepDone = (stepAnswers: StepAnswer[]) => {
    sendAnswers(stepAnswers.map((a) => ({ word_id: a.word.id, correct: a.correct })))
    const all = [...answers, ...stepAnswers]
    setAnswers(all)
    if (stepIndex + 1 < steps.length) {
      setStepIndex(stepIndex + 1)
      window.scrollTo({ top: 0 })
      return
    }
    // Flashcards are self-rated, so they don't count toward the score.
    const counted = all.slice(steps[0] === 'flashcards' ? fresh.length : 0)
    const correct = counted.filter((a) => a.correct).length
    const total = counted.length
    setFinished({ correct, total })
    haptic('success')
    if (!saving.current) {
      saving.current = true
      void complete(day, correct, total).catch(() => {
        saving.current = false
      })
    }
  }

  const title = t('path.day', { n: day })

  if (finished) {
    const mistakes = [
      ...new Map(
        answers
          .slice(steps[0] === 'flashcards' ? fresh.length : 0)
          .filter((a) => !a.correct)
          .map((a) => [a.word.id, a.word]),
      ).values(),
    ]
    const percent = finished.total ? Math.round((100 * finished.correct) / finished.total) : 0
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title={title} />
        <div className="card flex flex-col items-center gap-2 bg-gradient-to-br from-brand-50 to-white p-6 text-center">
          <Trophy className="text-amber-500" size={36} />
          <p className="text-sm font-bold text-ink-soft">{t('path.dayDone')}</p>
          <p className="text-4xl font-extrabold text-brand-700">
            {finished.correct} / {finished.total}
          </p>
          <p className="font-semibold text-ink-soft">
            {t('vocab.accuracy')}: {percent}%
          </p>
          <p className="text-sm font-semibold">
            +{fresh.length} {t('path.newWords')} 🔥
          </p>
        </div>

        <div className="card flex flex-col gap-3 p-5">
          <p className="font-extrabold">{t('vocab.yourMistakes')}</p>
          {mistakes.length === 0 ? (
            <p className="text-sm text-ink-soft">{t('vocab.noMistakes')}</p>
          ) : (
            <ul className="flex flex-col divide-y divide-line">
              {mistakes.map((w) => (
                <li key={w.id} className="flex items-center gap-3 py-2.5 text-sm">
                  <div className="flex-1">
                    <p>
                      <b>{w.english}</b> – {w.uzbek}
                    </p>
                    <p className="mt-0.5 text-ink-soft">{w.example}</p>
                  </div>
                  <SpeakButton word={w} />
                </li>
              ))}
            </ul>
          )}
          {mistakes.length > 0 && (
            <p className="text-xs text-ink-soft">{t('path.mistakesComeBack')}</p>
          )}
        </div>

        {locked > 0 && (
          <div className="card flex items-center gap-3 p-4 text-sm">
            <Crown className="shrink-0 text-amber-500" size={22} />
            <p>{t('path.premiumNote', { count: locked })}</p>
          </div>
        )}

        <div className="flex flex-col gap-2">
          <Button onClick={() => navigate('/words', { replace: true })}>
            {t('path.backToMap')}
          </Button>
          <Button
            variant="soft"
            onClick={() => {
              setAnswers([])
              setStepIndex(0)
              setFinished(null)
              setRound((r) => r + 1)
            }}
          >
            <RotateCcw size={18} /> {t('path.again')}
          </Button>
        </div>
      </div>
    )
  }

  const kind: StepKind = steps[stepIndex]
  const label = (k: StepKind) => t(`path.steps.${k}`)
  const key = `${round}-${kind}`

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={title} />
      <div className="-mt-2 flex gap-1">
        {steps.map((k, i) => (
          <ProgressBar
            key={k}
            value={i < stepIndex ? 100 : i === stepIndex ? 50 : 0}
            className="h-1.5"
          />
        ))}
      </div>
      <p className="-mt-2 text-center text-xs font-bold text-ink-soft">
        {stepIndex + 1}/{steps.length} · {label(kind)}
      </p>

      {kind === 'flashcards' && <FlashcardStep key={key} words={fresh} onDone={onStepDone} />}
      {kind === 'listening' && (
        <ChoiceStep
          key={key}
          label={label(kind)}
          mode="listen"
          questions={questions.listening}
          onDone={onStepDone}
        />
      )}
      {(kind === 'quizEnUz' || kind === 'quizUzEn') && (
        <ChoiceStep
          key={key}
          label={label(kind)}
          mode="text"
          questions={questions[kind]}
          onDone={onStepDone}
        />
      )}
      {kind === 'gap' && (
        <ChoiceStep
          key={key}
          label={label(kind)}
          mode="gap"
          questions={questions.gap}
          onDone={onStepDone}
        />
      )}
      {kind === 'dictation' && (
        <DictationStep key={key} words={questions.dictation} onDone={onStepDone} />
      )}
      {kind === 'review' && (
        <ChoiceStep
          key={key}
          label={label(kind)}
          mode="text"
          questions={questions.review}
          onDone={onStepDone}
        />
      )}
    </div>
  )
}
