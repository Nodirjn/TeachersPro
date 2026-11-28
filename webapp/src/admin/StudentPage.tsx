/* eslint-disable @typescript-eslint/no-explicit-any */
import { useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { ArrowLeft } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'

import { ACTIVITY_STYLE } from '@/components/activityStyle'
import { Button, ErrorState, IconTile, ProgressBar, Skeleton } from '@/components/ui'
import { ACTIVITY_EMOJI, type Status } from '@/gym/api'
import { DimensionBars, FeedbackList, Pills, StatusChip } from '@/gym/ui'
import { api, ApiError, getAccessToken, post } from '@/lib/api'
import { AnswersView } from '@/pages/GymPages'

import { useSchoolId } from './useSchoolId'
import {
  adminKeys,
  ago,
  date,
  useCourses,
  useStudent,
  type SpeakingItem,
  type StudentReport,
} from './api'
import { Stat } from './OverviewPage'
import { SpeakingReview } from './SpeakingReview'

const SKILLS: Record<string, string> = {
  vocabulary: 'Lug‘at',
  grammar: 'Grammatika',
  reading: 'O‘qish',
  listening: 'Tinglash',
  speaking: 'Gapirish',
  writing: 'Yozish',
}

const ACCESS: Record<string, [string, string]> = {
  approved: ['Tasdiqlangan', 'bg-emerald-100 text-emerald-700'],
  pending: ['Kutyapti', 'bg-amber-100 text-amber-700'],
  rejected: ['Rad etilgan', 'bg-rose-100 text-rose-700'],
  new: ['So‘rov yubormagan', 'bg-brand-100 text-brand-700'],
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="card p-5">
      <h2 className="mb-3 text-lg font-extrabold">{title}</h2>
      {children}
    </section>
  )
}

