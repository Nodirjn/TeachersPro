import { useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { useState } from 'react'
import { Navigate } from 'react-router-dom'

import { Button, ErrorState, Skeleton } from '@/components/ui'
import { ApiError, patch, post } from '@/lib/api'

import { adminKeys, useTeachers, type TeacherRow } from './api'
import { PageTitle } from './OverviewPage'

const field =
  'rounded-2xl border-2 border-line bg-surface px-3.5 py-2.5 text-sm outline-none focus:border-brand-400'

function ids(text: string): number[] {
  return text
    .split(/[\s,]+/)
    .map((x) => x.trim())
    .filter((x) => /^\d{4,}$/.test(x))
    .map(Number)
}

/** Platform owners: every teacher (school), adding new ones, switching them off. */
export function TeachersPage({ owner }: { owner: boolean }) {
  const query = useTeachers(owner)
  if (!owner) return <Navigate to="/admin" replace />
  if (query.isPending) return <Skeleton className="h-96" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  return (
    <div className="flex flex-col gap-5">
      <PageTitle title="Ustozlar" sub="Har bir ustozning o‘z boti, o‘quvchilari va kontenti bor." />
      <div className="grid gap-3 lg:grid-cols-2">
        {query.data.map((t) => (
          <TeacherCard key={t.id} teacher={t} />
        ))}
      </div>
      <AddTeacher />
    </div>
  )
}

function TeacherCard({ teacher }: { teacher: TeacherRow }) {
  const client = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(teacher.name)
  const [admins, setAdmins] = useState(teacher.admin_ids.join(', '))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const save = async (body: Record<string, unknown>) => {
    setBusy(true)
    setError('')
    try {
      await patch(`/admin/teachers/${teacher.id}`, body)
      setEditing(false)
      void client.invalidateQueries({ queryKey: ['admin'] })
    } catch (e) {
      setError(e instanceof ApiError ? e.detail : 'Xatolik')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={clsx('card flex flex-col gap-3 p-5', !teacher.active && 'opacity-60')}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-lg font-extrabold">
            {teacher.name}{' '}
            {teacher.is_default && <span className="text-xs text-ink-soft">(asosiy)</span>}
          </p>
          <p className="text-sm text-ink-soft">
            {teacher.bot_username ? `@${teacher.bot_username}` : 'bot nomi hali yo‘q'} ·{' '}
            {teacher.bot_running
              ? '🟢 ishlayapti'
              : teacher.active
                ? '🟡 ishga tushmagan'
                : '⚪ o‘chirilgan'}
          </p>
        </div>
        <span className="rounded-full bg-brand-100 px-3 py-1 text-xs font-bold text-brand-700">
          {teacher.slug}
        </span>
      </div>
      <div className="grid grid-cols-3 gap-2 text-center">
        {[
          [teacher.students, 'o‘quvchi'],
          [teacher.active_week, 'shu hafta faol'],
          [teacher.pending, 'kutyapti'],
        ].map(([v, l]) => (
          <div key={String(l)} className="rounded-2xl bg-brand-50 p-2">
            <p className="text-xl font-extrabold text-brand-700">{v}</p>
            <p className="text-[11px] text-ink-soft">{l}</p>
          </div>
        ))}
      </div>
      {teacher.app_url && (
        <p className="truncate text-xs text-ink-soft">Mini App: {teacher.app_url}</p>
      )}
      {editing ? (
        <div className="flex flex-col gap-2">
          <input value={name} onChange={(e) => setName(e.target.value)} className={field} />
          <input
            value={admins}
            onChange={(e) => setAdmins(e.target.value)}
            placeholder="Admin Telegram ID lari (vergul bilan)"
            className={field}
          />
          {teacher.is_default && (
            <p className="text-xs text-ink-soft">
              ADMIN_TELEGRAM_IDS dagi adminlar har doim qoladi; bu yerda qo‘shimchalarini kiriting.
            </p>
          )}
          <div className="flex gap-2">
            <Button
              className="w-auto py-2"
              disabled={busy}
              onClick={() =>
                void save({ name, admin_ids: ids(admins).length ? ids(admins) : undefined })
              }
            >
              Saqlash
            </Button>
            <Button className="w-auto py-2" variant="soft" onClick={() => setEditing(false)}>
              Bekor qilish
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button className="w-auto py-2" variant="soft" onClick={() => setEditing(true)}>
            Tahrirlash
          </Button>
          {!teacher.is_default && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                const text = teacher.active
                  ? `${teacher.name} maktabi o‘chirilsinmi? Bot to‘xtaydi, ma’lumotlar saqlanadi.`
                  : `${teacher.name} maktabi qayta yoqilsinmi?`
                if (window.confirm(text)) void save({ active: !teacher.active })
              }}
              className={clsx(
                'rounded-full px-4 py-2 text-sm font-bold',
                teacher.active ? 'bg-rose-50 text-rose-600' : 'bg-emerald-50 text-emerald-700',
              )}
            >
              {teacher.active ? 'O‘chirish' : 'Yoqish'}
            </button>
          )}
        </div>
      )}
      {error && <p className="text-sm text-rose-600">{error}</p>}
    </div>
  )
}

