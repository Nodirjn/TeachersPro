import { useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'

import { ErrorState, Skeleton } from '@/components/ui'
import { patch } from '@/lib/api'

import { useSchoolId } from './useSchoolId'
import { ago, useOverview, type StudentRow } from './api'

export function Stat({
  value,
  label,
  tone,
}: {
  value: number | string
  label: string
  tone?: string
}) {
  return (
    <div className="card flex flex-col gap-1 p-4">
      <p className={`text-3xl font-extrabold tabular-nums ${tone ?? 'text-brand-700'}`}>{value}</p>
      <p className="text-sm text-ink-soft">{label}</p>
    </div>
  )
}

export function PageTitle({ title, sub }: { title: string; sub?: string }) {
  return (
    <div className="mb-5">
      <h1 className="text-2xl font-extrabold">{title}</h1>
      {sub && <p className="text-sm text-ink-soft">{sub}</p>}
    </div>
  )
}

function StudentList({
  rows,
  empty,
  schoolId,
}: {
  rows: StudentRow[]
  empty: string
  schoolId: number
}) {
  if (!rows.length) return <p className="px-1 text-sm text-ink-soft">{empty}</p>
  return (
    <ul className="flex flex-col divide-y divide-line">
      {rows.map((s) => (
        <li key={s.id}>
          <Link
            to={`/admin/s/${schoolId}/students/${s.id}`}
            className="flex items-center gap-3 rounded-xl px-2 py-2.5 hover:bg-brand-50"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate font-bold">{s.name}</span>
              <span className="text-xs text-ink-soft">
                {s.group || '—'} · {ago(s.last_seen_at)}
              </span>
            </span>
            <span className="text-right text-xs text-ink-soft tabular-nums">
              📚 {s.lessons_done} · 🌱 {s.word_path_days} · 🎤 {s.speaking_days}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  )
}

export function AutoMessages({
  schoolId,
  reminders,
  weekly,
}: {
  schoolId: number
  reminders: boolean
  weekly: boolean
}) {
  const client = useQueryClient()
  const save = async (body: Record<string, boolean>) => {
    await patch(`/admin/schools/${schoolId}/settings`, body)
    await client.invalidateQueries({ queryKey: ['admin'] })
  }
  return (
    <section className="card flex flex-col gap-2 p-5 text-sm">
      <h2 className="font-extrabold">🤖 Avtomatik xabarlar (bot orqali, 9:00–21:00)</h2>
      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          checked={reminders}
          onChange={(e) => void save({ reminders_enabled: e.target.checked })}
          className="mt-0.5"
        />
        <span>
          <b>Eslatmalar o‘quvchilarga</b> — 3 kun kirmagan o‘quvchiga muloyim eslatma (keyin 7, 14
          va 21-kunda), Reading vazifasi muddatidan 1 kun oldin eslatma.
        </span>
      </label>
      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          checked={weekly}
          onChange={(e) => void save({ weekly_report: e.target.checked })}
          className="mt-0.5"
        />
        <span>
          <b>Haftalik hisobot sizga</b> — har dushanba ertalab: kim faol, kim kirmagan, nimalar
          tekshirilishi kerak.
        </span>
      </label>
    </section>
  )
}

export function OverviewPage() {
  const schoolId = useSchoolId()
  const query = useOverview(schoolId)
  if (query.isPending) return <Skeleton className="h-96" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const d = query.data
  const base = `/admin/s/${schoolId}`
  return (
    <div>
      <PageTitle
        title={d.school.name}
        sub={d.school.bot_username ? `@${d.school.bot_username}` : 'Bot ma’lumoti hali yo‘q'}
      />
      {(d.pending > 0 || d.course_requests > 0) && (
        <Link
          to={`${base}/requests`}
          className="card mb-4 flex items-center gap-3 p-4 ring-2 ring-amber-300 hover:bg-amber-50"
        >
          <span className="text-2xl">🔔</span>
          <span className="flex-1 font-bold">
            {d.pending > 0 && `${d.pending} ta o‘quvchi ilovaga kirishni kutyapti. `}
            {d.course_requests > 0 && `${d.course_requests} ta kursga yozilish so‘rovi.`}
          </span>
          <span className="text-sm font-bold text-brand-600">Ko‘rish →</span>
        </Link>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat value={d.students} label="Tasdiqlangan o‘quvchi" />
        <Stat value={d.active_week} label="Shu hafta faol" tone="text-emerald-600" />
        <Stat value={d.lessons_done} label="Tugatilgan darslar" />
        <Stat value={d.speaking_days} label="Speaking kunlari" />
      </div>
      {d.gym_to_review > 0 && (
        <p className="mt-3 text-sm text-ink-soft">
          🏋️ Gym’da {d.gym_to_review} ta javob tekshiruvni kutyapti (o‘quvchi sahifasida).
        </p>
      )}
      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <section className="card p-4">
          <h2 className="mb-2 px-2 font-extrabold">🏆 Eng faol o‘quvchilar</h2>
          <StudentList rows={d.top} empty="Hali o‘quvchilar yo‘q." schoolId={schoolId} />
        </section>
        <section className="card p-4">
          <h2 className="mb-2 px-2 font-extrabold">😴 7 kundan beri kirmaganlar</h2>
          <StudentList rows={d.inactive} empty="Hamma faol 🎉" schoolId={schoolId} />
        </section>
      </div>
    </div>
  )
}