export function StudentPage() {
  const schoolId = useSchoolId()
  const id = Number(useParams().id)
  const query = useStudent(schoolId, id)
  const client = useQueryClient()
  const [busy, setBusy] = useState(false)

  if (query.isPending) return <Skeleton className="h-96" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const d = query.data
  const s = d.student
  const [accessLabel, accessTone] = ACCESS[s.access] ?? ACCESS.new

  const act = async (action: 'approve' | 'reject' | 'revoke') => {
    if (action === 'revoke' && !window.confirm(`${s.name} uchun ilova yopilsinmi?`)) return
    setBusy(true)
    try {
      await post(`/admin/schools/${schoolId}/students/${s.id}/access/${action}`)
    } catch {
      /* already decided by someone else: the page refreshes below */
    } finally {
      setBusy(false)
      void client.invalidateQueries({ queryKey: adminKeys.school(schoolId) })
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Link
        to={`/admin/s/${schoolId}/students`}
        className="flex items-center gap-1 text-sm font-bold text-brand-600"
      >
        <ArrowLeft size={16} /> O‘quvchilar
      </Link>
      <div className="card flex flex-col gap-3 p-5 md:flex-row md:items-center">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-extrabold">{s.name}</h1>
          <p className="text-sm text-ink-soft">
            🏫 {s.group || '—'} · {s.telegram_name}
            {s.username ? ` · @${s.username}` : ''} · ID {s.telegram_id}
          </p>
          <p className="mt-1 text-xs text-ink-soft">
            Qo‘shilgan: {date(s.joined_at)} · Oxirgi kirish: {ago(s.last_seen_at)}
          </p>
        </div>
        <span className={clsx('self-start rounded-full px-3 py-1 text-sm font-bold', accessTone)}>
          {accessLabel}
        </span>
        <div className="flex gap-2">
          {s.access === 'pending' && (
            <>
              <Button className="w-auto" disabled={busy} onClick={() => void act('approve')}>
                ✅ Qabul qilish
              </Button>
              <Button
                className="w-auto"
                variant="soft"
                disabled={busy}
                onClick={() => void act('reject')}
              >
                ❌ Rad etish
              </Button>
            </>
          )}
          {s.access === 'approved' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void act('revoke')}
              className="rounded-full bg-rose-50 px-4 py-2 text-sm font-bold text-rose-600"
            >
              Ilovani yopish
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat value={d.word_path.length} label="Beginner 1000 kunlari" />
        <Stat
          value={`${d.words.seen}${d.words.accuracy != null ? ` · ${d.words.accuracy}%` : ''}`}
          label="So‘zlar · to‘g‘ri javoblar"
        />
        <Stat value={new Set(d.speaking.map((x) => x.day)).size} label="Speaking kunlari" />
        <Stat
          value={d.battle ? `${d.battle.points}` : '—'}
          label={
            d.battle ? `Battle ochko · ${d.battle.wins + d.battle.robot_wins} g‘alaba` : 'Battle'
          }
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <SkillsSection report={d} />
        <CoursesSection report={d} schoolId={schoolId} />
      </div>

      <SpeakingSection items={d.speaking} schoolId={schoolId} />
      <GymSection report={d} schoolId={schoolId} />

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="🌱 Beginner 1000">
          {d.word_path.length ? (
            <div className="flex flex-wrap gap-1.5">
              {d.word_path.map((p) => (
                <span
                  key={p.day}
                  title={`${p.day}-kun · ${p.correct}/${p.total} · ${p.date}`}
                  className={clsx(
                    'grid size-8 place-items-center rounded-lg text-xs font-bold',
                    p.total && p.correct / p.total >= 0.8
                      ? 'bg-emerald-100 text-emerald-700'
                      : 'bg-amber-100 text-amber-700',
                  )}
                >
                  {p.day}
                </span>
              ))}
            </div>
          ) : (
            <p className="text-sm text-ink-soft">Hali boshlanmagan.</p>
          )}
        </Section>
        <Section title="🕵️ Detective va 🎤 Debate">
          {d.critical.length ? (
            <ul className="flex flex-col gap-1.5 text-sm">
              {d.critical.map((c) => (
                <li key={`${c.mode}-${c.game}`} className="flex items-center gap-2">
                  <span className="w-28">
                    {c.mode === 'debate' ? '🎤 Debate' : '🕵️ Case'} {c.game}
                  </span>
                  <span className="flex-1">{'⭐'.repeat(c.stars) || '—'}</span>
                  <span className="text-ink-soft tabular-nums">
                    {c.best_score} ball · {c.attempts}×
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink-soft">Hali o‘ynamagan.</p>
          )}
        </Section>
      </div>
    </div>
  )
}

async function downloadCertificate(schoolId: number, userId: number, courseId: number) {
  const res = await fetch(
    `${import.meta.env.VITE_API_URL ?? ''}/api/v1/admin/schools/${schoolId}/students/${userId}/certificates/${courseId}`,
    { headers: { Authorization: `Bearer ${getAccessToken() ?? ''}` } },
  )
  if (!res.ok) return
  const url = URL.createObjectURL(await res.blob())
  const a = document.createElement('a')
  a.href = url
  a.download = 'certificate.pdf'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

function CoursesSection({ report, schoolId }: { report: StudentReport; schoolId: number }) {
  const courses = useCourses(schoolId)
  const client = useQueryClient()
  const [courseId, setCourseId] = useState('')
  const [days, setDays] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const student = report.student
  const refresh = () => client.invalidateQueries({ queryKey: adminKeys.school(schoolId) })

  const grant = async () => {
    if (!courseId) return
    setBusy(true)
    setError('')
    try {
      await post(`/admin/schools/${schoolId}/students/${student.id}/courses`, {
        course_id: Number(courseId),
        days: days ? Number(days) : null,
      })
      setCourseId('')
      setDays('')
      await refresh()
    } catch (e) {
      setError(e instanceof ApiError ? e.detail : 'Xatolik')
    } finally {
      setBusy(false)
    }
  }
  const revoke = async (id: number, title: string) => {
    if (!window.confirm(`"${title}" kursiga kirish yopilsinmi?`)) return
    await api(`/admin/schools/${schoolId}/students/${student.id}/courses/${id}`, {
      method: 'DELETE',
    })
    await refresh()
  }

  return (
    <Section title="📚 Kurslar">
      <div className="flex flex-col gap-3">
        {report.courses.length === 0 && (
          <p className="text-sm text-ink-soft">Kurslarga yozilmagan.</p>
        )}
        {report.courses.map((c) => (
          <details key={c.id} className="group rounded-2xl bg-brand-50/50 p-3 text-sm">
            <summary className="flex cursor-pointer list-none items-center gap-3">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-bold">
                  {c.title} <span className="text-xs font-semibold text-ink-soft">▸ unitlar</span>
                </span>
                <span className="text-xs text-ink-soft">
                  {c.completed}/{c.total} dars ·{' '}
                  {!c.enrolled
                    ? 'bepul kurs'
                    : c.active
                      ? c.expires_at
                        ? `${date(c.expires_at)} gacha`
                        : 'cheksiz'
                      : 'yopiq'}
                </span>
              </span>
              <span className="w-24">
                <ProgressBar value={c.percent} />
              </span>
              <span className="w-10 text-right font-bold tabular-nums">{c.percent}%</span>
              {c.finished && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault()
                    void downloadCertificate(schoolId, student.id, c.id)
                  }}
                  className="text-xs font-bold text-amber-700"
                  title="Sertifikat (PDF)"
                >
                  🎓 PDF
                </button>
              )}
              {c.active && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault()
                    void revoke(c.id, c.title)
                  }}
                  className="text-xs font-bold text-rose-600"
                >
                  Yopish
                </button>
              )}
            </summary>
            <ul className="mt-3 flex flex-col gap-1.5 border-t border-line pt-2 text-xs">
              {c.units.map((u) => (
                <li key={u.number} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate">
                    <b>Unit {u.number}</b> · {u.title}
                  </span>
                  <span className="shrink-0 text-ink-soft tabular-nums">
                    {u.completed}/{u.total} dars
                  </span>
                  <span className="w-16 shrink-0">
                    <ProgressBar value={u.percent} />
                  </span>
                  <span className="w-9 shrink-0 text-right font-bold tabular-nums">
                    {u.percent}%
                  </span>
                </li>
              ))}
            </ul>
          </details>
        ))}
        {student.access === 'approved' && (courses.data?.length ?? 0) > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-line pt-3">
            <select
              value={courseId}
              onChange={(e) => setCourseId(e.target.value)}
              className="min-w-0 flex-1 rounded-xl border-2 border-line bg-surface px-2 py-2 text-sm"
              aria-label="Kurs"
            >
              <option value="">Kursga kirish berish…</option>
              {courses.data?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
            <input
              value={days}
              onChange={(e) => setDays(e.target.value.replace(/\D/g, ''))}
              placeholder="kun (bo‘sh = cheksiz)"
              className="w-40 rounded-xl border-2 border-line bg-surface px-2 py-2 text-sm"
            />
            <Button
              className="w-auto py-2"
              disabled={busy || !courseId}
              onClick={() => void grant()}
            >
              Berish
            </Button>
            {error && <p className="w-full text-xs text-rose-600">{error}</p>}
          </div>
        )}
      </div>
    </Section>
  )
}

