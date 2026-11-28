import { useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { Bot, Clock, CreditCard, FastForward, Landmark, Plus, School, Sparkles } from 'lucide-react'
import { useState } from 'react'

import { Button, ErrorState, Skeleton } from '@/components/ui'
import { ApiError, post } from '@/lib/api'

import { errorText, field } from './form'
import { useAdminT } from './i18n'
import { PageTitle } from './OverviewPage'
import {
  day,
  useBilling,
  useConsole,
  useProfile,
  type Billing,
  type Invoice,
  type ProductState,
} from './saasApi'
import { useSchoolId } from './useSchoolId'

const STATE_TONE: Record<ProductState['state'], string> = {
  active: 'bg-emerald-100 text-emerald-700',
  exempt: 'bg-emerald-100 text-emerald-700',
  grace: 'bg-amber-100 text-amber-700',
  suspended: 'bg-rose-100 text-rose-700',
  unpaid: 'bg-rose-100 text-rose-700',
  off: 'bg-line text-ink-soft',
}

function StateBadge({ state }: { state: ProductState['state'] }) {
  const { t } = useAdminT()
  return (
    <span className={clsx('rounded-full px-2.5 py-0.5 text-xs font-bold', STATE_TONE[state])}>
      {t(`billing.state.${state}`)}
    </span>
  )
}

function StateLine({ s }: { s: ProductState }) {
  const { t } = useAdminT()
  if (s.state === 'exempt' || s.state === 'off' || !s.paid_until) return null
  if (s.state === 'active')
    return (
      <p className="text-sm text-ink-soft">
        {t('billing.paidUntil', { date: day(s.paid_until) })} ·{' '}
        {t('billing.daysLeft', { days: s.days_left })}
      </p>
    )
  return (
    <p className="text-sm font-semibold text-rose-600">
      {t('billing.overdue', { days: Math.abs(s.days_left ?? 0), date: day(s.grace_ends) })}
    </p>
  )
}

/** Pay an invoice: a (simulated) card, or report a bank transfer for the owner to confirm. */
function PayBox({
  invoice,
  billing,
  onDone,
}: {
  invoice: Invoice
  billing: Billing
  onDone(text: string): void
}) {
  const { t } = useAdminT()
  const [card, setCard] = useState(billing.test_cards[0] ?? '')
  const [note, setNote] = useState('')
  const [mode, setMode] = useState<'card' | 'transfer'>(
    billing.payments_mode === 'mock' ? 'card' : 'transfer',
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pretty = (n: string) => n.replace(/(\d{4})(?=\d)/g, '$1 ')

  const act = async (job: () => Promise<unknown>, ok: string) => {
    setBusy(true)
    setError('')
    try {
      await job()
      onDone(ok)
    } catch (e) {
      const code = e instanceof ApiError ? e.message : ''
      setError(t(`billing.fail.${code}`, { defaultValue: errorText(e) }))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-brand-50/60 p-4">
      <div className="flex gap-2">
        {billing.payments_mode === 'mock' && (
          <button
            type="button"
            onClick={() => setMode('card')}
            className={clsx(
              'flex flex-1 items-center justify-center gap-2 rounded-full py-2 text-sm font-bold',
              mode === 'card' ? 'bg-brand-500 text-white' : 'bg-white',
            )}
          >
            <CreditCard size={16} /> {t('billing.payCard')}
          </button>
        )}
        <button
          type="button"
          onClick={() => setMode('transfer')}
          className={clsx(
            'flex flex-1 items-center justify-center gap-2 rounded-full py-2 text-sm font-bold',
            mode === 'transfer' ? 'bg-brand-500 text-white' : 'bg-white',
          )}
        >
          <Landmark size={16} /> {t('billing.transfer')}
        </button>
      </div>
      {mode === 'card' ? (
        <>
          <label className="flex flex-col gap-1 text-sm font-bold">
            {t('billing.cardNumber')}
            <input
              className={field}
              value={pretty(card)}
              onChange={(e) => setCard(e.target.value.replace(/\D/g, '').slice(0, 16))}
              inputMode="numeric"
            />
          </label>
          {billing.test_cards.length > 1 && (
            <p className="text-xs text-ink-soft">
              {t('billing.testCards', {
                ok: pretty(billing.test_cards[0]),
                bad: pretty(billing.test_cards[1]),
              })}
            </p>
          )}
          <Button
            disabled={busy}
            onClick={() =>
              void act(
                () => post(`/admin/billing/invoices/${invoice.id}/pay`, { card_number: card }),
                t('billing.paid'),
              )
            }
          >
            {t('billing.pay', { amount: invoice.amount })}
          </Button>
        </>
      ) : (
        <>
          <label className="flex flex-col gap-1 text-sm font-bold">
            {t('billing.transferNote')}
            <textarea
              className={field}
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <span className="text-xs font-normal text-ink-soft">{t('billing.transferHint')}</span>
          </label>
          <Button
            disabled={busy || note.trim().length < 4}
            onClick={() =>
              void act(
                () => post(`/admin/billing/invoices/${invoice.id}/transfer`, { note }),
                t('billing.sent'),
              )
            }
          >
            {t('billing.send')}
          </Button>
        </>
      )}
      {error && <p className="rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    </div>
  )
}

function InvoiceTable({ invoices }: { invoices: Invoice[] }) {
  const { t } = useAdminT()
  if (!invoices.length) return <p className="text-sm text-ink-soft">{t('common.none')}</p>
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="text-xs text-ink-soft">
          <tr>
            <th className="py-2">{t('billing.number')}</th>
            <th>{t('billing.product')}</th>
            <th>{t('billing.amount')}</th>
            <th>{t('billing.status')}</th>
            <th>{t('billing.method')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {invoices.map((inv) => (
            <tr key={inv.id}>
              <td className="py-2 font-mono text-xs">{inv.number}</td>
              <td>
                {t(`billing.prod.${inv.product}`)}
                {inv.months > 0 && ` · ${t('billing.months', { count: inv.months })}`}
              </td>
              <td className="font-bold">${inv.amount}</td>
              <td>
                {t(`billing.inv.${inv.status}`)}
                {inv.failure && (
                  <span className="block text-xs text-rose-600">
                    {t(`billing.fail.${inv.failure}`, { defaultValue: inv.failure })}
                  </span>
                )}
              </td>
              <td className="text-xs text-ink-soft">{inv.method || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Plans({
  product,
  price,
  disabled,
  onPick,
}: {
  product: 'platform' | 'ai'
  price: number
  disabled: boolean
  onPick(product: 'platform' | 'ai', months: number): void
}) {
  const { t } = useAdminT()
  return (
    <div className="flex flex-wrap gap-2">
      {[1, 3, 6, 12].map((m) => (
        <button
          key={m}
          type="button"
          disabled={disabled}
          onClick={() => onPick(product, m)}
          className="rounded-2xl border-2 border-line px-3 py-2 text-sm font-bold hover:border-brand-400 disabled:opacity-40"
        >
          {t('billing.months', { count: m })} · $
          {(price * m * (m >= 12 ? 0.8 : m >= 6 ? 0.9 : 1)).toFixed(0)}
          {m >= 6 && (
            <span className="ml-1 text-xs text-emerald-600">
              {m >= 12 ? t('billing.off20') : t('billing.off10')}
            </span>
          )}
        </button>
      ))}
    </div>
  )
}

/** Teacher: Admin panel → Billing. */
export function BillingPage() {
  const { t } = useAdminT()
  const schoolId = useSchoolId()
  const client = useQueryClient()
  const billing = useBilling(schoolId)
  const [paying, setPaying] = useState<Invoice | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  if (billing.error)
    return <ErrorState error={billing.error} onRetry={() => void billing.refetch()} />
  if (!billing.data) return <Skeleton className="h-96" />
  const b = billing.data
  const refresh = () => client.invalidateQueries({ queryKey: ['admin'] })
  const open = (product: string) =>
    b.invoices.find((i) => i.product === product && i.status === 'open')
  const waiting = (product: string) =>
    b.invoices.find((i) => i.product === product && i.status === 'pending_review')

  const start = async (product: 'setup' | 'platform' | 'ai', months = 1) => {
    setError('')
    setMessage('')
    try {
      setPaying(
        await post<Invoice>(`/admin/schools/${schoolId}/billing/invoices`, { product, months }),
      )
    } catch (e) {
      setError(errorText(e))
    }
  }
  const done = async (text: string) => {
    setPaying(null)
    setMessage(text)
    await refresh()
  }

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <PageTitle title={t('billing.title')} sub={t('billing.sub')} />
      {b.exempt && (
        <p className="card p-4 text-sm font-semibold text-emerald-700">{t('billing.exempt')}</p>
      )}
      {message && (
        <p className="rounded-2xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-700">
          {message}
        </p>
      )}
      {error && <p className="rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}

      {!b.exempt && !b.setup_paid && (
        <div className="card flex flex-col gap-3 border-2 border-brand-300 p-5">
          <div className="flex items-start gap-3">
            <Sparkles className="text-brand-600" />
            <div className="flex-1">
              <p className="font-extrabold">
                {t('billing.setup')} — ${b.prices.setup}
              </p>
              <p className="text-sm text-ink-soft">{t('billing.setupText')}</p>
              {b.platform.state === 'active' && (
                <p className="mt-1 text-xs font-semibold text-brand-600">
                  {t('billing.trial')}: {t('billing.daysLeft', { days: b.platform.days_left })}
                </p>
              )}
            </div>
          </div>
          {waiting('setup') ? (
            <p className="text-sm font-semibold text-amber-700">
              {t('billing.inv.pending_review')}
            </p>
          ) : paying?.product === 'setup' ? (
            <PayBox invoice={paying} billing={b} onDone={(m) => void done(m)} />
          ) : (
            <Button
              className="w-auto!"
              onClick={() => void (open('setup') ? setPaying(open('setup')!) : start('setup'))}
            >
              {t('billing.payNow')}
            </Button>
          )}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <div className="card flex flex-col gap-3 p-5">
          <div className="flex items-center gap-2">
            <School size={20} className="text-brand-600" />
            <p className="flex-1 font-extrabold">{t('billing.platform')}</p>
            <StateBadge state={b.platform.state} />
          </div>
          <p className="text-xs text-ink-soft">{t('billing.platformHint')}</p>
          <StateLine s={b.platform} />
          {!b.exempt && (
            <>
              <p className="text-sm font-bold">
                {t('billing.buy')} · ${b.prices.platform} {t('billing.perMonth')}
              </p>
              <Plans
                product="platform"
                price={b.prices.platform}
                disabled={!b.setup_paid}
                onPick={(p, m) => void start(p, m)}
              />
              {paying?.product === 'platform' && (
                <PayBox invoice={paying} billing={b} onDone={(m) => void done(m)} />
              )}
              {waiting('platform') && (
                <p className="text-sm font-semibold text-amber-700">
                  {t('billing.inv.pending_review')}
                </p>
              )}
            </>
          )}
        </div>
        <div className="card flex flex-col gap-3 p-5">
          <div className="flex items-center gap-2">
            <Bot size={20} className="text-violet-600" />
            <p className="flex-1 font-extrabold">{t('billing.ai')}</p>
            <StateBadge state={b.ai.state} />
          </div>
          <p className="text-xs text-ink-soft">{t('billing.aiHint')}</p>
          <StateLine s={b.ai} />
          {!b.exempt && (
            <>
              <p className="text-sm font-bold">
                {t('billing.buy')} · ${b.prices.ai} {t('billing.perMonth')}
              </p>
              <Plans
                product="ai"
                price={b.prices.ai}
                disabled={!b.setup_paid}
                onPick={(p, m) => void start(p, m)}
              />
              {paying?.product === 'ai' && (
                <PayBox invoice={paying} billing={b} onDone={(m) => void done(m)} />
              )}
              {waiting('ai') && (
                <p className="text-sm font-semibold text-amber-700">
                  {t('billing.inv.pending_review')}
                </p>
              )}
              {b.ai.enabled && (
                <button
                  type="button"
                  className="self-start text-xs font-bold text-ink-soft underline"
                  onClick={() =>
                    void post(`/admin/schools/${schoolId}/billing/ai`, { enabled: false }).then(
                      refresh,
                    )
                  }
                >
                  {t('billing.aiOff')}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      <div className="card flex flex-col gap-3 p-5">
        <p className="font-extrabold">{t('billing.invoices')}</p>
        <InvoiceTable invoices={b.invoices} />
      </div>
    </div>
  )
}

/** Owner: every school's plan, transfers to confirm, manual changes and the test clock. */
export function BillingConsolePage({ owner }: { owner: boolean }) {
  const { t } = useAdminT()
  const client = useQueryClient()
  const console = useConsole(owner)
  const schoolId = useSchoolId()
  const profile = useProfile(schoolId)
  const [error, setError] = useState('')
  const [form, setForm] = useState({ slug: '', name: '', admin: '', target: 'ko' })

  if (!owner) return null
  if (console.error)
    return <ErrorState error={console.error} onRetry={() => void console.refetch()} />
  if (!console.data) return <Skeleton className="h-96" />
  const c = console.data
  const refresh = () => client.invalidateQueries({ queryKey: ['admin'] })
  const act = async (job: () => Promise<unknown>) => {
    setError('')
    try {
      await job()
      await refresh()
    } catch (e) {
      setError(errorText(e))
    }
  }
  const name = (id: number) => c.schools.find((s) => s.id === id)?.name ?? `#${id}`

  return (
    <div className="flex flex-col gap-4">
      <PageTitle title={t('console.title')} sub={t('console.sub')} />
      {error && <p className="rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}

      <div className="grid gap-4 md:grid-cols-3">
        <div className="card p-5">
          <p className="text-xs font-bold text-ink-soft">{t('console.revenue')}</p>
          <p className="text-3xl font-extrabold">${c.revenue.toFixed(0)}</p>
        </div>
        {c.clock_available && (
          <div className="card flex flex-col gap-2 p-5 md:col-span-2">
            <p className="flex items-center gap-2 font-extrabold">
              <Clock size={18} /> {t('console.clock')}
            </p>
            <p className="text-xs text-ink-soft">{t('console.clockHint')}</p>
            <p className="text-sm font-semibold">
              {t('console.clockNow', { date: day(c.now), days: c.clock_offset_days })}
            </p>
            <div className="flex flex-wrap gap-2">
              {[1, 7, 30].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() =>
                    void act(() =>
                      post('/admin/billing/clock', { offset_days: c.clock_offset_days + d }),
                    )
                  }
                  className="flex items-center gap-1 rounded-full bg-brand-100 px-3 py-1.5 text-sm font-bold text-brand-700"
                >
                  <FastForward size={14} /> +{d} {t('common.days')}
                </button>
              ))}
              <button
                type="button"
                onClick={() => void act(() => post('/admin/billing/clock', { offset_days: 0 }))}
                className="rounded-full bg-line px-3 py-1.5 text-sm font-bold"
              >
                {t('console.reset')}
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="card flex flex-col gap-3 p-5">
        <p className="font-extrabold">{t('console.pending')}</p>
        {c.pending.length === 0 && (
          <p className="text-sm text-ink-soft">{t('console.noPending')}</p>
        )}
        {c.pending.map((inv) => (
          <div
            key={inv.id}
            className="flex flex-wrap items-center gap-3 rounded-2xl bg-amber-50 p-3"
          >
            <div className="min-w-0 flex-1">
              <p className="font-bold">
                {name(inv.school_id)} · {t(`billing.prod.${inv.product}`)}
                {inv.months > 0 && ` · ${t('billing.months', { count: inv.months })}`} · $
                {inv.amount}
              </p>
              <p className="text-sm text-ink-soft">“{inv.receipt_note}”</p>
            </div>
            <Button
              className="w-auto!"
              onClick={() => void act(() => post(`/admin/billing/invoices/${inv.id}/confirm`, {}))}
            >
              {t('console.confirm')}
            </Button>
            <Button
              variant="soft"
              className="w-auto!"
              onClick={() =>
                void act(() =>
                  post(`/admin/billing/invoices/${inv.id}/reject`, {
                    reason: window.prompt(t('console.reason')) ?? '',
                  }),
                )
              }
            >
              {t('console.reject')}
            </Button>
          </div>
        ))}
      </div>

      <div className="card flex flex-col gap-3 p-5">
        <p className="font-extrabold">{t('console.schools')}</p>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-ink-soft">
              <tr>
                <th className="py-2" />
                <th>{t('billing.platform')}</th>
                <th>{t('billing.ai')}</th>
                <th>{t('console.extend')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {c.schools.map((s) => (
                <tr key={s.id} className="align-top">
                  <td className="py-3 pr-3">
                    <p className="font-bold">{s.name}</p>
                    <p className="text-xs text-ink-soft">
                      {s.exempt
                        ? t('console.exempt')
                        : s.setup_paid
                          ? t('console.setupPaid')
                          : t('console.setupUnpaid')}
                    </p>
                  </td>
                  <td className="py-3 pr-3">
                    <StateBadge state={s.platform.state} />
                    <p className="mt-1 text-xs text-ink-soft">{day(s.platform.paid_until)}</p>
                  </td>
                  <td className="py-3 pr-3">
                    <StateBadge state={s.ai.state} />
                    <p className="mt-1 text-xs text-ink-soft">{day(s.ai.paid_until)}</p>
                  </td>
                  <td className="py-3">
                    {!s.exempt && (
                      <div className="flex flex-wrap gap-1">
                        {(['platform', 'ai'] as const).map((product) =>
                          [30, -30].map((d) => (
                            <button
                              key={`${product}${d}`}
                              type="button"
                              onClick={() =>
                                void act(() =>
                                  post(`/admin/billing/schools/${s.id}/extend`, {
                                    product,
                                    days: d,
                                  }),
                                )
                              }
                              className="rounded-full bg-line/70 px-2 py-1 text-xs font-bold"
                            >
                              {t(`billing.prod.${product}`)} {d > 0 ? '+' : ''}
                              {d}
                            </button>
                          )),
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {c.clock_available && (
        <div className="card flex flex-col gap-3 p-5">
          <p className="flex items-center gap-2 font-extrabold">
            <Plus size={18} /> {t('console.newSchool')}
          </p>
          <div className="grid gap-2 md:grid-cols-4">
            <input
              className={field}
              placeholder={t('console.slug')}
              value={form.slug}
              onChange={(e) => setForm({ ...form, slug: e.target.value })}
            />
            <input
              className={field}
              placeholder={t('console.name')}
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
            <input
              className={field}
              placeholder={t('console.adminId')}
              value={form.admin}
              inputMode="numeric"
              onChange={(e) => setForm({ ...form, admin: e.target.value.replace(/\D/g, '') })}
            />
            <select
              className={field}
              value={form.target}
              onChange={(e) => setForm({ ...form, target: e.target.value })}
            >
              {profile.data?.catalog.target.map((l) => (
                <option key={l.code} value={l.code}>
                  {t('console.target')}: {l.name}
                </option>
              ))}
            </select>
          </div>
          <Button
            className="w-auto! self-start"
            disabled={!form.slug || !form.name || !form.admin}
            onClick={() =>
              void act(async () => {
                const ui = ['uz', form.target].filter(
                  (x, i, a) => a.indexOf(x) === i && ['uz', 'en', 'ru', 'ko', 'tr'].includes(x),
                )
                await post('/admin/demo-schools', {
                  slug: form.slug,
                  name: form.name,
                  admin_ids: [Number(form.admin)],
                  target_language: form.target,
                  ui_languages: ui.length > 1 ? ui : ['uz', 'en'],
                })
                setForm({ slug: '', name: '', admin: '', target: 'ko' })
              })
            }
          >
            {t('common.create')}
          </Button>
        </div>
      )}

      <div className="card flex flex-col gap-3 p-5">
        <p className="font-extrabold">{t('console.recent')}</p>
        <InvoiceTable invoices={c.recent} />
      </div>
    </div>
  )
}
