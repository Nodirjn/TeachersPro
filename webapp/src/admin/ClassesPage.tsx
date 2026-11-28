import { useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { Copy, Link2, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'

import { Button, ErrorState, Skeleton } from '@/components/ui'
import { api, ApiError, patch, post } from '@/lib/api'

import { useStudents } from './api'
import { PageTitle } from './OverviewPage'
import { useSchoolId } from './useSchoolId'

interface ClassRow {
  id: number
  name: string
  auto_approve: boolean
  invite_code: string
  invite_link: string
  students: number
  pending: number
}

const field =
  'rounded-2xl border-2 border-line bg-surface px-3.5 py-2.5 text-sm outline-none focus:border-brand-400'

/** Classes: names, invite links, auto-approval and moving students between classes. */
export function ClassesPage() {
  const schoolId = useSchoolId()
  const client = useQueryClient()
  const base = `/admin/schools/${schoolId}/classes`
  const query = useQuery({
    queryKey: ['admin', 'school', schoolId, 'classes'],
    queryFn: () =>
      api<{
        classes: ClassRow[]
        other_groups: { name: string; students: number; pending: number }[]
      }>(base),
  })
  const students = useStudents(schoolId)
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const refresh = () => client.invalidateQueries({ queryKey: ['admin', 'school', schoolId] })

  const run = async (fn: () => Promise<unknown>) => {
    setError('')
    try {
      await fn()
      await refresh()
    } catch (e) {
      setError(e instanceof ApiError ? e.detail : 'Xatolik')
    }
  }

  if (query.isPending) return <Skeleton className="h-96" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const { classes, other_groups } = query.data

  return (
    <div className="flex flex-col gap-5">
      <PageTitle
        title="Sinflar"
        sub="Har bir sinfning taklif havolasi bor: o‘quvchi uni bossa, botga kirib darhol shu sinfga tushadi."
      />
      <div className="card flex flex-wrap items-center gap-2 p-4">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Yangi sinf nomi, masalan 10-A yoki IELTS kechki"
          maxLength={32}
          className={clsx(field, 'min-w-0 flex-1')}
        />
        <Button
          className="w-auto py-2.5"
          disabled={!name.trim()}
          onClick={() =>
            void run(async () => {
              await post(base, { name })
              setName('')
            })
          }
        >
          Sinf qo‘shish
        </Button>
        {error && <p className="w-full text-sm text-rose-600">{error}</p>}
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        {classes.map((c) => (
          <ClassCard
            key={c.id}
            cls={c}
            base={base}
            onRun={run}
            open={open === c.name}
            onToggle={() => setOpen(open === c.name ? null : c.name)}
            allClasses={classes}
            members={(students.data ?? []).filter((s) => s.group === c.name)}
          />
        ))}
        {classes.length === 0 && (
          <p className="card p-6 text-center text-sm text-ink-soft">Hali sinf yo‘q.</p>
        )}
      </div>

      {other_groups.length > 0 && (
        <section className="card flex flex-col gap-3 p-5">
          <h2 className="font-extrabold">O‘quvchilar o‘zi yozgan sinflar</h2>
          <p className="text-sm text-ink-soft">
            Bular hali sinf sifatida qo‘shilmagan. “Sinf qilish”ni bossangiz, o‘quvchilari shu
            sinfda qoladi. Boshqa sinfga ko‘chirish uchun o‘sha sinf kartasidagi ro‘yxatdan
            foydalaning.
          </p>
          {other_groups.map((g) => (
            <div key={g.name || '—'} className="flex items-center gap-3 text-sm">
              <span className="flex-1 font-bold">{g.name || 'Sinfsiz'}</span>
              <span className="text-ink-soft">
                {g.students} o‘quvchi{g.pending ? ` · ${g.pending} kutyapti` : ''}
              </span>
              {g.name && (
                <Button
                  variant="soft"
                  className="w-auto py-1.5"
                  onClick={() => void run(() => post(`${base}/adopt`, { name: g.name }))}
                >
                  Sinf qilish
                </Button>
              )}
            </div>
          ))}
        </section>
      )}
    </div>
  )
}

function ClassCard({
  cls,
  base,
  onRun,
  open,
  onToggle,
  allClasses,
  members,
}: {
  cls: ClassRow
  base: string
  onRun(fn: () => Promise<unknown>): Promise<void>
  open: boolean
  onToggle(): void
  allClasses: ClassRow[]
  members: { id: number; name: string; access: string }[]
}) {
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(cls.name)
  const [copied, setCopied] = useState(false)
  const [picked, setPicked] = useState<number[]>([])
  const [target, setTarget] = useState('')
  const others = useMemo(() => allClasses.filter((c) => c.id !== cls.id), [allClasses, cls.id])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(cls.invite_link)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      window.prompt('Havolani nusxalang:', cls.invite_link)
    }
  }

  return (
    <div className="card flex flex-col gap-3 p-5">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          {editing ? (
            <div className="flex gap-2">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={clsx(field, 'min-w-0 flex-1 py-1.5')}
              />
              <Button
                className="w-auto py-1.5"
                onClick={() =>
                  void onRun(async () => {
                    await patch(`${base}/${cls.id}`, { name })
                    setEditing(false)
                  })
                }
              >
                Saqlash
              </Button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="text-lg font-extrabold hover:text-brand-700"
              title="Nomini o‘zgartirish"
            >
              🏫 {cls.name}
            </button>
          )}
          <p className="text-sm text-ink-soft">
            {cls.students} o‘quvchi{cls.pending ? ` · ${cls.pending} kutyapti` : ''}
          </p>
        </div>
        <button
          type="button"
          aria-label="O‘chirish"
          onClick={() => {
            if (window.confirm(`"${cls.name}" sinfi o‘chirilsinmi?`))
              void onRun(() => api(`${base}/${cls.id}`, { method: 'DELETE' }))
          }}
          className="grid size-8 place-items-center rounded-full bg-rose-50 text-rose-600"
        >
          <Trash2 size={14} />
        </button>
      </div>

      <div className="flex flex-col gap-2 rounded-2xl bg-brand-50 p-3 text-sm">
        <p className="flex items-center gap-1.5 font-bold">
          <Link2 size={15} /> Taklif havolasi
        </p>
        {cls.invite_link ? (
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-lg bg-white px-2 py-1 text-xs">
              {cls.invite_link}
            </code>
            <button
              type="button"
              onClick={() => void copy()}
              className="flex items-center gap-1 rounded-full bg-brand-500 px-3 py-1 text-xs font-bold text-white"
            >
              <Copy size={12} /> {copied ? 'Nusxalandi' : 'Nusxalash'}
            </button>
          </div>
        ) : (
          <p className="text-xs text-ink-soft">
            Bot nomi hali ma’lum emas (bot ishga tushgach chiqadi).
          </p>
        )}
        <label className="flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={cls.auto_approve}
            onChange={(e) =>
              void onRun(() => patch(`${base}/${cls.id}`, { auto_approve: e.target.checked }))
            }
          />
          Havola orqali kirganlarni avtomatik qabul qilish (so‘rovsiz)
        </label>
        <button
          type="button"
          onClick={() => {
            if (window.confirm('Yangi havola yaratilsinmi? Eski havola ishlamay qoladi.'))
              void onRun(() => patch(`${base}/${cls.id}`, { new_link: true }))
          }}
          className="self-start text-xs font-bold text-brand-600"
        >
          Yangi havola yaratish
        </button>
      </div>

      <button
        type="button"
        onClick={onToggle}
        className="self-start text-sm font-bold text-brand-600"
      >
        {open ? '▾' : '▸'} O‘quvchilar ({members.length})
      </button>
      {open && (
        <div className="flex flex-col gap-2">
          {members.map((m) => (
            <label key={m.id} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={picked.includes(m.id)}
                onChange={(e) =>
                  setPicked((p) => (e.target.checked ? [...p, m.id] : p.filter((x) => x !== m.id)))
                }
              />
              <span className="flex-1">{m.name}</span>
              {m.access !== 'approved' && (
                <span className="text-xs text-amber-700">{m.access}</span>
              )}
            </label>
          ))}
          {members.length === 0 && (
            <p className="text-sm text-ink-soft">Bu sinfda hali hech kim yo‘q.</p>
          )}
          {picked.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2">
              <span className="text-sm font-bold">{picked.length} ta →</span>
              <select
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                className={clsx(field, 'py-1.5')}
                aria-label="Qaysi sinfga"
              >
                <option value="">Sinfni tanlang…</option>
                {others.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
                <option value="none">Sinfsiz qoldirish</option>
              </select>
              <Button
                className="w-auto py-1.5"
                disabled={!target}
                onClick={() =>
                  void onRun(async () => {
                    await post(`${base}/move`, {
                      user_ids: picked,
                      class_id: target === 'none' ? null : Number(target),
                    })
                    setPicked([])
                    setTarget('')
                  })
                }
              >
                Ko‘chirish
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
