/* eslint-disable @typescript-eslint/no-explicit-any */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { ChevronRight, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router-dom'

import { PageHeader } from '@/components/layout'
import { Button, ErrorState, ProgressBar, Segmented, Skeleton } from '@/components/ui'
import { ACTIVITY_EMOJI, type ActivityKey, type Attempt, type Status } from '@/gym/api'
import { DimensionBars, FeedbackList, LevelChip, Pills, StatusChip, TextBox } from '@/gym/ui'
import { AnswersView } from '@/pages/GymPages'
import { api, post } from '@/lib/api'

const FLAG_TONE: Record<string, string> = {
  justification: 'bg-rose-100 text-rose-700',
  examples: 'bg-amber-100 text-amber-700',
  evaluation: 'bg-sky-100 text-sky-700',
}

function useOverview() {
  return useQuery({
    queryKey: ['teacher', 'overview'],
    queryFn: () => api<any>('/gym/teacher/overview'),
  })
}

/** Teacher view: class report, students, assignments (admins only). */
export function TeacherPage() {
  const { t } = useTranslation()
  const query = useOverview()
  const [tab, setTab] = useState<'requests' | 'class' | 'students' | 'assign'>('requests')

  if (query.isPending) return <Skeleton className="h-96" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const data = query.data

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={`👩‍🏫 ${t('gym.teacher')}`} />
      <div className="grid grid-cols-3 gap-2 text-center">
        {[
          [data.class.students, t('teacher.students')],
          [data.class.attempts, t('gym.attempts')],
          [data.class.to_review, t('teacher.toReview')],
        ].map(([v, l]) => (
          <div key={String(l)} className="card p-3">
            <p className="text-xl font-extrabold text-brand-700">{v}</p>
            <p className="text-[11px] text-ink-soft">{l}</p>
          </div>
        ))}
      </div>
      <Segmented<'requests' | 'class' | 'students' | 'assign'>
        value={tab}
        onChange={setTab}
        options={[
          { value: 'requests', label: t('teacher.requests') },
          { value: 'students', label: t('teacher.students') },
          { value: 'class', label: t('teacher.class') },
          { value: 'assign', label: t('teacher.assign') },
        ]}
      />
      {tab === 'students' && <StudentsTab students={data.students} />}
      {tab === 'class' && <ClassTab report={data.class} />}
      {tab === 'assign' && <AssignTab catalog={data.catalog} assignments={data.assignments} />}
      {tab === 'requests' && <RequestsTab />}
    </div>
  )
}

function StudentsTab({ students }: { students: any[] }) {
  const { t } = useTranslation()
  if (!students.length)
    return (
      <div className="card p-6 text-center text-sm text-ink-soft">{t('teacher.noStudents')}</div>
    )
  return (
    <div className="flex flex-col gap-2">
      {students.map((s) => (
        <Link
          key={s.id}
          to={`/teacher/students/${s.id}`}
          className="card pressable flex items-center gap-3 p-3.5"
        >
          <div className="min-w-0 flex-1">
            <p className="truncate font-extrabold">{s.name}</p>
            <p className="text-xs text-ink-soft">
              {t('teacher.studentLine', {
                attempts: s.attempts,
                activities: s.activities,
                average: s.average,
              })}
            </p>
            {s.flags.length > 0 && (
              <div className="mt-1 flex flex-wrap gap-1">
                {s.flags.map((f: string) => (
                  <span
                    key={f}
                    className={clsx('rounded-full px-2 py-0.5 text-[10px] font-bold', FLAG_TONE[f])}
                  >
                    {t(`teacher.flags.${f}`)}
                  </span>
                ))}
              </div>
            )}
          </div>
          {s.to_review > 0 && (
            <span className="rounded-full bg-brand-500 px-2 py-0.5 text-xs font-extrabold text-white">
              {s.to_review}
            </span>
          )}
          <ChevronRight className="shrink-0 text-ink-soft" size={20} />
        </Link>
      ))}
    </div>
  )
}

