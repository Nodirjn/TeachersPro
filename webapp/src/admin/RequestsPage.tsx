import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router-dom'

import { Button, ErrorState, Skeleton } from '@/components/ui'
import { post } from '@/lib/api'

import { useSchoolId } from './useSchoolId'
import { adminKeys, ago, useCourseRequests, useStudents } from './api'
import { PageTitle } from './OverviewPage'

/** Students waiting to use the app, and requests to join a course. */
export function RequestsPage() {
  const schoolId = useSchoolId()
  const students = useStudents(schoolId)
  const courseRequests = useCourseRequests(schoolId)
  const client = useQueryClient()
  const [busy, setBusy] = useState<string | null>(null)
  const [days, setDays] = useState<Record<number, string>>({})

  const run = async (key: string, path: string, body?: unknown) => {
    setBusy(key)
    try {
      await post(path, body)
    } catch {
      /* already decided (e.g. in the bot): the list refreshes below */
    } finally {
      setBusy(null)
      void client.invalidateQueries({ queryKey: adminKeys.school(schoolId) })
    }
  }

  if (students.isPending || courseRequests.isPending) return <Skeleton className="h-96" />
  if (students.error) return <ErrorState error={students.error} onRetry={students.refetch} />
  if (courseRequests.error)
    return <ErrorState error={courseRequests.error} onRetry={courseRequests.refetch} />

  const waiting = students.data
    .filter((s) => s.access === 'pending')
    .sort((a, b) => String(a.requested_at).localeCompare(String(b.requested_at)))

  return (
    <div className="flex flex-col gap-6">
      <PageTitle
        title="So‘rovlar"
        sub="Botdagi tugmalar bilan bir xil: kim birinchi qaror qilsa, o‘sha amal qiladi."
      />

      <section>
        <h2 className="mb-2 px-1 font-extrabold">📱 Ilovadan foydalanish ({waiting.length})</h2>
        {waiting.length === 0 && (
          <p className="card p-6 text-center text-sm text-ink-soft">
            Kutilayotgan so‘rovlar yo‘q ✅
          </p>
        )}
        <div className="grid gap-3 md:grid-cols-2">
          {waiting.map((s) => (
            <div key={s.id} className="card flex flex-col gap-3 p-4 ring-2 ring-amber-300">
              <Link to={`/admin/s/${schoolId}/students/${s.id}`} className="min-w-0">
                <p className="truncate text-lg font-extrabold">{s.name}</p>
                <p className="truncate text-sm text-ink-soft">
                  🏫 {s.group || '—'} · {s.telegram_name}
                  {s.username ? ` (@${s.username})` : ''}
                </p>
                <p className="text-xs text-ink-soft">{ago(s.requested_at)}</p>
              </Link>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="soft"
                  disabled={busy === `a${s.id}`}
                  onClick={() =>
                    void run(
                      `a${s.id}`,
                      `/admin/schools/${schoolId}/students/${s.id}/access/reject`,
                    )
                  }
                >
                  ❌ Rad etish
                </Button>
                <Button
                  disabled={busy === `a${s.id}`}
                  onClick={() =>
                    void run(
                      `a${s.id}`,
                      `/admin/schools/${schoolId}/students/${s.id}/access/approve`,
                    )
                  }
                >
                  ✅ Qabul qilish
                </Button>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h2 className="mb-2 px-1 font-extrabold">
          📚 Kursga yozilish ({courseRequests.data.length})
        </h2>
        {courseRequests.data.length === 0 && (
          <p className="card p-6 text-center text-sm text-ink-soft">Kursga so‘rovlar yo‘q ✅</p>
        )}
        <div className="grid gap-3 md:grid-cols-2">
          {courseRequests.data.map((r) => (
            <div key={r.id} className="card flex flex-col gap-3 p-4">
              <div>
                <p className="font-extrabold">{r.student.name}</p>
                <p className="text-sm text-ink-soft">
                  → <b>{r.course.title}</b> · {ago(r.created_at)}
                </p>
              </div>
              <label className="flex items-center gap-2 text-sm">
                Muddat (kun):
                <input
                  value={days[r.id] ?? ''}
                  onChange={(e) =>
                    setDays((d) => ({ ...d, [r.id]: e.target.value.replace(/\D/g, '') }))
                  }
                  placeholder="bo‘sh = cheksiz"
                  className="w-36 rounded-xl border-2 border-line bg-surface px-2 py-1.5"
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="soft"
                  disabled={busy === `c${r.id}`}
                  onClick={() =>
                    void run(
                      `c${r.id}`,
                      `/admin/schools/${schoolId}/course-requests/${r.id}/reject`,
                      {},
                    )
                  }
                >
                  ❌ Rad etish
                </Button>
                <Button
                  disabled={busy === `c${r.id}`}
                  onClick={() =>
                    void run(
                      `c${r.id}`,
                      `/admin/schools/${schoolId}/course-requests/${r.id}/approve`,
                      {
                        days: days[r.id] ? Number(days[r.id]) : null,
                      },
                    )
                  }
                >
                  ✅ Tasdiqlash
                </Button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
