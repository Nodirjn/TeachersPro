import clsx from 'clsx'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'

import { ErrorState, Segmented, Skeleton } from '@/components/ui'

import { useSchoolId } from './useSchoolId'
import { ago, useStudents, type StudentRow } from './api'
import { PageTitle } from './OverviewPage'

type Filter = 'approved' | 'pending' | 'rejected'
type SortKey = keyof Pick<
  StudentRow,
  | 'name'
  | 'group'
  | 'last_seen_at'
  | 'lessons_done'
  | 'word_path_days'
  | 'words_seen'
  | 'speaking_days'
  | 'speaking_average'
  | 'gym_average'
  | 'critical_stars'
  | 'battle_points'
>

const COLUMNS: { key: SortKey; label: string; title?: string; render?(s: StudentRow): string }[] = [
  { key: 'group', label: 'Sinf' },
  { key: 'last_seen_at', label: 'Oxirgi kirish', render: (s) => ago(s.last_seen_at) },
  { key: 'lessons_done', label: '📚 Darslar', title: 'Tugatilgan darslar' },
  { key: 'word_path_days', label: '🌱 Kunlar', title: 'Beginner 1000: o‘tilgan kunlar' },
  {
    key: 'words_seen',
    label: '🔤 So‘zlar',
    title: 'O‘yinlarda ko‘rilgan so‘zlar (to‘g‘ri javoblar %)',
    render: (s) => `${s.words_seen}${s.words_accuracy != null ? ` · ${s.words_accuracy}%` : ''}`,
  },
  {
    key: 'speaking_days',
    label: '🎤 Speaking',
    title: 'Kunlar soni · o‘rtacha ball (10 dan)',
    render: (s) =>
      `${s.speaking_days}${s.speaking_average != null ? ` · ${s.speaking_average}` : ''}`,
  },
  {
    key: 'gym_average',
    label: '🏋️ Gym',
    title: 'Urinishlar · o‘rtacha %',
    render: (s) => (s.gym_attempts ? `${s.gym_attempts} · ${s.gym_average}%` : '—'),
  },
  { key: 'critical_stars', label: '⭐ Yulduz', title: 'Detective va Debate yulduzlari' },
  {
    key: 'battle_points',
    label: '⚔️ Battle',
    title: 'Ochko · g‘alabalar',
    render: (s) => (s.battles ? `${s.battle_points} · ${s.battle_wins}🏆` : '—'),
  },
]

export function StudentsPage() {
  const schoolId = useSchoolId()
  const navigate = useNavigate()
  const query = useStudents(schoolId)
  const [filter, setFilter] = useState<Filter>('approved')
  const [search, setSearch] = useState('')
  const [group, setGroup] = useState('')
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'name', desc: false })

  const rows = useMemo(() => query.data ?? [], [query.data])
  const groups = useMemo(
    () => [...new Set(rows.map((r) => r.group).filter(Boolean))].sort(),
    [rows],
  )
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = rows.filter(
      (r) =>
        (filter === 'pending' ? r.access === 'pending' : r.access === filter) &&
        (!group || r.group === group) &&
        (!q || `${r.name} ${r.username ?? ''} ${r.telegram_name}`.toLowerCase().includes(q)),
    )
    const dir = sort.desc ? -1 : 1
    return [...list].sort((a, b) => {
      const x = a[sort.key] ?? ''
      const y = b[sort.key] ?? ''
      return (
        (typeof x === 'number' && typeof y === 'number'
          ? x - y
          : String(x).localeCompare(String(y))) * dir
      )
    })
  }, [rows, filter, group, search, sort])

  if (query.isPending) return <Skeleton className="h-96" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />

  const count = (f: Filter) => rows.filter((r) => r.access === f).length
  const toggle = (key: SortKey) =>
    setSort((s) => ({ key, desc: s.key === key ? !s.desc : key !== 'name' && key !== 'group' }))

  return (
    <div>
      <PageTitle
        title="O‘quvchilar"
        sub="Ustunni bosib saralang, qatorni bosib batafsil ko‘ring."
      />
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="lg:w-[28rem]">
          <Segmented<Filter>
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'approved', label: `Tasdiqlangan (${count('approved')})` },
              { value: 'pending', label: `Kutayotgan (${count('pending')})` },
              { value: 'rejected', label: `Rad etilgan (${count('rejected')})` },
            ]}
          />
        </div>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Ism yoki @username…"
          className="flex-1 rounded-2xl border-2 border-line bg-surface px-3.5 py-2.5 text-sm outline-none focus:border-brand-400"
        />
        {groups.length > 0 && (
          <select
            value={group}
            onChange={(e) => setGroup(e.target.value)}
            className="rounded-2xl border-2 border-line bg-surface px-3 py-2.5 text-sm"
            aria-label="Sinf"
          >
            <option value="">Barcha sinflar</option>
            {groups.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        )}
      </div>

      {shown.length === 0 ? (
        <div className="card p-8 text-center text-sm text-ink-soft">
          Bu ro‘yxatda hech kim yo‘q.
        </div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[56rem] text-left text-sm">
            <thead>
              <tr className="border-b border-line text-xs text-ink-soft">
                <Th
                  label="O‘quvchi"
                  active={sort.key === 'name'}
                  desc={sort.desc}
                  onClick={() => toggle('name')}
                />
                {COLUMNS.map((c) => (
                  <Th
                    key={c.key}
                    label={c.label}
                    title={c.title}
                    active={sort.key === c.key}
                    desc={sort.desc}
                    onClick={() => toggle(c.key)}
                  />
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((s) => (
                <tr
                  key={s.id}
                  onClick={() => navigate(`/admin/s/${schoolId}/students/${s.id}`)}
                  className="cursor-pointer border-b border-line/60 last:border-0 hover:bg-brand-50"
                >
                  <td className="px-4 py-3">
                    <p className="font-bold">
                      {s.name}
                      {s.gym_to_review > 0 && (
                        <span className="ml-2 rounded-full bg-brand-500 px-2 py-0.5 text-[10px] font-extrabold text-white">
                          {s.gym_to_review} tekshirish
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-ink-soft">
                      {s.telegram_name}
                      {s.username ? ` · @${s.username}` : ''}
                    </p>
                  </td>
                  {COLUMNS.map((c) => (
                    <td key={c.key} className="px-3 py-3 whitespace-nowrap tabular-nums">
                      {c.render ? c.render(s) : String(s[c.key] ?? '—') || '—'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function Th({
  label,
  title,
  active,
  desc,
  onClick,
}: {
  label: string
  title?: string
  active: boolean
  desc: boolean
  onClick(): void
}) {
  return (
    <th className="px-3 py-3 first:px-4">
      <button
        type="button"
        title={title}
        onClick={onClick}
        className={clsx('font-bold whitespace-nowrap', active && 'text-brand-700')}
      >
        {label} {active ? (desc ? '↓' : '↑') : ''}
      </button>
    </th>
  )
}