function AddTeacher() {
  const client = useQueryClient()
  const [slug, setSlug] = useState('')
  const [name, setName] = useState('')
  const [token, setToken] = useState('')
  const [admins, setAdmins] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  const submit = async () => {
    setBusy(true)
    setMessage(null)
    try {
      const created = await post<TeacherRow>('/admin/teachers', {
        slug: slug.trim().toLowerCase(),
        name: name.trim(),
        bot_token: token.trim(),
        admin_ids: ids(admins),
      })
      setSlug('')
      setName('')
      setToken('')
      setAdmins('')
      setMessage({
        ok: true,
        text: created.bot_running
          ? `✅ ${created.name} qo‘shildi, boti ishga tushdi${created.bot_username ? ` (@${created.bot_username})` : ''}.`
          : `✅ ${created.name} qo‘shildi. Bot keyingi qayta ishga tushirishda yonadi.`,
      })
      void client.invalidateQueries({ queryKey: ['admin'] })
      void client.invalidateQueries({ queryKey: adminKeys.me })
    } catch (e) {
      setMessage({ ok: false, text: e instanceof ApiError ? e.detail : 'Xatolik yuz berdi' })
    } finally {
      setBusy(false)
    }
  }

  const ready = slug.length >= 3 && name.length >= 2 && token.length >= 20 && ids(admins).length > 0

  return (
    <section className="card flex flex-col gap-3 p-5 lg:max-w-2xl">
      <h2 className="text-lg font-extrabold">➕ Yangi ustoz qo‘shish</h2>
      <ol className="list-decimal pl-5 text-sm text-ink-soft">
        <li>Ustoz @BotFather’da o‘z botini yaratadi va tokenni sizga shaxsiy yuboradi.</li>
        <li>Ustoz @userinfobot orqali o‘z Telegram ID sini bilib oladi.</li>
        <li>Shu formani to‘ldiring: bot darhol ishga tushadi.</li>
      </ol>
      <div className="grid gap-2 sm:grid-cols-2">
        <input
          value={slug}
          onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
          placeholder="Qisqa nom: aziza"
          className={field}
          maxLength={32}
        />
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="To‘liq ism"
          className={field}
        />
      </div>
      <input
        type="password"
        autoComplete="off"
        value={token}
        onChange={(e) => setToken(e.target.value)}
        placeholder="BotFather token (yashirin, shifrlab saqlanadi)"
        className={field}
      />
      <input
        value={admins}
        onChange={(e) => setAdmins(e.target.value)}
        placeholder="Admin Telegram ID lari: 123456789, 987654321"
        className={field}
      />
      <Button className="w-auto self-start" disabled={busy || !ready} onClick={() => void submit()}>
        {busy ? 'Qo‘shilmoqda…' : 'Ustozni qo‘shish'}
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
  )
}
