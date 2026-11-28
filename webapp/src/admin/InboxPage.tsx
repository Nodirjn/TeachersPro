/* eslint-disable @typescript-eslint/no-explicit-any */
import { Link } from 'react-router-dom'

import { ErrorState, Skeleton } from '@/components/ui'

import { useInbox } from './api'
import { PageTitle } from './OverviewPage'
import { SpeakingReview } from './SpeakingReview'
import { GymAttempt } from './StudentPage'
import { useSchoolId } from './useSchoolId'

/** Everything waiting for the teacher, in one list. */
export function InboxPage() {
  const schoolId = useSchoolId()
  const query = useInbox(schoolId)
  if (query.isPending) return <Skeleton className="h-96" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const d = query.data
  const requests = d.access_pending + d.course_requests
  const empty = !requests && !d.gym.length && !d.speaking.length
  return (
    <div className="flex flex-col gap-5">
      <PageTitle
        title="Tekshirish"
        sub="Ko‘rib chiqishingiz kerak bo‘lgan hamma narsa: so‘rovlar, Gym javoblari va speaking."
      />
      {empty && <p className="card p-8 text-center text-ink-soft">Hammasi tekshirilgan 🎉</p>}
      {requests > 0 && (
        <Link
          to={`/admin/s/${schoolId}/requests`}
          className="card flex items-center gap-3 p-4 ring-2 ring-amber-300 hover:bg-amber-50"
        >
          <span className="text-2xl">🔔</span>
          <span className="flex-1 font-bold">
            {d.access_pending > 0 && `${d.access_pending} ta ilovaga kirish so‘rovi. `}
            {d.course_requests > 0 && `${d.course_requests} ta kursga yozilish so‘rovi.`}
          </span>
          <span className="text-sm font-bold text-brand-600">Ko‘rish →</span>
        </Link>
      )}
      {d.speaking.length > 0 && (
        <section className="card flex flex-col gap-2 p-5">
          <h2 className="text-lg font-extrabold">🎤 Speaking javoblari ({d.speaking.length})</h2>
          <p className="text-xs text-ink-soft">
            So‘nggi 14 kundagi, hali siz tekshirmagan javoblar. Bahoyingiz va izohingiz o‘quvchiga
            botda boradi.
            {!d.bot_running && ' Ovozni tinglash uchun bot ishlab turishi kerak.'}
          </p>
          {d.speaking.map((s, i) => (
            <SpeakingReview
              key={s.id}
              item={s}
              schoolId={schoolId}
              showStudent
              defaultOpen={i === 0}
            />
          ))}
        </section>
      )}
      {d.gym.length > 0 && (
        <section className="card flex flex-col gap-2 p-5">
          <h2 className="text-lg font-extrabold">🏋️ Gym: original fikrlar ({d.gym.length})</h2>
          <p className="text-xs text-ink-soft">
            Bu javoblarda o‘quvchi tayyor ro‘yxatda yo‘q fikr yozgan — tizim uni ustoz ko‘rishi
            uchun belgilagan.
          </p>
          {d.gym.map((a) => (
            <div key={a.id} className="flex flex-col gap-1">
              <Link
                to={`/admin/s/${schoolId}/students/${a.student.id}`}
                className="px-1 text-xs font-bold text-brand-600"
              >
                {a.student.name} {a.student.group ? `(${a.student.group})` : ''} →
              </Link>
              <GymAttempt attempt={a} schoolId={schoolId} defaultOpen={false} />
            </div>
          ))}
        </section>
      )}
    </div>
  )
}
