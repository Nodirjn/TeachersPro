import { useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { Download, Plus, RotateCcw, Trash2, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'

import { Button, ErrorState, Segmented, Skeleton } from '@/components/ui'
import { api, del, getAccessToken, post, put, upload } from '@/lib/api'

import { contentBase, type EditorCourse, type TopicCell, type VocabDeck } from './api'
import { errorText, field } from './form'
import { useAdminT } from './i18n'
import { PageTitle } from './OverviewPage'
import { useSchoolId } from './useSchoolId'

type Tab = 'courses' | 'vocab' | 'topics'

/** `only`: opened from “Bo‘limlar” (My Course or Daily Task) — just that part, no tabs. */
export function ContentPage({ only }: { only?: 'courses' | 'topics' }) {
  const { t } = useAdminT()
  const [params, setParams] = useSearchParams()
  const tab = only ?? ((params.get('tab') as Tab) || 'courses')
  if (only) {
    return (
      <div className="flex flex-col gap-4">
        <PageTitle
          title={t(`apps.tiles.${only === 'courses' ? 'courses' : 'daily_task'}.title`)}
          sub={t(`apps.pageSub.${only}`)}
        />
        {only === 'courses' ? <CoursesTab /> : <TopicsTab />}
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-4">
      <PageTitle
        title="Kontent"
        sub="Kurslar, lug‘at ro‘yxatlari va kunlik speaking mavzularini o‘zingiz tahrirlang."
      />
      <Segmented<Tab>
        value={tab}
        onChange={(value) => setParams({ tab: value })}
        options={[
          { value: 'courses', label: '📚 Kurslar' },
          { value: 'vocab', label: '🔤 Lug‘at' },
          { value: 'topics', label: '🎤 Speaking mavzulari' },
        ]}
      />
      {tab === 'courses' && <CoursesTab />}
      {tab === 'vocab' && <VocabTab />}
      {tab === 'topics' && <TopicsTab />}
    </div>
  )
}

// --- courses --------------------------------------------------------------------------------

function CoursesTab() {
  const schoolId = useSchoolId()
  const client = useQueryClient()
  const query = useQuery({
    queryKey: ['admin', 'school', schoolId, 'content', 'courses'],
    queryFn: () => api<EditorCourse[]>(`${contentBase(schoolId)}/courses`),
  })
  const [title, setTitle] = useState('')
  const [level, setLevel] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const create = async () => {
    if (title.trim().length < 2) return
    setBusy(true)
    setError('')
    try {
      await post(`${contentBase(schoolId)}/courses`, { title, level })
      setTitle('')
      setLevel('')
      await client.invalidateQueries({ queryKey: ['admin', 'school', schoolId] })
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  if (query.isPending) return <Skeleton className="h-64" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  return (
    <div className="flex flex-col gap-4">
      <section className="card flex flex-wrap items-end gap-3 p-4">
        <label className="flex min-w-56 flex-1 flex-col gap-1 text-sm font-semibold">
          Yangi kurs nomi
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={128}
            placeholder="Masalan: IELTS Writing"
            className={field}
          />
        </label>
        <label className="flex w-28 flex-col gap-1 text-sm font-semibold">
          Daraja
          <input
            value={level}
            onChange={(e) => setLevel(e.target.value)}
            maxLength={16}
            placeholder="B1"
            className={field}
          />
        </label>
        <Button
          className="w-auto"
          disabled={busy || title.trim().length < 2}
          onClick={() => void create()}
        >
          <Plus size={18} /> Kurs yaratish
        </Button>
        {error && <p className="w-full text-sm text-rose-600">{error}</p>}
      </section>
      {query.data.length === 0 ? (
        <p className="card p-5 text-sm text-ink-soft">Hali kurs yo‘q. Birinchisini yarating.</p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {query.data.map((c) => (
            <li key={c.id}>
              <Link
                to={`/admin/s/${schoolId}/content/courses/${c.id}`}
                className="card flex h-full flex-col gap-1 p-4 hover:ring-2 hover:ring-brand-200"
              >
                <span className="flex items-start justify-between gap-2">
                  <span className="font-extrabold">{c.title}</span>
                  <span
                    className={clsx(
                      'shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold',
                      c.published
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-amber-100 text-amber-700',
                    )}
                  >
                    {c.published ? 'Nashrda' : 'Yashirin'}
                  </span>
                </span>
                <span className="text-xs text-ink-soft">
                  {c.level || '—'} · {c.access === 'public' ? 'Ochiq' : 'Ruxsat bilan'} ·{' '}
                  {c.units_count} unit · {c.lessons_count} dars · {c.students} o‘quvchi
                </span>
                <span className="mt-auto pt-2 text-sm font-bold text-brand-600">Tahrirlash →</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// --- word lists -----------------------------------------------------------------------------

interface Preview {
  rows: number
  units: number[]
  sample: { unit: string; english: string; uzbek: string }[]
}

interface Word {
  id: number
  english: string
  uzbek: string
  pos: string
  definition: string
  example: string
}

function DeckCard({ deck }: { deck: VocabDeck }) {
  const schoolId = useSchoolId()
  const client = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [unit, setUnit] = useState<number | null>(null)
  const base = `${contentBase(schoolId)}/vocab/${deck.deck}`
  const words = useQuery({
    queryKey: ['admin', 'school', schoolId, 'vocab', deck.deck, unit],
    queryFn: () => api<Word[]>(`${base}/${unit}`),
    enabled: unit !== null,
  })

  const send = async (picked: File, dryRun: boolean) => {
    const form = new FormData()
    form.append('file', picked)
    form.append('dry_run', String(dryRun))
    return upload<Preview & { created: number; updated: number }>(base, form)
  }
  const pick = async (picked: File) => {
    setBusy(true)
    setMessage(null)
    setPreview(null)
    try {
      setPreview(await send(picked, true))
      setFile(picked)
    } catch (e) {
      setMessage({ ok: false, text: errorText(e) })
    } finally {
      setBusy(false)
    }
  }
  const confirm = async () => {
    if (!file) return
    setBusy(true)
    try {
      const result = await send(file, false)
      setMessage({
        ok: true,
        text: `✓ ${result.created} ta yangi so‘z qo‘shildi, ${result.updated} tasi yangilandi.`,
      })
      setPreview(null)
      setFile(null)
      await client.invalidateQueries({ queryKey: ['admin', 'school', schoolId, 'vocab'] })
    } catch (e) {
      setMessage({ ok: false, text: errorText(e) })
    } finally {
      setBusy(false)
    }
  }
  const remove = async (id: number) => {
    await del(`${contentBase(schoolId)}/vocab/words/${id}`)
    await client.invalidateQueries({ queryKey: ['admin', 'school', schoolId, 'vocab'] })
  }

  return (
    <section className="card flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-extrabold">{deck.title}</h3>
          <p className="text-xs text-ink-soft">
            {deck.words} ta so‘z · {deck.units.length} {deck.unit_label}
            {deck.deck === 'beginner1000' ? ' (har kuni 10 so‘z)' : ''}
          </p>
        </div>
        <input
          ref={input}
          type="file"
          accept=".xlsx,.csv"
          className="hidden"
          onChange={(e) => {
            const picked = e.target.files?.[0]
            if (picked) void pick(picked)
            e.target.value = ''
          }}
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => input.current?.click()}
          className="flex items-center gap-1.5 rounded-full bg-brand-100 px-4 py-2 text-sm font-bold text-brand-700"
        >
          <Upload size={16} /> Excel / CSV yuklash
        </button>
      </div>
      {preview && (
        <div className="rounded-2xl bg-brand-50 p-3 text-sm">
          <p className="font-bold">
            {preview.rows} ta so‘z · {deck.unit_label}: {preview.units.join(', ')}
          </p>
          <ul className="my-2 text-xs text-ink-soft">
            {preview.sample.map((r, i) => (
              <li key={i}>
                {r.unit}. {r.english} — {r.uzbek}
              </li>
            ))}
          </ul>
          <p className="mb-2 text-xs text-ink-soft">
            Bor so‘zlar yangilanadi, yangilari qo‘shiladi. O‘quvchilar natijasi saqlanadi.
          </p>
          <div className="flex gap-2">
            <Button className="w-auto py-2" disabled={busy} onClick={() => void confirm()}>
              Yuklash
            </Button>
            <Button
              variant="soft"
              className="w-auto py-2"
              onClick={() => {
                setPreview(null)
                setFile(null)
              }}
            >
              Bekor qilish
            </Button>
          </div>
        </div>
      )}
      {message && (
        <p className={clsx('text-sm', message.ok ? 'text-emerald-700' : 'text-rose-600')}>
          {message.text}
        </p>
      )}
      {deck.units.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {deck.units.map((u) => (
            <button
              key={u.unit}
              type="button"
              onClick={() => setUnit(unit === u.unit ? null : u.unit)}
              title={`${u.words} so‘z`}
              className={clsx(
                'min-w-9 rounded-lg px-2 py-1 text-xs font-bold tabular-nums',
                unit === u.unit ? 'bg-brand-500 text-white' : 'bg-brand-50 text-brand-700',
              )}
            >
              {u.unit}
            </button>
          ))}
        </div>
      )}
      {unit !== null && (
        <div className="max-h-96 overflow-y-auto rounded-2xl border-2 border-line">
          {words.isPending ? (
            <Skeleton className="h-24" />
          ) : (
            <table className="w-full text-sm">
              <tbody className="divide-y divide-line">
                {(words.data ?? []).map((w) => (
                  <tr key={w.id}>
                    <td className="px-3 py-1.5 font-semibold">
                      {w.english}
                      {w.pos && <span className="ml-1 text-xs text-ink-soft">({w.pos})</span>}
                    </td>
                    <td className="px-3 py-1.5">{w.uzbek}</td>
                    <td className="hidden px-3 py-1.5 text-xs text-ink-soft md:table-cell">
                      {w.example}
                    </td>
                    <td className="w-8 px-1">
                      <button
                        type="button"
                        aria-label="O‘chirish"
                        onClick={() => void remove(w.id)}
                        className="rounded-lg p-1 text-ink-soft hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </section>
  )
}

async function downloadTemplate(schoolId: number) {
  const res = await fetch(
    `${import.meta.env.VITE_API_URL ?? ''}/api/v1${contentBase(schoolId)}/vocab-template.csv`,
    { headers: { Authorization: `Bearer ${getAccessToken() ?? ''}` } },
  )
  if (!res.ok) return
  const url = URL.createObjectURL(await res.blob())
  const a = document.createElement('a')
  a.href = url
  a.download = 'lugat-namuna.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

function VocabTab() {
  const schoolId = useSchoolId()
  const { t } = useAdminT()
  const query = useQuery({
    queryKey: ['admin', 'school', schoolId, 'vocab'],
    queryFn: () => api<VocabDeck[]>(`${contentBase(schoolId)}/vocab`),
  })
  if (query.isPending) return <Skeleton className="h-64" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const builder = (
    <Link
      to={`/admin/s/${schoolId}/sections`}
      className="card pressable flex items-center gap-3 bg-gradient-to-r from-brand-50 to-white p-4"
    >
      <span className="text-3xl">🧱</span>
      <span className="flex-1 text-sm">
        <b className="block text-base">{t('builder.fromVocab.title')}</b>
        {t('builder.fromVocab.text')}
      </span>
      <span className="font-bold text-brand-600">→</span>
    </Link>
  )
  // Schools other than the main one keep their words in sections they build (any language).
  if (query.data.length === 0) return builder
  return (
    <div className="flex flex-col gap-4">
      {builder}
      <section className="card p-4 text-sm">
        <p>
          Excel yoki CSV faylning birinchi qatorida ustun nomlari bo‘lsin: <b>unit</b>,{' '}
          <b>english</b>, <b>uzbek</b> (majburiy), <b>pos</b>, <b>definition</b>, <b>example</b>{' '}
          (ixtiyoriy). Yuklangan so‘zlar o‘quvchilarning so‘z o‘yinlarida darhol paydo bo‘ladi.
        </p>
        <button
          type="button"
          onClick={() => void downloadTemplate(schoolId)}
          className="mt-2 flex items-center gap-1.5 font-bold text-brand-600"
        >
          <Download size={16} /> Namuna faylni yuklab olish
        </button>
      </section>
      <div className="grid gap-4 lg:grid-cols-2">
        {query.data.map((deck) => (
          <DeckCard key={deck.deck} deck={deck} />
        ))}
      </div>
    </div>
  )
}

// --- speaking topics ------------------------------------------------------------------------

interface TopicsData {
  levels: string[]
  days: { day: string; levels: Record<string, TopicCell | null> }[]
}

function TopicForm({
  day,
  level,
  cell,
  onDone,
}: {
  day: string
  level: string
  cell: TopicCell | null
  onDone(): void
}) {
  const schoolId = useSchoolId()
  const client = useQueryClient()
  const [title, setTitle] = useState(cell?.own ? cell.title : '')
  const [prompt, setPrompt] = useState(cell?.own ? cell.prompt : '')
  const [questions, setQuestions] = useState(cell?.own ? cell.questions.join('\n') : '')
  const [error, setError] = useState('')
  const refresh = () =>
    client.invalidateQueries({ queryKey: ['admin', 'school', schoolId, 'topics'] })
  const save = async () => {
    try {
      await put(`${contentBase(schoolId)}/topics`, {
        day,
        level,
        title,
        prompt,
        questions: questions.split('\n'),
      })
      await refresh()
      onDone()
    } catch (e) {
      setError(errorText(e))
    }
  }
  const reset = async () => {
    await del(`${contentBase(schoolId)}/topics/${day}/${level}`)
    await refresh()
    onDone()
  }
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-brand-50 p-3 text-sm">
      <p className="font-bold">
        {day.split('-').reverse().slice(0, 2).join('.')} · {level}
      </p>
      {cell && !cell.own && (
        <p className="text-xs text-ink-soft">Hozir umumiy mavzu: “{cell.title}”</p>
      )}
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        maxLength={128}
        placeholder="Mavzu, masalan: My favourite place"
        className={field}
      />
      <textarea
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        rows={2}
        maxLength={2000}
        placeholder="Topshiriq matni (ixtiyoriy)"
        className={field}
      />
      <textarea
        value={questions}
        onChange={(e) => setQuestions(e.target.value)}
        rows={3}
        placeholder={
          'Yordamchi savollar — har biri yangi qatorda\nWhere is it?\nWhy do you like it?'
        }
        className={field}
      />
      {error && <p className="text-rose-600">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button
          className="w-auto py-2"
          disabled={title.trim().length < 2}
          onClick={() => void save()}
        >
          Saqlash
        </Button>
        {cell?.own && (
          <Button variant="soft" className="w-auto py-2" onClick={() => void reset()}>
            <RotateCcw size={16} /> Umumiy mavzuga qaytarish
          </Button>
        )}
        <Button variant="soft" className="w-auto py-2" onClick={onDone}>
          Yopish
        </Button>
      </div>
    </div>
  )
}

const WEEKDAYS = ['Yakshanba', 'Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba']

function dayLabel(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  return `${String(d).padStart(2, '0')}.${String(m).padStart(2, '0')} · ${WEEKDAYS[new Date(y, m - 1, d).getDay()]}`
}

function TopicsTab() {
  const schoolId = useSchoolId()
  const query = useQuery({
    queryKey: ['admin', 'school', schoolId, 'topics'],
    queryFn: () => api<TopicsData>(`${contentBase(schoolId)}/topics`),
  })
  const [open, setOpen] = useState<string | null>(null)
  if (query.isPending) return <Skeleton className="h-64" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const { levels, days } = query.data
  return (
    <div className="flex flex-col gap-3">
      <p className="card p-4 text-sm">
        Har kuni har bir daraja uchun AI bitta mavzu yozadi. Xohlagan kuningizga o‘zingizning
        mavzuingizni qo‘ying — o‘quvchilaringiz o‘sha kuni shuni oladi.{' '}
        <span className="rounded-full bg-emerald-100 px-2 text-xs font-bold text-emerald-700">
          o‘zingiz
        </span>{' '}
        belgisi sizning mavzuingiz.
      </p>
      <ul className="flex flex-col gap-2">
        {days.map(({ day, levels: cells }) => (
          <li key={day} className="card p-3">
            <p className="mb-2 text-sm font-extrabold">{dayLabel(day)}</p>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
              {levels.map((level) => {
                const cell = cells[level]
                const id = `${day}-${level}`
                return (
                  <button
                    key={level}
                    type="button"
                    onClick={() => setOpen(open === id ? null : id)}
                    className={clsx(
                      'flex flex-col items-start gap-0.5 rounded-2xl border-2 px-3 py-2 text-left text-sm',
                      open === id ? 'border-brand-400' : 'border-line hover:border-brand-200',
                    )}
                  >
                    <span className="flex w-full items-center justify-between text-xs font-bold text-ink-soft">
                      {level}
                      {cell?.own && (
                        <span className="rounded-full bg-emerald-100 px-2 text-emerald-700">
                          o‘zingiz
                        </span>
                      )}
                    </span>
                    <span className={clsx('line-clamp-2', !cell && 'text-ink-soft')}>
                      {cell ? cell.title : 'AI o‘sha kuni yozadi'}
                    </span>
                  </button>
                )
              })}
            </div>
            {levels.map((level) =>
              open === `${day}-${level}` ? (
                <div key={level} className="mt-2">
                  <TopicForm
                    day={day}
                    level={level}
                    cell={cells[level]}
                    onDone={() => setOpen(null)}
                  />
                </div>
              ) : null,
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
