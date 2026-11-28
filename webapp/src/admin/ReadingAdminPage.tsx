import { useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { Download, Trash2, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'

import { Button, ErrorState, ProgressBar, Segmented, Skeleton } from '@/components/ui'
import { api, ApiError, getAccessToken, post } from '@/lib/api'

import { ago, date } from './api'
import { BookCover } from '@/reading/Cover'

import { BookQuizEditor, type BookQuestion } from './BookQuizEditor'
import { PageTitle } from './OverviewPage'
import { useSchoolId } from './useSchoolId'

interface Material {
  id: number
  title: string
  author: string
  level: string
  total_pages: number
  file_size: number
  active: boolean
  created_at: string | null
  readers?: number
  finished?: number
  quiz?: BookQuestion[]
}

type Status = 'assigned' | 'in_progress' | 'completed' | 'overdue'

interface Assignment {
  id: number
  material: Material
  group: string | null
  student: { id: number; name: string } | null
  start_page: number
  end_page: number
  min_minutes: number
  deadline: string | null
  note: string
  students: number
  counts: Record<Status, number>
}

interface AssignmentDetail extends Assignment {
  rows: {
    student: { id: number; name: string; group: string }
    status: Status
    pages_viewed: number
    pages_total: number
    active_seconds: number
    min_seconds: number
    started_at: string | null
    last_activity_at: string | null
    completed_at: string | null
  }[]
}

const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1']
const STATUS: Record<Status, [string, string]> = {
  assigned: ['Boshlanmagan', 'bg-brand-100 text-brand-700'],
  in_progress: ['O‘qiyapti', 'bg-sky-100 text-sky-700'],
  completed: ['Bajardi', 'bg-emerald-100 text-emerald-700'],
  overdue: ['Muddati o‘tdi', 'bg-rose-100 text-rose-700'],
}
const field =
  'rounded-2xl border-2 border-line bg-surface px-3.5 py-2.5 text-sm outline-none focus:border-brand-400'

const base = (schoolId: number) => `/admin/schools/${schoolId}/reading`

function useMaterials(schoolId: number) {
  return useQuery({
    queryKey: ['admin', 'school', schoolId, 'reading', 'materials'],
    queryFn: () => api<Material[]>(`${base(schoolId)}/materials`),
  })
}

function useAssignments(schoolId: number) {
  return useQuery({
    queryKey: ['admin', 'school', schoolId, 'reading', 'assignments'],
    queryFn: () =>
      api<{
        assignments: Assignment[]
        groups: string[]
        students: { id: number; name: string; group: string }[]
      }>(`${base(schoolId)}/assignments`),
    refetchInterval: 30_000,
  })
}

function mins(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

async function download(path: string, name: string) {
  const res = await fetch(`${import.meta.env.VITE_API_URL ?? ''}/api/v1${path}`, {
    headers: { Authorization: `Bearer ${getAccessToken() ?? ''}` },
  })
  if (!res.ok) return
  const url = URL.createObjectURL(await res.blob())
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** Reading: PDFs, assignments to classes or students, and their progress. */
export function ReadingAdminPage() {
  const schoolId = useSchoolId()
  const [tab, setTab] = useState<'assignments' | 'materials'>('materials')
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1">
          <PageTitle
            title="Reading"
            sub="Yuklangan barcha kitoblar o‘quvchilarga Kutubxonada ko‘rinadi. Vazifa sifatida berilsa, sahifalar va minimal vaqt bilan kuzatiladi."
          />
        </div>
        <Button
          variant="soft"
          className="w-auto py-2"
          onClick={() => void download(`${base(schoolId)}/export.csv`, 'reading-progress.csv')}
        >
          <Download size={16} /> CSV
        </Button>
      </div>
      <div className="max-w-sm">
        <Segmented<'assignments' | 'materials'>
          value={tab}
          onChange={setTab}
          options={[
            { value: 'materials', label: 'Kitoblar (PDF)' },
            { value: 'assignments', label: 'Vazifalar' },
          ]}
        />
      </div>
      {tab === 'assignments' ? (
        <Assignments schoolId={schoolId} />
      ) : (
        <Materials schoolId={schoolId} />
      )}
      <p className="text-xs text-ink-soft">
        Tizim sahifalar ekranda ko‘rinib turgani va faol o‘qish vaqtini qayd etadi. Bu o‘qish
        faolligining ko‘rsatkichi, matn tushunilganining isboti emas.
      </p>
    </div>
  )
}

function Materials({ schoolId }: { schoolId: number }) {
  const query = useMaterials(schoolId)
  const client = useQueryClient()
  const file = useRef<HTMLInputElement>(null)
  const [title, setTitle] = useState('')
  const [author, setAuthor] = useState('')
  const [level, setLevel] = useState('B1')
  const [picked, setPicked] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const refresh = () =>
    client.invalidateQueries({ queryKey: ['admin', 'school', schoolId, 'reading'] })

  const upload = async () => {
    if (!picked) return
    setBusy(true)
    setMessage(null)
    const form = new FormData()
    form.append('file', picked)
    form.append('title', title.trim() || picked.name.replace(/\.pdf$/i, ''))
    form.append('author', author.trim())
    form.append('level', level)
    try {
      const res = await fetch(
        `${import.meta.env.VITE_API_URL ?? ''}/api/v1${base(schoolId)}/materials`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${getAccessToken() ?? ''}` },
          body: form,
        },
      )
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(typeof body.detail === 'string' ? body.detail : 'Xatolik')
      setMessage({ ok: true, text: `✅ "${body.title}" yuklandi: ${body.total_pages} sahifa.` })
      setTitle('')
      setAuthor('')
      setPicked(null)
      if (file.current) file.current.value = ''
      await refresh()
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : 'Xatolik' })
    } finally {
      setBusy(false)
    }
  }

  const toggle = async (m: Material) => {
    await api(`${base(schoolId)}/materials/${m.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ active: !m.active }),
    })
    await refresh()
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[22rem_1fr]">
      <section className="card flex flex-col gap-3 self-start p-5">
        <h2 className="text-lg font-extrabold">📤 PDF yuklash</h2>
        <label
          className={clsx(
            'flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed p-5 text-center text-sm',
            picked ? 'border-brand-400 bg-brand-50' : 'border-line',
          )}
        >
          <Upload className="text-brand-500" />
          {picked ? (
            <span className="font-bold break-all">{picked.name}</span>
          ) : (
            <span className="text-ink-soft">PDF faylni tanlang (40 MB gacha)</span>
          )}
          <input
            ref={file}
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null
              setPicked(f)
              if (f && !title) setTitle(f.name.replace(/\.pdf$/i, ''))
            }}
          />
        </label>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Nomi"
          className={field}
        />
        <input
          value={author}
          onChange={(e) => setAuthor(e.target.value)}
          placeholder="Muallif"
          className={field}
        />
        <select
          value={level}
          onChange={(e) => setLevel(e.target.value)}
          className={field}
          aria-label="Daraja"
        >
          {LEVELS.map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
        <p className="text-xs text-ink-soft">Sahifalar soni avtomatik aniqlanadi.</p>
        <Button disabled={!picked || busy} onClick={() => void upload()}>
          {busy ? 'Yuklanmoqda…' : 'Yuklash'}
        </Button>
        {message && (
          <p
            className={clsx(
              'rounded-2xl p-3 text-sm',
              message.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700',
            )}
          >
            {message.text}
          </p>
        )}
      </section>
      <section className="flex flex-col gap-2">
        {query.isPending && <Skeleton className="h-40" />}
        {query.error && <ErrorState error={query.error} onRetry={query.refetch} />}
        {query.data?.length === 0 && (
          <p className="card p-6 text-center text-sm text-ink-soft">Hali kitob yuklanmagan.</p>
        )}
        {query.data?.map((m) => (
          <MaterialRow
            key={m.id}
            material={m}
            schoolId={schoolId}
            onToggle={() => void toggle(m)}
            onSaved={() => void refresh()}
          />
        ))}
      </section>
    </div>
  )
}

function MaterialRow({
  material: m,
  schoolId,
  onToggle,
  onSaved,
}: {
  material: Material
  schoolId: number
  onToggle(): void
  onSaved(): void
}) {
  const [editing, setEditing] = useState(false)
  const [quiz, setQuiz] = useState(false)
  const [title, setTitle] = useState(m.title)
  const [author, setAuthor] = useState(m.author)
  const [level, setLevel] = useState(m.level)
  const [busy, setBusy] = useState(false)

  const save = async () => {
    setBusy(true)
    try {
      await api(`${base(schoolId)}/materials/${m.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: title.trim(), author: author.trim(), level }),
      })
      setEditing(false)
      onSaved()
    } finally {
      setBusy(false)
    }
  }

  if (editing)
    return (
      <div className="card flex flex-col gap-2 p-4 ring-2 ring-brand-300">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Nomi"
          className={field}
        />
        <div className="grid grid-cols-[1fr_6rem] gap-2">
          <input
            value={author}
            onChange={(e) => setAuthor(e.target.value)}
            placeholder="Muallif"
            className={field}
          />
          <select
            value={level}
            onChange={(e) => setLevel(e.target.value)}
            className={field}
            aria-label="Daraja"
          >
            {LEVELS.map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </div>
        <div className="flex gap-2">
          <Button
            className="w-auto py-2"
            disabled={busy || !title.trim()}
            onClick={() => void save()}
          >
            Saqlash
          </Button>
          <Button className="w-auto py-2" variant="soft" onClick={() => setEditing(false)}>
            Bekor qilish
          </Button>
        </div>
      </div>
    )

  if (quiz)
    return (
      <div className="card p-3">
        <p className="mb-2 px-1 font-extrabold">{m.title}</p>
        <BookQuizEditor
          url={`${base(schoolId)}/materials/${m.id}/quiz`}
          initial={m.quiz ?? []}
          onDone={() => {
            setQuiz(false)
            onSaved()
          }}
        />
      </div>
    )

  return (
    <div className={clsx('card flex items-center gap-3 p-4', !m.active && 'opacity-60')}>
      <BookCover path={`${base(schoolId)}/materials/${m.id}/cover`} className="h-[72px] w-[52px]" />
      <div className="min-w-0 flex-1">
        <p className="truncate font-extrabold">{m.title}</p>
        <p className="text-xs text-ink-soft">
          {m.author ? `${m.author} · ` : ''}
          {m.level} · {m.total_pages} sahifa · {(m.file_size / 1024 / 1024).toFixed(1)} MB
          {m.active ? '' : ' · arxivda (o‘quvchilar ko‘rmaydi)'}
        </p>
        {(m.readers ?? 0) > 0 && (
          <p className="text-xs font-bold text-emerald-700">
            📖 Kutubxonadan o‘qiyotganlar: {m.readers} · tugatganlar: {m.finished}
          </p>
        )}
      </div>
      <button
        type="button"
        onClick={() => setEditing(true)}
        className="text-xs font-bold text-brand-600"
      >
        Tahrirlash
      </button>
      <button
        type="button"
        onClick={() => setQuiz(true)}
        className="text-xs font-bold text-brand-600"
      >
        Test{m.quiz?.length ? ` (${m.quiz.length})` : ''}
      </button>
      <button
        type="button"
        onClick={() => void download(`${base(schoolId)}/materials/${m.id}/file`, `${m.title}.pdf`)}
        className="text-xs font-bold text-brand-600"
      >
        Ko‘rish
      </button>
      <button
        type="button"
        onClick={onToggle}
        className={clsx('text-xs font-bold', m.active ? 'text-rose-600' : 'text-emerald-700')}
      >
        {m.active ? 'Arxivlash' : 'Qaytarish'}
      </button>
    </div>
  )
}

function Assignments({ schoolId }: { schoolId: number }) {
  const query = useAssignments(schoolId)
  const materials = useMaterials(schoolId)
  const client = useQueryClient()
  const [materialId, setMaterialId] = useState('')
  const [target, setTarget] = useState<'group' | 'student'>('group')
  const [group, setGroup] = useState('')
  const [studentId, setStudentId] = useState('')
  const [from, setFrom] = useState('1')
  const [to, setTo] = useState('')
  const [minutes, setMinutes] = useState('20')
  const [deadline, setDeadline] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const refresh = () =>
    client.invalidateQueries({ queryKey: ['admin', 'school', schoolId, 'reading'] })

  if (query.isPending) return <Skeleton className="h-64" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const active = (materials.data ?? []).filter((m) => m.active)
  const material = active.find((m) => String(m.id) === materialId)

  const create = async () => {
    setBusy(true)
    setError('')
    try {
      await post(`${base(schoolId)}/assignments`, {
        material_id: Number(materialId),
        group: target === 'group' ? group : null,
        student_id: target === 'student' ? Number(studentId) : null,
        start_page: Number(from),
        end_page: Number(to || material?.total_pages),
        min_minutes: Number(minutes),
        deadline: deadline || null,
        note,
      })
      setNote('')
      await refresh()
    } catch (e) {
      setError(e instanceof ApiError ? e.detail : 'Xatolik')
    } finally {
      setBusy(false)
    }
  }
  const remove = async (a: Assignment) => {
    if (!window.confirm(`"${a.material.title}" vazifasi olib tashlansinmi? Natijalar saqlanadi.`))
      return
    await api(`${base(schoolId)}/assignments/${a.id}`, { method: 'DELETE' })
    await refresh()
  }

  const ready =
    material && Number(minutes) > 0 && Number(from) >= 1 && (target === 'group' ? group : studentId)

  return (
    <div className="grid gap-4 lg:grid-cols-[22rem_1fr]">
      <section className="card flex flex-col gap-3 self-start p-5">
        <h2 className="text-lg font-extrabold">➕ Yangi vazifa</h2>
        {active.length === 0 ? (
          <p className="text-sm text-ink-soft">Avval “Kitoblar (PDF)” bo‘limida PDF yuklang.</p>
        ) : (
          <>
            <select
              value={materialId}
              onChange={(e) => {
                setMaterialId(e.target.value)
                const m = active.find((x) => String(x.id) === e.target.value)
                setFrom('1')
                setTo(m ? String(m.total_pages) : '')
              }}
              className={field}
              aria-label="Kitob"
            >
              <option value="">Kitobni tanlang…</option>
              {active.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title} · {m.level} · {m.total_pages} bet
                </option>
              ))}
            </select>
            <Segmented<'group' | 'student'>
              value={target}
              onChange={setTarget}
              options={[
                { value: 'group', label: 'Sinfga' },
                { value: 'student', label: 'O‘quvchiga' },
              ]}
            />
            {target === 'group' ? (
              <select
                value={group}
                onChange={(e) => setGroup(e.target.value)}
                className={field}
                aria-label="Sinf"
              >
                <option value="">Sinfni tanlang…</option>
                {query.data.groups.map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </select>
            ) : (
              <select
                value={studentId}
                onChange={(e) => setStudentId(e.target.value)}
                className={field}
                aria-label="O‘quvchi"
              >
                <option value="">O‘quvchini tanlang…</option>
                {query.data.students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} {s.group ? `(${s.group})` : ''}
                  </option>
                ))}
              </select>
            )}
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1 text-xs font-bold">
                Sahifadan
                <input
                  value={from}
                  onChange={(e) => setFrom(e.target.value.replace(/\D/g, ''))}
                  className={field}
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-bold">
                Sahifagacha{material ? ` (≤ ${material.total_pages})` : ''}
                <input
                  value={to}
                  onChange={(e) => setTo(e.target.value.replace(/\D/g, ''))}
                  className={field}
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-bold">
                Minimal vaqt (daqiqa)
                <input
                  value={minutes}
                  onChange={(e) => setMinutes(e.target.value.replace(/\D/g, ''))}
                  className={field}
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-bold">
                Muddat
                <input
                  type="date"
                  value={deadline}
                  onChange={(e) => setDeadline(e.target.value)}
                  className={field}
                />
              </label>
            </div>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              placeholder="Izoh (ixtiyoriy): o‘quvchi ko‘radi"
              className={field}
            />
            <Button disabled={!ready || busy} onClick={() => void create()}>
              Vazifani berish
            </Button>
            {error && <p className="text-sm text-rose-600">{error}</p>}
          </>
        )}
      </section>
      <section className="flex flex-col gap-3">
        {query.data.assignments.length === 0 && (
          <p className="card p-6 text-center text-sm text-ink-soft">Hali vazifa berilmagan.</p>
        )}
        {query.data.assignments.map((a) => {
          const done = a.students ? Math.round((a.counts.completed / a.students) * 100) : 0
          return (
            <div key={a.id} className="card flex flex-col gap-2 p-4">
              <div className="flex items-start gap-3">
                <Link to={`/admin/s/${schoolId}/reading/${a.id}`} className="min-w-0 flex-1">
                  <p className="truncate font-extrabold hover:text-brand-700">{a.material.title}</p>
                  <p className="text-xs text-ink-soft">
                    {a.group ? `🏫 ${a.group}` : `👤 ${a.student?.name ?? '—'}`} ·{' '}
                    {a.material.level} · bet {a.start_page}–{a.end_page} · {a.min_minutes} daq.
                    {a.deadline ? ` · muddat ${date(a.deadline)}` : ''}
                  </p>
                </Link>
                <button
                  type="button"
                  aria-label="O‘chirish"
                  onClick={() => void remove(a)}
                  className="grid size-8 shrink-0 place-items-center rounded-full bg-rose-50 text-rose-600"
                >
                  <Trash2 size={14} />
                </button>
              </div>
              <ProgressBar value={done} />
              <div className="flex flex-wrap gap-1.5 text-[11px] font-bold">
                {(Object.keys(STATUS) as Status[]).map((s) => (
                  <span key={s} className={clsx('rounded-full px-2 py-0.5', STATUS[s][1])}>
                    {STATUS[s][0]}: {a.counts[s]}
                  </span>
                ))}
                <Link
                  to={`/admin/s/${schoolId}/reading/${a.id}`}
                  className="ml-auto text-brand-600"
                >
                  Batafsil →
                </Link>
              </div>
            </div>
          )
        })}
      </section>
    </div>
  )
}

/** One assignment: every student's pages, time and status. */
export function ReadingAssignmentPage() {
  const schoolId = useSchoolId()
  const id = Number(useParams().id)
  const query = useQuery({
    queryKey: ['admin', 'school', schoolId, 'reading', 'assignment', id],
    queryFn: () => api<AssignmentDetail>(`${base(schoolId)}/assignments/${id}`),
    refetchInterval: 20_000,
  })
  if (query.isPending) return <Skeleton className="h-96" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const a = query.data
  return (
    <div className="flex flex-col gap-4">
      <Link to={`/admin/s/${schoolId}/reading`} className="text-sm font-bold text-brand-600">
        ← Reading
      </Link>
      <PageTitle
        title={a.material.title}
        sub={`${a.group ? `Sinf: ${a.group}` : `O‘quvchi: ${a.student?.name}`} · ${a.material.level} · bet ${a.start_page}–${a.end_page} · kamida ${a.min_minutes} daqiqa${a.deadline ? ` · muddat ${date(a.deadline)}` : ''}`}
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {(Object.keys(STATUS) as Status[]).map((s) => (
          <div key={s} className="card p-4">
            <p className="text-2xl font-extrabold">{a.counts[s]}</p>
            <span className={clsx('rounded-full px-2 py-0.5 text-[11px] font-bold', STATUS[s][1])}>
              {STATUS[s][0]}
            </span>
          </div>
        ))}
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[40rem] text-left text-sm">
          <thead>
            <tr className="border-b border-line text-xs text-ink-soft">
              <th className="px-4 py-3">O‘quvchi</th>
              <th className="px-3 py-3">Holat</th>
              <th className="px-3 py-3">Sahifalar</th>
              <th className="px-3 py-3">Faol vaqt</th>
              <th className="px-3 py-3">Oxirgi faollik</th>
              <th className="px-3 py-3">Bajardi</th>
            </tr>
          </thead>
          <tbody>
            {a.rows.map((r) => (
              <tr key={r.student.id} className="border-b border-line/60 last:border-0">
                <td className="px-4 py-3">
                  <Link
                    to={`/admin/s/${schoolId}/students/${r.student.id}`}
                    className="font-bold hover:text-brand-700"
                  >
                    {r.student.name}
                  </Link>
                  <p className="text-xs text-ink-soft">{r.student.group || '—'}</p>
                </td>
                <td className="px-3 py-3">
                  <span
                    className={clsx(
                      'rounded-full px-2 py-0.5 text-[11px] font-bold',
                      STATUS[r.status][1],
                    )}
                  >
                    {STATUS[r.status][0]}
                  </span>
                </td>
                <td className="px-3 py-3 tabular-nums">
                  {r.pages_viewed}/{r.pages_total}
                </td>
                <td className="px-3 py-3 tabular-nums">
                  {mins(r.active_seconds)} / {Math.round(r.min_seconds / 60)}:00
                </td>
                <td className="px-3 py-3">{ago(r.last_activity_at)}</td>
                <td className="px-3 py-3">{r.completed_at ? date(r.completed_at) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {a.rows.length === 0 && (
          <p className="p-6 text-center text-sm text-ink-soft">
            Bu sinfda tasdiqlangan o‘quvchi yo‘q.
          </p>
        )}
      </div>
    </div>
  )
}