function ClassTab({ report }: { report: any }) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-3">
      <div className="card p-4">
        <p className="mb-3 font-extrabold">{t('teacher.classSkills')}</p>
        {Object.keys(report.dimensions).length ? (
          <DimensionBars scores={report.dimensions} />
        ) : (
          <p className="text-sm text-ink-soft">{t('teacher.noStudents')}</p>
        )}
      </div>
      <div className="card flex flex-col gap-2 p-4">
        <p className="font-extrabold">{t('teacher.struggling')}</p>
        {(['justification', 'examples', 'evaluation'] as const).map((k) => (
          <div key={k} className="text-sm">
            <span className={clsx('rounded-full px-2 py-0.5 text-[11px] font-bold', FLAG_TONE[k])}>
              {t(`teacher.flags.${k}`)}
            </span>{' '}
            {report.struggling[k].length ? report.struggling[k].join(', ') : '—'}
          </div>
        ))}
      </div>
      <div className="card flex flex-col gap-2 p-4">
        <p className="font-extrabold">{t('gym.activities')}</p>
        {Object.entries(report.activities).map(([key, v]: [string, any]) => (
          <div key={key} className="flex items-center gap-3 text-sm">
            <span className="w-6 text-center">{ACTIVITY_EMOJI[key as ActivityKey]}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{v.title}</span>
              <span className="text-[11px] text-ink-soft">
                {t('teacher.activityLine', { students: v.students, attempts: v.attempts })}
              </span>
            </span>
            <span className="w-16">
              <ProgressBar value={v.average ?? 0} />
            </span>
            <span className="w-8 text-right font-bold">{v.average ?? '—'}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function AssignTab({
  catalog,
  assignments,
}: {
  catalog: Record<string, any[]>
  assignments: any[]
}) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const keys = Object.keys(catalog) as ActivityKey[]
  const [activity, setActivity] = useState<ActivityKey>(keys[0])
  const [setId, setSetId] = useState<string>('')
  const [note, setNote] = useState('')
  const [due, setDue] = useState('')
  const [busy, setBusy] = useState(false)
  const refresh = () => client.invalidateQueries({ queryKey: ['teacher', 'overview'] })

  const create = async () => {
    setBusy(true)
    try {
      await post('/gym/teacher/assignments', {
        activity,
        set_id: setId || null,
        note,
        due: due || null,
      })
      setNote('')
      setDue('')
      await refresh()
    } finally {
      setBusy(false)
    }
  }
  const remove = async (id: number) => {
    await api(`/gym/teacher/assignments/${id}`, { method: 'DELETE' })
    await refresh()
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="card flex flex-col gap-3 p-4">
        <p className="font-extrabold">{t('teacher.newAssignment')}</p>
        <select
          value={activity}
          onChange={(e) => {
            setActivity(e.target.value as ActivityKey)
            setSetId('')
          }}
          className="rounded-2xl border-2 border-line bg-surface px-3 py-2.5 text-sm"
        >
          {keys.map((k) => (
            <option key={k} value={k}>
              {ACTIVITY_EMOJI[k]} {t(`gym.titles.${k}`)}
            </option>
          ))}
        </select>
        <select
          value={setId}
          onChange={(e) => setSetId(e.target.value)}
          className="rounded-2xl border-2 border-line bg-surface px-3 py-2.5 text-sm"
        >
          <option value="">{t('teacher.anySet')}</option>
          {catalog[activity].map((s) => (
            <option key={s.id} value={s.id}>
              {s.title} · {t(`gym.levels.${s.level}`)}
            </option>
          ))}
        </select>
        <TextBox value={note} onChange={setNote} rows={2} placeholder={t('teacher.notePh')} />
        <label className="flex items-center justify-between gap-3 text-sm font-semibold">
          {t('teacher.due')}
          <input
            type="date"
            value={due}
            onChange={(e) => setDue(e.target.value)}
            className="rounded-xl border-2 border-line bg-surface px-2 py-1.5"
          />
        </label>
        <Button onClick={() => void create()} disabled={busy}>
          {t('teacher.assignBtn')}
        </Button>
      </div>
      <p className="px-1 font-extrabold">{t('teacher.current')}</p>
      {assignments.length === 0 && (
        <p className="px-1 text-sm text-ink-soft">{t('teacher.noAssignments')}</p>
      )}
      {assignments.map((a) => (
        <div key={a.id} className="card flex items-center gap-3 p-3.5">
          <span className="text-2xl">{ACTIVITY_EMOJI[a.activity as ActivityKey]}</span>
          <div className="min-w-0 flex-1">
            <p className="font-bold">{a.activity_title}</p>
            <p className="text-xs text-ink-soft">
              {a.set_id ?? t('teacher.anySet')} {a.due ? `· ${a.due}` : ''}{' '}
              {a.note ? `· ${a.note}` : ''}
            </p>
          </div>
          {a.level && <LevelChip level={a.level} />}
          <button
            type="button"
            aria-label="Delete"
            onClick={() => void remove(a.id)}
            className="pressable grid size-9 place-items-center rounded-full bg-rose-50 text-rose-600"
          >
            <Trash2 size={16} />
          </button>
        </div>
      ))}
    </div>
  )
}

// --- One student --------------------------------------------------------------------------------

export function TeacherStudentPage() {
  const { t } = useTranslation()
  const id = Number(useParams().id)
  const query = useQuery({
    queryKey: ['teacher', 'student', id],
    queryFn: () => api<any>(`/gym/teacher/students/${id}`),
  })
  if (query.isPending) return <Skeleton className="h-96" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const d = query.data
  const timeline: { score: number }[] = d.timeline
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={d.student.name} />
      <div className="grid grid-cols-3 gap-2 text-center">
        {[
          [`${d.progress.completed}/${d.progress.total_activities}`, t('gym.completed')],
          [d.progress.attempts, t('gym.attempts')],
          [d.progress.average ?? '—', t('gym.average')],
        ].map(([v, l]) => (
          <div key={String(l)} className="card p-3">
            <p className="text-xl font-extrabold text-brand-700">{v}</p>
            <p className="text-[11px] text-ink-soft">{l}</p>
          </div>
        ))}
      </div>
      {Object.keys(d.progress.dimensions).length > 0 && (
        <div className="card p-4">
          <p className="mb-3 font-extrabold">{t('gym.bySkill')}</p>
          <DimensionBars scores={d.progress.dimensions} />
        </div>
      )}
      {timeline.length > 1 && (
        <div className="card p-4">
          <p className="mb-3 font-extrabold">{t('teacher.overTime')}</p>
          <div className="flex h-24 items-end gap-1">
            {timeline.map((p, i) => (
              <div
                key={i}
                className="flex-1 rounded-t bg-brand-400"
                style={{ height: `${Math.max(4, p.score)}%` }}
                title={`${p.score}`}
              />
            ))}
          </div>
        </div>
      )}
      <p className="px-1 font-extrabold">{t('teacher.responses')}</p>
      {d.attempts.map((a: Attempt) => (
        <ReviewCard key={a.id} attempt={a} studentId={id} />
      ))}
    </div>
  )
}

const STATUSES: Status[] = ['relevant', 'needs_development', 'reconsider']

function ReviewCard({ attempt, studentId }: { attempt: Attempt; studentId: number }) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const [open, setOpen] = useState(attempt.needs_review)
  const [comment, setComment] = useState(attempt.teacher_comment)
  const [overrides, setOverrides] = useState<Record<string, Status>>({})
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)

  const save = async () => {
    setBusy(true)
    try {
      await post(`/gym/teacher/attempts/${attempt.id}/review`, { comment, overrides })
      setSaved(true)
      void client.invalidateQueries({ queryKey: ['teacher'] })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className={clsx(
        'card flex flex-col gap-3 p-4',
        attempt.needs_review && !saved && 'ring-2 ring-brand-300',
      )}
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-3 text-left"
      >
        <span className="text-2xl">{ACTIVITY_EMOJI[attempt.activity]}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-extrabold">{attempt.set_title}</span>
          <span className="text-[11px] text-ink-soft">
            {attempt.activity_title} · {attempt.created_at?.slice(0, 10)}{' '}
            {attempt.reviewed || saved
              ? '· ✅ ' + t('teacher.reviewed')
              : attempt.needs_review
                ? '· ' + t('teacher.needsReview')
                : ''}
          </span>
        </span>
        <LevelChip level={attempt.level} />
        <span className="font-extrabold text-brand-700">{attempt.score}%</span>
      </button>
      {open && (
        <>
          <AnswersView answers={attempt.answers ?? {}} />
          <FeedbackList items={attempt.feedback ?? []} />
          <div className="flex flex-col gap-2 rounded-2xl bg-brand-50 p-3">
            <p className="text-sm font-extrabold">{t('teacher.changeStatus')}</p>
            {(attempt.feedback ?? [])
              .filter((f) => f.key !== 'opinion')
              .map((f) => (
                <div key={f.key} className="flex flex-col gap-1">
                  <span className="flex items-center gap-2 text-xs font-bold">
                    {f.label || f.key} <StatusChip status={overrides[f.key] ?? f.status} />
                  </span>
                  <Pills
                    options={STATUSES}
                    value={overrides[f.key] ?? f.status}
                    onChange={(v) => setOverrides((o) => ({ ...o, [f.key]: v }))}
                    label={(v) => t(`gym.status.${v}`)}
                  />
                </div>
              ))}
            <TextBox
              value={comment}
              onChange={setComment}
              rows={3}
              label={t('teacher.comment')}
              placeholder={t('teacher.commentPh')}
            />
            <Button onClick={() => void save()} disabled={busy}>
              {saved ? `✅ ${t('teacher.saved')}` : t('teacher.saveReview')}
            </Button>
          </div>
          <Link
            to={`/gym/attempts/${attempt.id}`}
            className="text-center text-xs font-bold text-brand-600 underline"
            data-student={studentId}
          >
            {t('teacher.openFull')}
          </Link>
        </>
      )}
    </div>
  )
}

