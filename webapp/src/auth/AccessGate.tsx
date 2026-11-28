import { GraduationCap, Hourglass, RefreshCw, Send, XCircle } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useBrand } from '@/api/hooks'
import type { User } from '@/api/types'
import { Button } from '@/components/ui'
import { api, ApiError, post } from '@/lib/api'
import { closeToChat, isTelegram } from '@/lib/telegram'

const GROUPS = ['9', '10', '11', 'Talaba', 'Kattalar']
const POLL_MS = 20_000

/**
 * Shown instead of the app until Laylo or Nodir approves the student:
 * a request form, the waiting screen, or the "declined" screen.
 */
export function AccessGate({ user, onChange }: { user: User; onChange(user: User): void }) {
  const { t } = useTranslation()
  const brand = useBrand()
  const [name, setName] = useState(
    user.real_name || [user.first_name, user.last_name].filter(Boolean).join(' '),
  )
  const [group, setGroup] = useState(user.group_name)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [now, setNow] = useState(() => Date.now())
  const [loadedAt] = useState(() => Date.now())
  // The school's classes; when there are any, the student picks one of them.
  const [classes, setClasses] = useState<string[]>([])
  useEffect(() => {
    api<string[]>('/me/classes')
      .then(setClasses)
      .catch(() => setClasses([]))
  }, [])

  const refresh = async () => {
    try {
      onChange(await api<User>('/me'))
    } catch {
      /* keep the current screen */
    }
  }

  // While waiting, check now and then so the app opens by itself once approved.
  useEffect(() => {
    if (user.access !== 'pending') return
    const id = window.setInterval(() => void refresh(), POLL_MS)
    return () => window.clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.access])

  const waitLeft = user.retry_in_seconds
    ? Math.max(0, Math.ceil(user.retry_in_seconds - (now - loadedAt) / 1000))
    : 0
  useEffect(() => {
    if (!waitLeft) return
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [waitLeft])

  const submit = async () => {
    setBusy(true)
    setError('')
    try {
      onChange(await post<User>('/me/access-request', { name: name.trim(), group: group.trim() }))
    } catch (e) {
      setError(
        e instanceof ApiError && (e.status === 422 || e.detail === 'access_group')
          ? t('access.badInput')
          : t('errors.generic'),
      )
    } finally {
      setBusy(false)
    }
  }

  const shell = (icon: React.ReactNode, title: string, body: React.ReactNode) => (
    <div className="grid min-h-dvh place-items-center p-6">
      <div className="card flex w-full max-w-sm flex-col items-center gap-4 p-7 text-center">
        {icon}
        <p className="text-xl font-extrabold">{title}</p>
        {body}
      </div>
    </div>
  )

  if (user.access === 'pending') {
    return shell(
      <span className="grid size-16 place-items-center rounded-3xl bg-amber-100 text-amber-600">
        <Hourglass size={32} />
      </span>,
      t('access.pendingTitle'),
      <>
        <p className="text-sm leading-relaxed text-ink-soft">{t('access.pendingText')}</p>
        <div className="w-full rounded-2xl bg-brand-50 p-3 text-left text-sm">
          <p>
            👤 <b>{user.real_name}</b>
          </p>
          <p>🏫 {user.group_name}</p>
        </div>
        <Button variant="soft" onClick={() => void refresh()}>
          <RefreshCw size={18} /> {t('access.check')}
        </Button>
        {isTelegram && (
          <button
            type="button"
            onClick={closeToChat}
            className="text-sm font-semibold text-ink-soft underline"
          >
            {t('access.toChat')}
          </button>
        )}
      </>,
    )
  }

  if (user.access === 'rejected' && waitLeft > 0) {
    return shell(
      <span className="grid size-16 place-items-center rounded-3xl bg-rose-100 text-rose-600">
        <XCircle size={32} />
      </span>,
      t('access.rejectedTitle'),
      <>
        <p className="text-sm leading-relaxed text-ink-soft">{t('access.rejectedText')}</p>
        <p className="rounded-full bg-brand-50 px-4 py-2 font-extrabold tabular-nums text-brand-700">
          ⏱ {Math.floor(waitLeft / 60)}:{String(waitLeft % 60).padStart(2, '0')}
        </p>
      </>,
    )
  }

  // New (or rejected and allowed to ask again): the request form.
  return shell(
    <span className="grid size-16 place-items-center rounded-3xl bg-gradient-to-br from-brand-400 to-brand-700 text-white shadow-card">
      <GraduationCap size={32} />
    </span>,
    t('access.formTitle'),
    <form
      className="flex w-full flex-col gap-3 text-left"
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
    >
      <p className="text-center text-sm leading-relaxed text-ink-soft">
        {user.access === 'rejected'
          ? t('access.again')
          : t('access.formText', { school: brand.title })}
      </p>
      <label className="flex flex-col gap-1 text-sm font-bold">
        {t('access.name')}
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={64}
          placeholder="Aziza Karimova"
          className="rounded-2xl border-2 border-line bg-surface px-3.5 py-3 text-base font-semibold outline-none focus:border-brand-400"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm font-bold">
        {t('access.group')}
        {classes.length > 0 ? (
          <select
            value={classes.includes(group) ? group : ''}
            onChange={(e) => setGroup(e.target.value)}
            className="rounded-2xl border-2 border-line bg-surface px-3.5 py-3 text-base font-semibold outline-none focus:border-brand-400"
          >
            <option value="">—</option>
            {classes.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        ) : (
          <input
            value={group}
            onChange={(e) => setGroup(e.target.value)}
            maxLength={20}
            placeholder="10-A"
            className="rounded-2xl border-2 border-line bg-surface px-3.5 py-3 text-base font-semibold outline-none focus:border-brand-400"
          />
        )}
      </label>
      <div className="flex flex-wrap gap-1.5">
        {(classes.length ? [] : GROUPS).map((g) => (
          <button
            key={g}
            type="button"
            onClick={() => setGroup(g)}
            className="pressable rounded-full bg-brand-50 px-3 py-1 text-xs font-bold text-brand-700"
          >
            {g}
          </button>
        ))}
      </div>
      {error && <p className="text-sm font-semibold text-rose-600">{error}</p>}
      <Button type="submit" disabled={busy || name.trim().length < 3 || !group.trim()}>
        <Send size={18} /> {t('access.send')}
      </Button>
    </form>,
  )
}
