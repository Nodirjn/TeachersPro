import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'

import { ErrorState, Skeleton } from '@/components/ui'

import { usePlatform, type PlatformData } from './api'
import { PageTitle, Stat } from './OverviewPage'

type SeriesKey = keyof PlatformData['series']

const SERIES: { key: SeriesKey; label: string }[] = [
  { key: 'active', label: 'Faol o‘quvchilar (kunlik)' },
  { key: 'new', label: 'Yangi o‘quvchilar' },
  { key: 'activities', label: 'Bajarilgan mashqlar' },
  { key: 'lessons', label: 'Tugatilgan darslar' },
  { key: 'speaking', label: 'Speaking javoblari' },
  { key: 'words', label: 'Beginner 1000 kunlari' },
  { key: 'reading', label: 'Reading sessiyalari' },
]

function dm(iso: string): string {
  const [, m, d] = iso.split('-')
  return `${d}.${m}`
}

/** One measure over 30 days: thin bars with a hover readout (one series, so no legend). */
function DailyBars({ days, values, label }: { days: string[]; values: number[]; label: string }) {
  const [hover, setHover] = useState<number | null>(null)
  const max = Math.max(1, ...values)
  const total = values.reduce((a, b) => a + b, 0)
  const W = 300
  const H = 80
  const step = W / values.length
  const bar = Math.max(2, step - 2) // 2px surface gap between bars
  const shown = hover ?? values.length - 1
  return (
    <section className="card p-4">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-bold">{label}</h3>
        <span className="text-xs text-ink-soft tabular-nums">30 kun: {total}</span>
      </div>
      <p className="text-xs text-ink-soft">
        <span className="font-semibold text-ink tabular-nums">{values[shown]}</span> ·{' '}
        {dm(days[shown])}
        {hover === null && ' (bugun)'}
      </p>
      <svg
        viewBox={`0 0 ${W} ${H + 14}`}
        className="mt-1 w-full"
        role="img"
        aria-label={`${label}: oxirgi 30 kun`}
        onMouseLeave={() => setHover(null)}
      >
        <line x1="0" x2={W} y1={H} y2={H} stroke="var(--color-line)" strokeWidth="1" />
        {values.map((v, i) => {
          const h = v ? Math.max(3, (v / max) * (H - 4)) : 0
          return (
            <g key={days[i]} onMouseEnter={() => setHover(i)}>
              {/* hit target taller than the bar */}
              <rect x={i * step} y={0} width={step} height={H} fill="transparent" />
              {h > 0 && (
                <rect
                  x={i * step + 1}
                  y={H - h}
                  width={bar}
                  height={h}
                  rx={Math.min(2, bar / 2)}
                  fill={hover === i ? 'var(--color-brand-700)' : 'var(--color-brand-500)'}
                />
              )}
            </g>
          )
        })}
        <text x="0" y={H + 12} fontSize="9" fill="var(--color-ink-soft)">
          {dm(days[0])}
        </text>
        <text x={W} y={H + 12} fontSize="9" textAnchor="end" fill="var(--color-ink-soft)">
          {dm(days[days.length - 1])}
        </text>
      </svg>
    </section>
  )
}

export function PlatformPage({ owner }: { owner: boolean }) {
  const query = usePlatform(owner)
  const navigate = useNavigate()
  if (!owner) return <Navigate to="/admin" replace />
  if (query.isPending) return <Skeleton className="h-96" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const d = query.data
  return (
    <div className="flex flex-col gap-4">
      <PageTitle title="Platforma" sub="Barcha maktablar · oxirgi 30 kun" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat value={d.totals.schools} label="Faol maktab" />
        <Stat value={d.totals.students} label="Tasdiqlangan o‘quvchi" />
        <Stat value={d.totals.active_week} label="Shu hafta faol" tone="text-emerald-600" />
        <Stat value={d.totals.new} label="30 kunda yangi" />
      </div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {SERIES.map((s) => (
          <DailyBars key={s.key} days={d.days} values={d.series[s.key]} label={s.label} />
        ))}
      </div>
      <section className="card overflow-x-auto p-2">
        <table className="w-full min-w-[44rem] text-sm">
          <thead className="text-left text-xs text-ink-soft">
            <tr>
              <th className="px-3 py-2">Maktab</th>
              <th className="px-3 py-2 text-right">O‘quvchi</th>
              <th className="px-3 py-2 text-right">Kutmoqda</th>
              <th className="px-3 py-2 text-right">Hafta faol</th>
              <th className="px-3 py-2 text-right">Yangi (30k)</th>
              <th className="px-3 py-2 text-right">Mashq</th>
              <th className="px-3 py-2 text-right">Speaking</th>
              <th className="px-3 py-2 text-right">So‘z kunlari</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line tabular-nums">
            {d.schools.map((s) => (
              <tr
                key={s.id}
                className="cursor-pointer hover:bg-brand-50"
                onClick={() => navigate(`/admin/s/${s.id}`)}
              >
                <td className="px-3 py-2.5">
                  <span className="font-bold">{s.name}</span>
                  {!s.active && <span className="ml-1 text-xs text-rose-600">o‘chirilgan</span>}
                  {s.bot_username && (
                    <span className="block text-xs text-ink-soft">@{s.bot_username}</span>
                  )}
                </td>
                <td className="px-3 py-2.5 text-right">{s.students}</td>
                <td className="px-3 py-2.5 text-right">{s.pending || '—'}</td>
                <td className="px-3 py-2.5 text-right font-bold">{s.active_week}</td>
                <td className="px-3 py-2.5 text-right">{s.new}</td>
                <td className="px-3 py-2.5 text-right">{s.activities}</td>
                <td className="px-3 py-2.5 text-right">{s.speaking}</td>
                <td className="px-3 py-2.5 text-right">{s.words}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  )
}
