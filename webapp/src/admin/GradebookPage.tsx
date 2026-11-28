import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { Download } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'

import { Button, ErrorState, Skeleton } from '@/components/ui'
import { api, getAccessToken } from '@/lib/api'

import { ago, useStudents } from './api'
import { PageTitle } from './OverviewPage'
import { useSchoolId } from './useSchoolId'

interface Gradebook {
  group: string
  columns: { key: string; label: string; kind: 'unit' | 'reading' }[]
  rows: {
    student: { id: number; name: string; group: string }
    last_seen_at: string | null
    lessons_done: number
    word_path_days: number
    speaking_average: number | null
    gym_average: number | null
    critical_stars: number
    cells: Record<string, { value?: number; status?: string; text: string }>
  }[]
}

const READING: Record<string, [string, string]> = {
  completed: ['✓', 'bg-emerald-100 text-emerald-700'],
  in_progress: ['…', 'bg-sky-100 text-sky-700'],
  assigned: ['—', 'bg-brand-50 text-ink-soft'],
  overdue: ['!', 'bg-rose-100 text-rose-700'],
}

function tone(value: number): string {
  if (value >= 100) return 'bg-emerald-100 text-emerald-800'
  if (value >= 50) return 'bg-amber-50 text-amber-800'
  if (value > 0) return 'bg-rose-50 text-rose-700'
  return 'text-ink-soft'
}

/** One class on one screen: units, reading tasks and the main numbers. */
export function GradebookPage() {
  const schoolId = useSchoolId()
  const navigate = useNavigate()
  const students = useStudents(schoolId)
  const groups = useMemo(
    () =>
      [...new Set((students.data ?? []).filter((s) => s.access === 'approved').map((s) => s.group))]
        .filter(Boolean)
        .sort(),
    [students.data],
  )
  const [picked, setPicked] = useState<string | null>(null)
  const group = picked ?? groups[0] ?? ''
  const query = useQuery({
    queryKey: ['admin', 'school', schoolId, 'gradebook', group],
    queryFn: () =>
      api<Gradebook>(`/admin/schools/${schoolId}/gradebook?group=${encodeURIComponent(group)}`),
    enabled: !students.isPending,
  })

  const exportCsv = async () => {
    const res = await fetch(
      `${import.meta.env.VITE_API_URL ?? ''}/api/v1/admin/schools/${schoolId}/gradebook?format=csv&group=${encodeURIComponent(group)}`,
      { headers: { Authorization: `Bearer ${getAccessToken() ?? ''}` } },
    )
    if (!res.ok) return
    const url = URL.createObjectURL(await res.blob())
    const a = document.createElement('a')
    a.href = url
    a.download = `jurnal-${group || 'hammasi'}.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1">
          <PageTitle
            title="Jurnal"
            sub="Sinf bo‘yicha: har bir unitdan necha foiz dars o‘tilgani, Reading vazifalari va asosiy ko‘rsatkichlar."
          />
        </div>
        <select
          value={group}
          onChange={(e) => setPicked(e.target.value)}
          className="rounded-2xl border-2 border-line bg-surface px-3 py-2.5 text-sm font-semibold"
          aria-label="Sinf"
        >
          {groups.map((g) => (
            <option key={g}>{g}</option>
          ))}
          <option value="">Barcha o‘quvchilar</option>
        </select>
        <Button variant="soft" className="w-auto py-2.5" onClick={() => void exportCsv()}>
          <Download size={16} /> Excel (CSV)
        </Button>
      </div>
      {(query.isPending || students.isPending) && <Skeleton className="h-64" />}
      {query.error && <ErrorState error={query.error} onRetry={query.refetch} />}
      {query.data && query.data.rows.length === 0 && (
        <p className="card p-8 text-center text-sm text-ink-soft">
          Bu sinfda tasdiqlangan o‘quvchi yo‘q.
        </p>
      )}
      {query.data && query.data.rows.length > 0 && (
        <div className="card overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-line text-ink-soft">
                <th className="sticky left-0 z-10 bg-surface px-4 py-3 text-sm">O‘quvchi</th>
                {query.data.columns.map((c) => (
                  <th
                    key={c.key}
                    className="max-w-28 px-2 py-3 align-bottom font-bold"
                    title={c.label}
                  >
                    <span className="line-clamp-3">{c.label}</span>
                  </th>
                ))}
                <th className="px-2 py-3">📚 Darslar</th>
                <th className="px-2 py-3">🌱 Kunlar</th>
                <th className="px-2 py-3">🎤 Speaking</th>
                <th className="px-2 py-3">🏋️ Gym</th>
                <th className="px-2 py-3">⭐</th>
                <th className="px-2 py-3">Oxirgi kirish</th>
              </tr>
            </thead>
            <tbody>
              {query.data.rows.map((r) => (
                <tr
                  key={r.student.id}
                  onClick={() => navigate(`/admin/s/${schoolId}/students/${r.student.id}`)}
                  className="cursor-pointer border-b border-line/60 last:border-0 hover:bg-brand-50"
                >
                  <td className="sticky left-0 bg-surface px-4 py-2.5 text-sm font-bold whitespace-nowrap">
                    {r.student.name}
                  </td>
                  {query.data.columns.map((c) => {
                    const cell = r.cells[c.key]
                    if (!cell)
                      return (
                        <td key={c.key} className="px-2 text-center text-ink-soft">
                          ·
                        </td>
                      )
                    if (c.kind === 'unit')
                      return (
                        <td key={c.key} className="px-1 py-1 text-center">
                          <span
                            className={clsx(
                              'block rounded-md px-1 py-1 font-bold tabular-nums',
                              tone(cell.value ?? 0),
                            )}
                            title={`${cell.text} dars`}
                          >
                            {cell.value}%
                          </span>
                        </td>
                      )
                    const [mark, cls] = READING[cell.status ?? 'assigned']
                    return (
                      <td key={c.key} className="px-1 py-1 text-center">
                        <span
                          className={clsx('block rounded-md px-1 py-1 font-bold', cls)}
                          title={`${cell.text} sahifa`}
                        >
                          {mark} {cell.text}
                        </span>
                      </td>
                    )
                  })}
                  <td className="px-2 text-center tabular-nums">{r.lessons_done}</td>
                  <td className="px-2 text-center tabular-nums">{r.word_path_days}</td>
                  <td className="px-2 text-center tabular-nums">{r.speaking_average ?? '—'}</td>
                  <td className="px-2 text-center tabular-nums">
                    {r.gym_average != null ? `${r.gym_average}%` : '—'}
                  </td>
                  <td className="px-2 text-center tabular-nums">{r.critical_stars}</td>
                  <td className="px-2 whitespace-nowrap text-ink-soft">{ago(r.last_seen_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-ink-soft">
        Unit kataklari: o‘tilgan darslar foizi (yashil — tugatilgan). Reading: ✓ bajardi, …
        o‘qiyapti, ! muddati o‘tdi.
      </p>
    </div>
  )
}