// --- App access: requests and approved students ------------------------------------------

interface AccessRow {
  id: number
  name: string
  telegram_name: string
  username: string | null
  group: string
  access: string
  requested_at: string | null
}

function RequestsTab() {
  const { t } = useTranslation()
  const client = useQueryClient()
  const query = useQuery({
    queryKey: ['teacher', 'access'],
    queryFn: () =>
      api<{ pending: AccessRow[]; approved: AccessRow[]; rejected: AccessRow[] }>('/access'),
    refetchInterval: 20_000,
  })
  const [busy, setBusy] = useState<number | null>(null)
  const [filter, setFilter] = useState('')

  const act = async (id: number, action: 'approve' | 'reject' | 'revoke') => {
    if (action === 'revoke' && !window.confirm(t('teacher.revokeConfirm'))) return
    setBusy(id)
    try {
      await post(`/access/${id}/${action}`)
    } catch {
      /* already decided by the other teacher: the list refreshes below */
    } finally {
      setBusy(null)
      void client.invalidateQueries({ queryKey: ['teacher', 'access'] })
    }
  }

  if (query.isPending) return <Skeleton className="h-48" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const { pending, approved } = query.data
  const shown = approved.filter((r) =>
    `${r.name} ${r.group} ${r.username ?? ''}`.toLowerCase().includes(filter.toLowerCase()),
  )

  const who = (r: AccessRow) => (
    <div className="min-w-0 flex-1">
      <p className="truncate font-extrabold">{r.name}</p>
      <p className="truncate text-xs text-ink-soft">
        🏫 {r.group || '—'} · {r.telegram_name}
        {r.username ? ` (@${r.username})` : ''}
      </p>
    </div>
  )

  return (
    <div className="flex flex-col gap-3">
      <p className="px-1 font-extrabold">
        {t('teacher.waiting')} ({pending.length})
      </p>
      {pending.length === 0 && (
        <p className="card p-4 text-center text-sm text-ink-soft">{t('teacher.noRequests')}</p>
      )}
      {pending.map((r) => (
        <div key={r.id} className="card flex flex-col gap-3 p-4 ring-2 ring-amber-300">
          {who(r)}
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="soft"
              disabled={busy === r.id}
              onClick={() => void act(r.id, 'reject')}
            >
              ❌ {t('teacher.reject')}
            </Button>
            <Button disabled={busy === r.id} onClick={() => void act(r.id, 'approve')}>
              ✅ {t('teacher.approve')}
            </Button>
          </div>
        </div>
      ))}
      <p className="mt-2 px-1 font-extrabold">
        {t('teacher.approvedList')} ({approved.length})
      </p>
      <input
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        placeholder={t('teacher.search')}
        className="rounded-2xl border-2 border-line bg-surface px-3.5 py-2.5 text-sm outline-none focus:border-brand-400"
      />
      {shown.map((r) => (
        <div key={r.id} className="card flex items-center gap-3 p-3.5">
          {who(r)}
          <button
            type="button"
            disabled={busy === r.id}
            onClick={() => void act(r.id, 'revoke')}
            className="pressable shrink-0 rounded-full bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-600"
          >
            {t('teacher.revoke')}
          </button>
        </div>
      ))}
    </div>
  )
}
