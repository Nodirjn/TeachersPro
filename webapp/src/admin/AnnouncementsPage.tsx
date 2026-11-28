import { useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { Send } from 'lucide-react'
import { useMemo, useState } from 'react'

import { Button, ErrorState, Segmented, Skeleton } from '@/components/ui'
import { api, ApiError, post } from '@/lib/api'

import { ago, useStudents } from './api'
import { PageTitle } from './OverviewPage'
import { useSchoolId } from './useSchoolId'

interface Item {
  id: number
  text: string
  target: string
  group_name: string | null
  recipients: number
  delivered: number
  failed: number
  status: string
  created_at: string | null
}

type Target = 'all' | 'class' | 'students'

/** Announcements: a message to the whole school, one class or chosen students (via the bot). */
export function AnnouncementsPage() {
  const schoolId = useSchoolId()
  const client = useQueryClient()
  const url = `/admin/schools/${schoolId}/announcements`
  const history = useQuery({
    queryKey: ['admin', 'school', schoolId, 'announcements'],
    queryFn: () => api<Item[]>(url),
    refetchInterval: (q) => (q.state.data?.some((i) => i.status === 'sending') ? 3000 : 30_000),
  })
  const students = useStudents(schoolId)
  const approved = useMemo(
    () => (students.data ?? []).filter((s) => s.access === 'approved'),
    [students.data],
  )
  const groups = useMemo(
    () => [...new Set(approved.map((s) => s.group).filter(Boolean))].sort(),
    [approved],
  )
  const [text, setText] = useState('')
  const [target, setTarget] = useState<Target>('all')
  const [group, setGroup] = useState('')
  const [picked, setPicked] = useState<number[]>([])
  const [filter, setFilter] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  const count =
    target === 'all'
      ? approved.length
      : target === 'class'
        ? approved.filter((s) => s.group === group).length
        : picked.length

  const send = async () => {
    if (!window.confirm(`Xabar ${count} ta o‘quvchiga botda yuborilsinmi?`)) return
    setBusy(true)
    setMessage(null)
    try {
      await post(url, { text, target, group_name: group || null, student_ids: picked })
      setText('')
      setPicked([])
      setMessage({ ok: true, text: '✅ Yuborilmoqda. Natija pastdagi tarixda ko‘rinadi.' })
      void client.invalidateQueries({ queryKey: ['admin', 'school', schoolId, 'announcements'] })
    } catch (e) {
      setMessage({ ok: false, text: e instanceof ApiError ? e.detail : 'Xatolik' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <PageTitle
        title="E’lonlar"
        sub="Xabar o‘quvchilarga maktab boti orqali Telegram’da boradi."
      />
      <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
        <section className="card flex flex-col gap-3 p-5">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={6}
            maxLength={3500}
            placeholder="Masalan: Ertaga dars soat 16:00 da boshlanadi. Uy vazifasini unutmang!"
            className="rounded-2xl border-2 border-line bg-surface p-3.5 text-sm outline-none focus:border-brand-400"
          />
          <Segmented<Target>
            value={target}
            onChange={setTarget}
            options={[
              { value: 'all', label: 'Hammaga' },
              { value: 'class', label: 'Sinfga' },
              { value: 'students', label: 'Tanlanganlarga' },
            ]}
          />
          {target === 'class' && (
            <select
              value={group}
              onChange={(e) => setGroup(e.target.value)}
              className="rounded-2xl border-2 border-line bg-surface px-3 py-2.5 text-sm"
              aria-label="Sinf"
            >
              <option value="">Sinfni tanlang…</option>
              {groups.map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          )}
          {target === 'students' && (
            <div className="flex flex-col gap-2">
              <input
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Qidirish…"
                className="rounded-2xl border-2 border-line bg-surface px-3 py-2 text-sm"
              />
              <div className="flex max-h-56 flex-col gap-1 overflow-y-auto rounded-2xl bg-brand-50 p-2">
                {approved
                  .filter((s) =>
                    `${s.name} ${s.group}`.toLowerCase().includes(filter.toLowerCase()),
                  )
                  .map((s) => (
                    <label key={s.id} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={picked.includes(s.id)}
                        onChange={(e) =>
                          setPicked((p) =>
                            e.target.checked ? [...p, s.id] : p.filter((x) => x !== s.id),
                          )
                        }
                      />
                      {s.name} <span className="text-xs text-ink-soft">{s.group}</span>
                    </label>
                  ))}
              </div>
            </div>
          )}
          <Button
            className="w-auto self-start"
            disabled={busy || !text.trim() || !count}
            onClick={() => void send()}
          >
            <Send size={16} /> {count} ta o‘quvchiga yuborish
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
          <h2 className="px-1 font-extrabold">Tarix</h2>
          {history.isPending && <Skeleton className="h-32" />}
          {history.error && <ErrorState error={history.error} onRetry={history.refetch} />}
          {history.data?.length === 0 && (
            <p className="card p-4 text-sm text-ink-soft">Hali e’lon yuborilmagan.</p>
          )}
          {history.data?.map((i) => (
            <div key={i.id} className="card flex flex-col gap-1 p-3.5 text-sm">
              <p className="line-clamp-3 whitespace-pre-line">{i.text}</p>
              <p className="text-xs text-ink-soft">
                {i.target === 'all'
                  ? 'Hammaga'
                  : i.target === 'class'
                    ? `🏫 ${i.group_name}`
                    : 'Tanlanganlarga'}{' '}
                · {ago(i.created_at)}
              </p>
              <p className="text-xs font-bold">
                {i.status === 'sending' ? '⏳ yuborilmoqda: ' : '✅ '}
                {i.delivered}/{i.recipients} yetkazildi
                {i.failed ? ` · ${i.failed} ta yetmadi (botni bloklagan)` : ''}
              </p>
            </div>
          ))}
        </section>
      </div>
    </div>
  )
}