function SpeakingSection({ items, schoolId }: { items: SpeakingItem[]; schoolId: number }) {
  return (
    <Section title="🎤 Daily speaking">
      {items.length === 0 && <p className="text-sm text-ink-soft">Hali javob yubormagan.</p>}
      <div className="flex flex-col gap-2">
        {items.map((x) => (
          <SpeakingReview key={x.id} item={x} schoolId={schoolId} />
        ))}
      </div>
    </Section>
  )
}

const SKILL_ORDER = [
  'vocabulary',
  'grammar',
  'reading',
  'listening',
  'speaking',
  'writing',
] as const
const SKILL_BAR: Record<string, string> = {
  vocabulary: 'bg-emerald-500',
  grammar: 'bg-brand-500',
  listening: 'bg-blue-500',
  reading: 'bg-pink-500',
  speaking: 'bg-emerald-400',
  writing: 'bg-amber-400',
}

/** Like the student's Progress → Skills, plus where each number comes from. */
type SkillPart = StudentReport['skill_breakdown'][string]['parts'][number]

function partTone(percent: number | null): string {
  if (percent == null) return 'bg-line'
  if (percent >= 80) return 'bg-emerald-500'
  if (percent >= 60) return 'bg-amber-400'
  return 'bg-rose-500'
}

