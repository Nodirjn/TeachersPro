import { useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { ChevronRight, Download, Plus, Trash2, Upload } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'

import { Button, ErrorState, Skeleton } from '@/components/ui'
import { del, getAccessToken, post, put, upload } from '@/lib/api'

import { errorText, field } from './form'
import { useAdminT } from './i18n'
import { PageTitle } from './OverviewPage'
import { useCollectionRows, useCollections, useProfile, type AdminCollection } from './saasApi'
import { useSchoolId } from './useSchoolId'

const ICONS = [
  '📘',
  '📗',
  '📙',
  '🌱',
  '🗓️',
  '🎮',
  '🧠',
  '⭐',
  '🔥',
  '🏆',
  '🇰🇷',
  '🇹🇷',
  '🇬🇧',
  '🇷🇺',
  '🇩🇪',
  '🇯🇵',
]
const COLORS = ['#6366f1', '#10b981', '#0ea5e9', '#f59e0b', '#e11d48', '#a855f7']
type Kind = 'word_units' | 'word_path'

const isVocab = (c: AdminCollection) => c.kind === 'word_units' || c.kind === 'word_path'

/** Vocabulary types (like “Beginner 1000” and “Enterprise 3”): the teacher names one and
 * uploads a CSV; units, games and the rest are made from it. */
export function VocabularyAdminPage() {
  const { t } = useAdminT()
  const schoolId = useSchoolId()
  const navigate = useNavigate()
  const client = useQueryClient()
  const list = useCollections(schoolId)
  const [form, setForm] = useState({
    title: '',
    subtitle: '',
    kind: 'word_units' as Kind,
    icon: '📘',
    color: COLORS[0],
    per_day: 10,
  })
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')

  const create = async () => {
    setError('')
    try {
      const made = await post<AdminCollection>(`/admin/schools/${schoolId}/collections`, {
        ...form,
        placement: 'practice',
        skill: 'vocabulary',
        published: true,
      })
      await client.invalidateQueries({ queryKey: ['admin', 'collections', schoolId] })
      navigate(`/admin/s/${schoolId}/vocabulary/${made.id}`)
    } catch (e) {
      setError(errorText(e))
    }
  }

  if (list.error) return <ErrorState error={list.error} onRetry={() => void list.refetch()} />
  const types = (list.data ?? []).filter(isVocab)
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <PageTitle title={t('vocab.title')} sub={t('vocab.sub')} />
      {list.isPending ? (
        <Skeleton className="h-32" />
      ) : (
        types.map((c) => (
          <Link
            key={c.id}
            to={`/admin/s/${schoolId}/vocabulary/${c.id}`}
            className="card pressable flex items-center gap-4 p-4"
          >
            <span
              className="grid size-12 shrink-0 place-items-center rounded-2xl text-2xl"
              style={{ background: `${c.color}22` }}
            >
              {c.icon}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-extrabold">{c.title}</span>
              <span className="block text-xs text-ink-soft">
                {c.items
                  ? c.kind === 'word_path'
                    ? t('vocab.pathLine', { words: c.items, days: c.groups })
                    : t('vocab.unitsLine', { words: c.items, units: c.groups })
                  : t('vocab.empty')}
              </span>
            </span>
            {!c.items && (
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-700">
                CSV
              </span>
            )}
            <ChevronRight className="text-ink-soft" size={20} />
          </Link>
        ))
      )}
      {!open ? (
        <Button className="w-auto! self-start" onClick={() => setOpen(true)}>
          <Plus size={16} /> {t('vocab.new')}
        </Button>
      ) : (
        <div className="card flex flex-col gap-3 p-5">
          <p className="font-extrabold">{t('vocab.new')}</p>
          <div className="grid gap-2 md:grid-cols-2">
            <input
              className={field}
              placeholder={t('vocab.name')}
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
            />
            <input
              className={field}
              placeholder={t('vocab.line')}
              value={form.subtitle}
              onChange={(e) => setForm({ ...form, subtitle: e.target.value })}
            />
          </div>
          <div className="grid gap-2 md:grid-cols-2">
            {(['word_units', 'word_path'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setForm({ ...form, kind: k })}
                className={clsx(
                  'flex flex-col items-start gap-1 rounded-2xl border-2 p-3 text-left',
                  form.kind === k ? 'border-brand-500 bg-brand-50' : 'border-line',
                )}
              >
                <span className="font-extrabold">
                  {k === 'word_units' ? '🎮' : '🗓️'} {t(`vocab.kinds.${k}.title`)}
                </span>
                <span className="text-xs text-ink-soft">{t(`vocab.kinds.${k}.text`)}</span>
              </button>
            ))}
          </div>
          {form.kind === 'word_path' && (
            <label className="flex items-center gap-2 text-sm font-bold">
              {t('vocab.perDay')}
              <input
                type="number"
                min={1}
                max={100}
                className={clsx(field, 'w-24')}
                value={form.per_day}
                onChange={(e) => setForm({ ...form, per_day: Number(e.target.value) })}
              />
            </label>
          )}
          <div className="flex flex-wrap items-center gap-1.5">
            {ICONS.map((icon) => (
              <button
                key={icon}
                type="button"
                onClick={() => setForm({ ...form, icon })}
                className={clsx(
                  'grid size-9 place-items-center rounded-xl border-2 text-lg',
                  form.icon === icon ? 'border-brand-500 bg-brand-50' : 'border-line',
                )}
              >
                {icon}
              </button>
            ))}
            <span className="mx-2 h-6 w-px bg-line" />
            {COLORS.map((color) => (
              <button
                key={color}
                type="button"
                aria-label={color}
                onClick={() => setForm({ ...form, color })}
                className={clsx(
                  'size-7 rounded-full border-4',
                  form.color === color ? 'border-ink/40' : 'border-transparent',
                )}
                style={{ background: color }}
              />
            ))}
          </div>
          {error && <p className="rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
          <div className="flex gap-2">
            <Button
              className="w-auto!"
              disabled={form.title.trim().length < 1}
              onClick={() => void create()}
            >
              {t('vocab.create')}
            </Button>
            <Button variant="soft" className="w-auto!" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

async function downloadTemplate(schoolId: number, kind: string) {
  const res = await fetch(
    `${import.meta.env.VITE_API_URL ?? ''}/api/v1/admin/schools/${schoolId}/collections/template/${kind}`,
    { headers: { Authorization: `Bearer ${getAccessToken() ?? ''}` } },
  )
  if (!res.ok) return
  const url = URL.createObjectURL(await res.blob())
  const a = document.createElement('a')
  a.href = url
  a.download = 'vocabulary-namuna.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** One vocabulary type: drop the CSV, read what it must contain, see the units it made. */
export function VocabularyTypePage() {
  const { t } = useAdminT()
  const schoolId = useSchoolId()
  const id = Number(useParams().id)
  const navigate = useNavigate()
  const client = useQueryClient()
  const list = useCollections(schoolId)
  const profile = useProfile(schoolId)
  const rows = useCollectionRows(schoolId, id)
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const c = list.data?.find((x) => x.id === id)

  const units = useMemo(() => {
    const out = new Map<number, { count: number; examples: number; sample: string[] }>()
    for (const r of rows.data ?? []) {
      const u = out.get(r.group) ?? { count: 0, examples: 0, sample: [] }
      u.count += 1
      if (r.example && r.term && r.example.toLowerCase().includes(r.term.toLowerCase()))
        u.examples += 1
      if (u.sample.length < 4) u.sample.push(r.term)
      out.set(r.group, u)
    }
    return [...out.entries()].sort((a, b) => a[0] - b[0])
  }, [rows.data])

  const refresh = async () => {
    await client.invalidateQueries({ queryKey: ['admin', 'collection-items', schoolId, id] })
    await client.invalidateQueries({ queryKey: ['admin', 'collections', schoolId] })
  }
  const send = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    setMessage(null)
    const form = new FormData()
    form.append('file', file)
    try {
      const res = await upload<AdminCollection>(
        `/admin/schools/${schoolId}/collections/${id}/upload`,
        form,
      )
      await refresh()
      setMessage({
        ok: true,
        text: t('vocab.uploaded', { words: res.items, units: res.groups }),
      })
    } catch (e) {
      setMessage({ ok: false, text: errorText(e) })
    } finally {
      setBusy(false)
    }
  }
  const remove = async () => {
    if (!c || !window.confirm(t('builder.confirmDelete', { title: c.title }))) return
    await del(`/admin/schools/${schoolId}/collections/${id}`)
    await client.invalidateQueries({ queryKey: ['admin', 'collections', schoolId] })
    navigate(`/admin/s/${schoolId}/vocabulary`)
  }
  const toggle = async () => {
    if (!c) return
    await put(`/admin/schools/${schoolId}/collections/${id}`, { ...c, published: !c.published })
    await refresh()
  }

  if (list.isPending) return <Skeleton className="h-96" />
  if (!c) return <ErrorState error={new Error('not_found')} />
  const target = profile.data?.catalog.target.find((l) => l.code === profile.data?.target_language)
  const group = c.kind === 'word_path' ? 'day' : 'unit'
  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <div className="flex items-center gap-3">
        <span
          className="grid size-14 place-items-center rounded-2xl text-3xl"
          style={{ background: `${c.color}22` }}
        >
          {c.icon}
        </span>
        <div className="flex-1">
          <h1 className="text-2xl font-extrabold">{c.title}</h1>
          <p className="text-sm text-ink-soft">
            {t(`vocab.kinds.${c.kind}.title`)}
            {target && ` · ${target.name}`}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void toggle()}
          className="text-sm font-bold text-brand-600"
        >
          {c.published ? t('vocab.hide') : t('vocab.show')}
        </button>
        <button type="button" onClick={() => void remove()} className="p-2 text-rose-500">
          <Trash2 size={18} />
        </button>
      </div>

      <div className="card flex flex-col gap-3 p-5">
        <p className="font-extrabold">📥 {t('vocab.uploadTitle')}</p>
        <button
          type="button"
          onClick={() => input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault()
            setOver(true)
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault()
            setOver(false)
            void send(e.dataTransfer.files?.[0])
          }}
          className={clsx(
            'flex flex-col items-center gap-2 rounded-3xl border-2 border-dashed p-8 text-center',
            over ? 'border-brand-500 bg-brand-50' : 'border-line',
          )}
        >
          <Upload size={28} className="text-brand-600" />
          <span className="font-extrabold">
            {busy ? t('vocab.reading') : c.items ? t('vocab.replace') : t('vocab.drop')}
          </span>
          <span className="text-xs text-ink-soft">CSV · Excel (.xlsx)</span>
        </button>
        <input
          ref={input}
          type="file"
          accept=".csv,.xlsx"
          hidden
          onChange={(e) => {
            void send(e.target.files?.[0])
            e.target.value = ''
          }}
        />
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

        {/* What the file must contain. */}
        <div className="flex flex-col gap-2 rounded-2xl bg-bg p-4 text-sm">
          <p className="font-extrabold">{t('vocab.formatTitle')}</p>
          <ul className="flex flex-col gap-1 text-ink-soft">
            <li>
              <b className="text-ink">{group}</b> — {t(`vocab.cols.${group}`)}
            </li>
            <li>
              <b className="text-ink">word</b> —{' '}
              {t('vocab.cols.word', { lang: target?.name ?? '' })}
            </li>
            <li>
              <b className="text-ink">translation</b> — {t('vocab.cols.translation')}
            </li>
            <li>
              <b className="text-ink">definition</b> — {t('vocab.cols.definition')}
            </li>
            <li>
              <b className="text-ink">example</b> — {t('vocab.cols.example')}
            </li>
          </ul>
          <p className="text-xs text-ink-soft">{t('vocab.formatNote')}</p>
          <pre className="overflow-x-auto rounded-xl bg-surface p-3 text-xs">
            {`${group},word,translation,definition,example\n1,school,maktab,a place where children learn,My school is near my house.\n1,apple,olma,a round fruit,I eat an apple every day.`}
          </pre>
          <button
            type="button"
            onClick={() => void downloadTemplate(schoolId, c.kind)}
            className="flex items-center gap-1.5 self-start font-bold text-brand-600"
          >
            <Download size={16} /> {t('vocab.template')}
          </button>
        </div>
      </div>

      {units.length > 0 && (
        <div className="card flex flex-col gap-3 p-5">
          <p className="font-extrabold">
            {t('vocab.result', { units: units.length, words: rows.data?.length ?? 0 })}
          </p>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {units.map(([n, u]) => (
              <div key={n} className="rounded-2xl bg-bg p-3">
                <p className="font-bold" style={{ color: c.color }}>
                  {c.kind === 'word_path' ? t('vocab.day', { n }) : t('vocab.unit', { n })}
                </p>
                <p className="text-xs text-ink-soft">
                  {t('vocab.words', { count: u.count })} · Fill the Gap: {u.examples}
                </p>
                <p className="truncate text-xs">{u.sample.join(', ')}</p>
              </div>
            ))}
          </div>
          <p className="text-xs text-ink-soft">{t('vocab.gamesNote')}</p>
        </div>
      )}
    </div>
  )
}