function SkillParts({ parts }: { parts: SkillPart[] }) {
  const groups: [string, SkillPart[]][] = []
  for (const p of parts) {
    const last = groups[groups.length - 1]
    if (last && last[0] === p.group) last[1].push(p)
    else groups.push([p.group, [p]])
  }
  return (
    <div className="mt-1 mb-3 ml-14 flex flex-col gap-3 border-l-2 border-brand-100 pl-3 text-xs">
      {groups.map(([group, items]) => (
        <div key={group}>
          <p className="mb-1 font-extrabold text-ink-soft">{group}</p>
          <ul className="flex flex-col gap-1">
            {items.map((p, i) => (
              <li key={`${p.label}-${i}`} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate" title={p.label}>
                  {p.finished && <span className="mr-1 text-emerald-600">✓</span>}
                  {p.label}
                </span>
                {p.total != null && (
                  <span className="shrink-0 text-ink-soft tabular-nums">
                    {p.done}/{p.total} {p.unit}
                  </span>
                )}
                <span className="hidden h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-brand-50 sm:block">
                  <span
                    className={clsx('block h-full rounded-full', partTone(p.percent))}
                    style={{ width: `${p.percent ?? 0}%` }}
                  />
                </span>
                <span
                  className={clsx(
                    'w-10 shrink-0 text-right font-bold tabular-nums',
                    p.percent != null && p.percent < 60 && 'text-rose-600',
                  )}
                >
                  {p.percent == null ? '—' : `${p.percent}%`}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}

function SkillsSection({ report }: { report: StudentReport }) {
  const [open, setOpen] = useState<string | null>(null)
  const breakdown = report.skill_breakdown ?? {}
  return (
    <Section title="Ko‘nikmalar">
      <div className="flex flex-col gap-1">
        {SKILL_ORDER.map((skill) => {
          const value = report.skills[skill] ?? null
          const style = ACTIVITY_STYLE[skill]
          const parts = breakdown[skill]?.parts ?? []
          const expanded = open === skill
          return (
            <div key={skill} className="rounded-2xl">
              <button
                type="button"
                onClick={() => setOpen(expanded ? null : skill)}
                disabled={!parts.length}
                className="flex w-full items-center gap-3 rounded-2xl p-1.5 text-left enabled:hover:bg-brand-50"
              >
                <IconTile icon={style.icon} tone={style.tone} />
                <span className="flex-1">
                  <span className="mb-1.5 flex justify-between text-sm font-bold">
                    <span>
                      {SKILLS[skill]}
                      {parts.length > 0 && (
                        <span className="ml-1.5 text-xs font-semibold text-ink-soft">
                          {expanded ? '▾' : '▸'} {parts.length} ta bajarilgan
                        </span>
                      )}
                    </span>
                    <span className={value === null ? 'font-medium text-ink-soft' : ''}>
                      {value === null ? 'Ma’lumot yo‘q' : `${value}%`}
                    </span>
                  </span>
                  <span className="block h-2 overflow-hidden rounded-full bg-brand-50">
                    <span
                      className={clsx('block h-full rounded-full', SKILL_BAR[skill])}
                      style={{ width: `${value ?? 0}%` }}
                    />
                  </span>
                </span>
              </button>
              {expanded && <SkillParts parts={parts} />}
            </div>
          )
        })}
      </div>
      <p className="mt-3 text-xs text-ink-soft">
        O‘quvchi ilovada “Natija → Ko‘nikmalar”da xuddi shu foizlarni ko‘radi. Ko‘nikmani bossangiz,
        faqat o‘quvchi ishlagan unitlar (kunlar, kitoblar) foizi bilan chiqadi — qayerda
        qiynalayotgani darhol ko‘rinadi.
      </p>
    </Section>
  )
}

const STATUSES: Status[] = ['relevant', 'needs_development', 'reconsider']

function GymSection({ report, schoolId }: { report: StudentReport; schoolId: number }) {
  const progress = report.gym.progress
  return (
    <Section title="🏋️ Critical Thinking Gym">
      {report.gym.attempts.length === 0 ? (
        <p className="text-sm text-ink-soft">Hali mashq qilmagan.</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
          <div>
            <p className="mb-2 text-sm text-ink-soft">
              {progress.completed}/{progress.total_activities} mashq · {progress.attempts} urinish ·
              o‘rtacha {progress.average ?? '—'}%
            </p>
            {Object.keys(progress.dimensions).length > 0 && (
              <DimensionBars scores={progress.dimensions} />
            )}
          </div>
          <div className="flex flex-col gap-2">
            {report.gym.attempts.map((a: any) => (
              <GymAttempt key={a.id} attempt={a} schoolId={schoolId} />
            ))}
          </div>
        </div>
      )}
    </Section>
  )
}

export function GymAttempt({
  attempt,
  schoolId,
  defaultOpen,
}: {
  attempt: any
  schoolId: number
  defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen ?? attempt.needs_review)
  const [comment, setComment] = useState<string>(attempt.teacher_comment ?? '')
  const [overrides, setOverrides] = useState<Record<string, Status>>({})
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const client = useQueryClient()

  const save = async () => {
    setBusy(true)
    try {
      await post(`/admin/schools/${schoolId}/gym/attempts/${attempt.id}/review`, {
        comment,
        overrides,
      })
      setSaved(true)
      void client.invalidateQueries({ queryKey: adminKeys.school(schoolId) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className={clsx(
        'rounded-2xl border-2 border-line p-3',
        attempt.needs_review && !saved && 'border-brand-300',
      )}
    >
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-3 text-left"
      >
        <span className="text-xl">
          {ACTIVITY_EMOJI[attempt.activity as keyof typeof ACTIVITY_EMOJI]}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-bold">{attempt.set_title}</span>
          <span className="text-xs text-ink-soft">
            {attempt.activity_title} · {date(attempt.created_at)}{' '}
            {attempt.reviewed || saved
              ? '· ✅ tekshirilgan'
              : attempt.needs_review
                ? '· 🔔 tekshiring'
                : ''}
          </span>
        </span>
        <span className="font-extrabold text-brand-700">{attempt.score}%</span>
      </button>
      {open && (
        <div className="mt-3 flex flex-col gap-3">
          <AnswersView answers={attempt.answers ?? {}} />
          <FeedbackList items={attempt.feedback ?? []} />
          <div className="flex flex-col gap-2 rounded-2xl bg-brand-50 p-3">
            <p className="text-sm font-extrabold">Bahoni o‘zgartirish</p>
            {(attempt.feedback ?? [])
              .filter((f: any) => f.key !== 'opinion')
              .map((f: any) => (
                <div key={f.key} className="flex flex-col gap-1">
                  <span className="flex items-center gap-2 text-xs font-bold">
                    {f.label || f.key} <StatusChip status={overrides[f.key] ?? f.status} />
                  </span>
                  <Pills
                    options={STATUSES}
                    value={overrides[f.key] ?? f.status}
                    onChange={(v) => setOverrides((o) => ({ ...o, [f.key]: v }))}
                    label={(v) =>
                      ({
                        relevant: 'To‘g‘ri',
                        needs_development: 'Rivojlantirish kerak',
                        reconsider: 'Qayta o‘ylash',
                      })[v]
                    }
                  />
                </div>
              ))}
            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              rows={3}
              placeholder="O‘quvchiga izoh (u ilovada ko‘radi)…"
              className="rounded-2xl border-2 border-line bg-surface p-3 text-sm outline-none focus:border-brand-400"
            />
            <Button className="w-auto self-start py-2" disabled={busy} onClick={() => void save()}>
              {saved ? '✅ Saqlandi' : 'Saqlash'}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
