import { useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { ArrowDown, ArrowUp, Download, Pencil, Plus, Trash2, Upload, X } from 'lucide-react'
import { useRef, useState } from 'react'

import { Button, ErrorState, Skeleton } from '@/components/ui'
import { del, getAccessToken, post, put, upload } from '@/lib/api'

import { useCourses } from './api'
import { errorText, field } from './form'
import { useAdminT } from './i18n'
import { PageTitle } from './OverviewPage'
import {
  useCollectionRows,
  useCollections,
  useCollectionsMeta,
  type AdminCollection,
  type CollectionKind,
  type CollectionRow,
  type GameId,
} from './saasApi'
import { useSchoolId } from './useSchoolId'

const COLORS = [
  '#6366f1',
  '#0ea5e9',
  '#10b981',
  '#f59e0b',
  '#f97316',
  '#e11d48',
  '#a855f7',
  '#64748b',
]
const KIND_ICON: Record<CollectionKind, string> = {
  word_path: '🗓️',
  word_units: '🎮',
  forms: '🔤',
  embed: '🧩',
}

async function downloadTemplate(schoolId: number, kind: CollectionKind) {
  const res = await fetch(
    `${import.meta.env.VITE_API_URL ?? ''}/api/v1/admin/schools/${schoolId}/collections/template/${kind}`,
    { headers: { Authorization: `Bearer ${getAccessToken() ?? ''}` } },
  )
  if (!res.ok) return
  const url = URL.createObjectURL(await res.blob())
  const a = document.createElement('a')
  a.href = url
  a.download = `${kind}-namuna.csv`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** “Bo‘lim quruvchi”: the teacher's own sections for any language, on the same engines. */
export function CollectionsAdminPage() {
  const { t } = useAdminT()
  const schoolId = useSchoolId()
  const list = useCollections(schoolId)
  const meta = useCollectionsMeta(schoolId)
  const client = useQueryClient()
  const [editing, setEditing] = useState<AdminCollection | CollectionKind | null>(null)
  const [error, setError] = useState('')

  const refresh = () => client.invalidateQueries({ queryKey: ['admin', 'collections', schoolId] })
  const move = async (index: number, d: -1 | 1) => {
    const ids = list.data!.map((c) => c.id)
    const j = index + d
    if (j < 0 || j >= ids.length) return
    ;[ids[index], ids[j]] = [ids[j], ids[index]]
    await post(`/admin/schools/${schoolId}/collections/order`, { ids })
    await refresh()
  }
  const remove = async (c: AdminCollection) => {
    if (!window.confirm(t('builder.confirmDelete', { title: c.title }))) return
    try {
      await del(`/admin/schools/${schoolId}/collections/${c.id}`)
      await refresh()
    } catch (e) {
      setError(errorText(e))
    }
  }

  if (list.error) return <ErrorState error={list.error} onRetry={() => void list.refetch()} />
  if (editing) {
    return (
      <div className="flex max-w-5xl flex-col gap-4">
        <PageTitle title={t('builder.title')} sub={t('builder.sub')} />
        <Editor
          key={typeof editing === 'string' ? editing : editing.id}
          schoolId={schoolId}
          initial={typeof editing === 'string' ? null : editing}
          kind={typeof editing === 'string' ? editing : editing.kind}
          onClose={() => setEditing(null)}
          onCreated={(c) => setEditing(c)}
        />
      </div>
    )
  }
  return (
    <div className="flex max-w-5xl flex-col gap-4">
      <PageTitle title={t('builder.title')} sub={t('builder.sub')} />
      <p className="text-sm font-bold">{t('builder.pickEngine')}</p>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {(meta.data?.templates ?? []).map((tpl) => (
          <button
            key={tpl.kind}
            type="button"
            onClick={() => setEditing(tpl.kind)}
            className="card pressable flex flex-col items-start gap-2 p-4 text-left"
          >
            <span className="text-3xl">{tpl.icon}</span>
            <span className="font-extrabold">{t(`builder.kinds.${tpl.kind}.title`)}</span>
            <span className="text-xs text-ink-soft">{t(`builder.kinds.${tpl.kind}.text`)}</span>
            <span className="mt-auto rounded-full bg-brand-50 px-2.5 py-1 text-[11px] font-bold text-brand-700">
              {t('builder.example')}: {tpl.example}
            </span>
          </button>
        ))}
      </div>

      <p className="mt-2 text-sm font-bold">{t('builder.yours')}</p>
      {error && <p className="rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {list.isPending ? (
        <Skeleton className="h-40" />
      ) : list.data.length === 0 ? (
        <p className="card p-5 text-sm text-ink-soft">{t('builder.none')}</p>
      ) : (
        <div className="card flex flex-col divide-y divide-line">
          {list.data.map((c, i) => (
            <div key={c.id} className="flex items-center gap-3 px-4 py-3">
              <span
                className="grid size-11 shrink-0 place-items-center rounded-2xl text-2xl"
                style={{ background: `${c.color}22` }}
              >
                {c.icon}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-bold">
                  {c.title}
                  {!c.published && (
                    <span className="ml-2 rounded-full bg-line px-2 py-0.5 text-[10px]">
                      {t('common.draft')}
                    </span>
                  )}
                </p>
                <p className="text-xs text-ink-soft">
                  {KIND_ICON[c.kind]} {t(`builder.kinds.${c.kind}.title`)} ·{' '}
                  {t(`builder.placements.${c.placement}`)}
                  {c.kind !== 'embed' &&
                    ` · ${t('builder.rows', { count: c.items })} · ${t('builder.learners', { count: c.learners })}`}
                </p>
              </div>
              <button
                type="button"
                className="p-1.5 text-ink-soft"
                onClick={() => void move(i, -1)}
              >
                <ArrowUp size={16} />
              </button>
              <button type="button" className="p-1.5 text-ink-soft" onClick={() => void move(i, 1)}>
                <ArrowDown size={16} />
              </button>
              <button type="button" className="p-1.5 text-brand-600" onClick={() => setEditing(c)}>
                <Pencil size={16} />
              </button>
              <button type="button" className="p-1.5 text-rose-500" onClick={() => void remove(c)}>
                <Trash2 size={16} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function Editor({
  schoolId,
  initial,
  kind,
  onClose,
  onCreated,
}: {
  schoolId: number
  initial: AdminCollection | null
  kind: CollectionKind
  onClose(): void
  onCreated(c: AdminCollection): void
}) {
  const { t } = useAdminT()
  const client = useQueryClient()
  const meta = useCollectionsMeta(schoolId)
  const courses = useCourses(schoolId)
  const allowed = meta.data?.kinds[kind].games ?? []
  const [form, setForm] = useState({
    title: initial?.title ?? '',
    subtitle: initial?.subtitle ?? '',
    description: initial?.description ?? '',
    icon: initial?.icon ?? KIND_ICON[kind],
    color: initial?.color ?? COLORS[0],
    placement:
      initial?.placement ?? (kind === 'word_units' || kind === 'embed' ? 'games' : 'practice'),
    course_id: initial?.course_id ?? null,
    published: initial?.published ?? true,
    games: initial?.games ?? null,
    form_names: initial?.form_names?.length ? initial.form_names : ['V1', 'V2', 'V3'],
    url: initial?.url ?? '',
    battle: initial?.battle ?? kind !== 'forms',
    per_day: initial?.per_day ?? 10,
  })
  const games = form.games ?? allowed
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const save = async () => {
    setError('')
    setSaving(true)
    try {
      const body = { kind, ...form, games }
      const saved = initial
        ? await put<AdminCollection>(`/admin/schools/${schoolId}/collections/${initial.id}`, body)
        : await post<AdminCollection>(`/admin/schools/${schoolId}/collections`, body)
      await client.invalidateQueries({ queryKey: ['admin', 'collections', schoolId] })
      if (!initial && kind !== 'embed') onCreated(saved)
      else onClose()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setSaving(false)
    }
  }

  const toggleGame = (g: GameId) =>
    setForm({ ...form, games: games.includes(g) ? games.filter((x) => x !== g) : [...games, g] })

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
      <div className="flex flex-col gap-4">
        <div className="card flex flex-col gap-3 p-5">
          <p className="flex items-center gap-2 font-extrabold">
            <span className="text-2xl">{KIND_ICON[kind]}</span> {t(`builder.kinds.${kind}.title`)}
          </p>
          <div className="grid gap-2 md:grid-cols-2">
            <input
              className={field}
              placeholder={t('builder.titleField')}
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
            />
            <input
              className={field}
              placeholder={t('builder.subtitleField')}
              value={form.subtitle}
              onChange={(e) => setForm({ ...form, subtitle: e.target.value })}
            />
          </div>
          <textarea
            className={field}
            rows={2}
            placeholder={t('builder.descriptionField')}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
          />

          <p className="text-xs font-bold">{t('builder.icon')}</p>
          <div className="flex flex-wrap gap-1.5">
            {(meta.data?.icons ?? []).map((icon) => (
              <button
                key={icon}
                type="button"
                onClick={() => setForm({ ...form, icon })}
                className={clsx(
                  'grid size-10 place-items-center rounded-xl border-2 text-xl',
                  form.icon === icon ? 'border-brand-500 bg-brand-50' : 'border-line',
                )}
              >
                {icon}
              </button>
            ))}
            <input
              className={clsx(field, 'w-20 text-center')}
              value={form.icon}
              maxLength={8}
              onChange={(e) => setForm({ ...form, icon: e.target.value })}
            />
          </div>
          <p className="text-xs font-bold">{t('builder.color')}</p>
          <div className="flex flex-wrap items-center gap-2">
            {COLORS.map((color) => (
              <button
                key={color}
                type="button"
                aria-label={color}
                onClick={() => setForm({ ...form, color })}
                className={clsx(
                  'size-8 rounded-full border-4',
                  form.color === color ? 'border-ink/40' : 'border-transparent',
                )}
                style={{ background: color }}
              />
            ))}
            <input
              type="color"
              value={form.color}
              onChange={(e) => setForm({ ...form, color: e.target.value })}
              className="size-9 rounded-lg"
            />
          </div>
        </div>

        <div className="card flex flex-col gap-3 p-5">
          <p className="font-extrabold">{t('builder.where')}</p>
          <div className="grid gap-2 md:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs font-bold">
              {t('builder.placement')}
              <select
                className={field}
                value={form.placement}
                onChange={(e) =>
                  setForm({ ...form, placement: e.target.value as AdminCollection['placement'] })
                }
              >
                {(['practice', 'games', 'both', 'course'] as const).map((p) => (
                  <option key={p} value={p}>
                    {t(`builder.placements.${p}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs font-bold">
              {t('builder.course')}
              <select
                className={field}
                value={form.course_id ?? ''}
                onChange={(e) =>
                  setForm({ ...form, course_id: e.target.value ? Number(e.target.value) : null })
                }
              >
                <option value="">{t('builder.noCourse')}</option>
                {courses.data?.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="text-xs text-ink-soft">{t('builder.courseHint')}</p>

          {kind === 'embed' && (
            <label className="flex flex-col gap-1 text-xs font-bold">
              {t('builder.url')}
              <input
                className={field}
                placeholder="https://wordwall.net/embed/…"
                value={form.url}
                onChange={(e) => setForm({ ...form, url: e.target.value })}
              />
              <span className="font-normal text-ink-soft">{t('builder.urlHint')}</span>
            </label>
          )}

          {allowed.length > 0 && (
            <>
              <p className="text-xs font-bold">{t('builder.games')}</p>
              <div className="flex flex-wrap gap-2">
                {allowed.map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => toggleGame(g)}
                    className={clsx(
                      'rounded-full border-2 px-3 py-1.5 text-sm font-bold',
                      games.includes(g)
                        ? 'border-brand-500 bg-brand-50 text-brand-700'
                        : 'border-line',
                    )}
                  >
                    {t(`builder.gameNames.${g}`)}
                  </button>
                ))}
              </div>
            </>
          )}

          {kind === 'forms' && (
            <>
              <p className="text-xs font-bold">{t('builder.formNames')}</p>
              <div className="flex flex-wrap gap-2">
                {form.form_names.map((name, i) => (
                  <span key={i} className="flex items-center gap-1">
                    <input
                      className={clsx(field, 'w-36 py-1.5')}
                      value={name}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          form_names: form.form_names.map((n, k) => (k === i ? e.target.value : n)),
                        })
                      }
                    />
                    {form.form_names.length > 2 && (
                      <button
                        type="button"
                        className="text-ink-soft"
                        onClick={() =>
                          setForm({
                            ...form,
                            form_names: form.form_names.filter((_, k) => k !== i),
                          })
                        }
                      >
                        <X size={14} />
                      </button>
                    )}
                  </span>
                ))}
                {form.form_names.length < 6 && (
                  <button
                    type="button"
                    className="text-sm font-bold text-brand-600"
                    onClick={() =>
                      setForm({
                        ...form,
                        form_names: [...form.form_names, `V${form.form_names.length + 1}`],
                      })
                    }
                  >
                    + {t('builder.addColumn')}
                  </button>
                )}
              </div>
              <p className="text-xs text-ink-soft">{t('builder.formNamesHint')}</p>
            </>
          )}

          {kind === 'word_path' && (
            <label className="flex items-center gap-2 text-sm font-bold">
              {t('builder.perDay')}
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
          {kind !== 'embed' && (
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input
                type="checkbox"
                checked={form.battle}
                onChange={(e) => setForm({ ...form, battle: e.target.checked })}
              />
              {t('builder.battle')}
            </label>
          )}
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input
              type="checkbox"
              checked={form.published}
              onChange={(e) => setForm({ ...form, published: e.target.checked })}
            />
            {t('common.published')}
          </label>
        </div>

        {error && <p className="rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
        <div className="flex gap-2">
          <Button className="w-auto!" disabled={saving} onClick={() => void save()}>
            {initial || kind === 'embed' ? t('common.save') : t('builder.saveAndAdd')}
          </Button>
          <Button variant="soft" className="w-auto!" onClick={onClose}>
            {initial ? t('builder.back') : t('common.cancel')}
          </Button>
        </div>

        {initial && kind !== 'embed' && (
          <ContentEditor
            schoolId={schoolId}
            collection={initial}
            columns={meta.data?.kinds[kind].columns ?? []}
            required={meta.data?.kinds[kind].required ?? []}
            formNames={form.form_names}
          />
        )}
      </div>

      <Preview form={form} kind={kind} />
    </div>
  )
}

/** How the student will see the tile (left) — the same card in every language. */
function Preview({
  form,
  kind,
}: {
  form: { title: string; subtitle: string; icon: string; color: string }
  kind: CollectionKind
}) {
  const { t } = useAdminT()
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs font-bold text-ink-soft">{t('builder.preview')}</p>
      <div className="rounded-[2rem] border-8 border-ink/80 bg-bg p-3 shadow-xl">
        <div className="card flex items-center gap-3 p-4">
          <span
            className="grid size-12 shrink-0 place-items-center rounded-2xl text-2xl"
            style={{ background: `${form.color}22` }}
          >
            {form.icon}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-extrabold">{form.title || '…'}</span>
            <span className="block truncate text-xs text-ink-soft">
              {form.subtitle || t(`builder.kinds.${kind}.title`)}
            </span>
            <span className="mt-1.5 block h-2 rounded-full bg-line">
              <span className="block h-2 w-1/3 rounded-full" style={{ background: form.color }} />
            </span>
          </span>
        </div>
      </div>
    </div>
  )
}

/** The rows: upload Excel/CSV, paste from a spreadsheet, or edit them here. */
function ContentEditor({
  schoolId,
  collection,
  columns,
  required,
  formNames,
}: {
  schoolId: number
  collection: AdminCollection
  columns: string[]
  required: string[]
  formNames: string[]
}) {
  const { t } = useAdminT()
  const client = useQueryClient()
  const rows = useCollectionRows(schoolId, collection.id)
  const file = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState<CollectionRow[] | null>(null)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  // A forms table shows only as many form columns as the teacher named.
  const shown =
    collection.kind === 'forms'
      ? [
          ...columns.filter((c) => c === 'group'),
          ...formNames.map((_, i) => `form${i + 1}`),
          ...columns.filter((c) => !c.startsWith('form') && c !== 'group'),
        ]
      : columns
  const label = (col: string) =>
    col.startsWith('form')
      ? (formNames[Number(col.slice(4)) - 1] ?? col)
      : t(`builder.columns.${col}`)

  const fromServer: CollectionRow[] = (rows.data ?? []).map((r) => {
    const row: CollectionRow = {}
    for (const col of shown) {
      if (col === 'day' || col === 'unit' || col === 'group') row[col] = String(r.group)
      else if (col.startsWith('form')) row[col] = r.forms?.[Number(col.slice(4)) - 1] ?? ''
      else row[col] = String(r[col] ?? '')
    }
    return row
  })
  const table = draft ?? fromServer
  const refresh = async () => {
    await client.invalidateQueries({
      queryKey: ['admin', 'collection-items', schoolId, collection.id],
    })
    await client.invalidateQueries({ queryKey: ['admin', 'collections', schoolId] })
  }

  const send = async (form: FormData) => {
    setMessage(null)
    try {
      const res = await upload<AdminCollection>(
        `/admin/schools/${schoolId}/collections/${collection.id}/upload`,
        form,
      )
      setDraft(null)
      await refresh()
      setMessage({ ok: true, text: t('builder.uploaded', { count: res.items }) })
    } catch (e) {
      setMessage({ ok: false, text: errorText(e) })
    }
  }
  const saveRows = async () => {
    setMessage(null)
    try {
      const res = await put<AdminCollection>(
        `/admin/schools/${schoolId}/collections/${collection.id}/items`,
        { rows: table },
      )
      setDraft(null)
      await refresh()
      setMessage({ ok: true, text: t('builder.uploaded', { count: res.items }) })
    } catch (e) {
      setMessage({ ok: false, text: errorText(e) })
    }
  }
  /** Rows copied from Excel or Google Sheets arrive as tab-separated lines. */
  const paste = (text: string) => {
    const lines = text.split(/\r?\n/).filter((l) => l.trim())
    if (!lines.length) return
    const added = lines.map((line) => {
      const cells = line.split('\t')
      return Object.fromEntries(shown.map((col, i) => [col, (cells[i] ?? '').trim()]))
    })
    setDraft([...table.filter((r) => Object.values(r).some(Boolean)), ...added])
  }
  const set = (i: number, col: string, value: string) =>
    setDraft(table.map((r, k) => (k === i ? { ...r, [col]: value } : r)))

  return (
    <div className="card flex flex-col gap-3 p-5">
      <p className="font-extrabold">{t('builder.content')}</p>
      <p className="text-sm text-ink-soft">
        {t('builder.contentHint', {
          columns: shown.map(label).join(', '),
          required: required
            .filter((c) => shown.includes(c))
            .map(label)
            .join(', '),
        })}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button className="w-auto!" onClick={() => file.current?.click()}>
          <Upload size={16} /> {t('builder.upload')}
        </Button>
        <Button
          variant="soft"
          className="w-auto!"
          onClick={() => void downloadTemplate(schoolId, collection.kind)}
        >
          <Download size={16} /> {t('builder.template')}
        </Button>
        <input
          ref={file}
          type="file"
          accept=".xlsx,.csv"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (!f) return
            const form = new FormData()
            form.append('file', f)
            void send(form)
            e.target.value = ''
          }}
        />
      </div>
      <textarea
        className={clsx(field, 'font-mono text-xs')}
        rows={2}
        placeholder={t('builder.pasteHint')}
        value=""
        onChange={() => undefined}
        onPaste={(e) => {
          e.preventDefault()
          paste(e.clipboardData.getData('text'))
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
      {rows.isPending ? (
        <Skeleton className="h-40" />
      ) : (
        <div className="max-h-[480px] overflow-auto rounded-2xl border border-line">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-surface">
              <tr className="text-left text-xs text-ink-soft">
                <th className="p-2">#</th>
                {shown.map((col) => (
                  <th key={col} className="p-2 font-bold whitespace-nowrap">
                    {label(col)}
                    {required.includes(col) && <span className="text-rose-500">*</span>}
                  </th>
                ))}
                <th />
              </tr>
            </thead>
            <tbody>
              {table.map((r, i) => (
                <tr key={i} className="border-t border-line/60">
                  <td className="p-2 text-xs text-ink-soft">{i + 1}</td>
                  {shown.map((col) => (
                    <td key={col} className="p-1">
                      <input
                        className={clsx(
                          'w-full min-w-20 rounded-lg border border-transparent px-2 py-1 outline-none focus:border-brand-400',
                          (col === 'day' || col === 'unit' || col === 'group') && 'w-14 min-w-14',
                        )}
                        value={r[col] ?? ''}
                        onChange={(e) => set(i, col, e.target.value)}
                      />
                    </td>
                  ))}
                  <td className="p-1">
                    <button
                      type="button"
                      className="p-1 text-ink-soft"
                      onClick={() => setDraft(table.filter((_, k) => k !== i))}
                    >
                      <X size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="soft"
          className="w-auto!"
          onClick={() => {
            const last = table.at(-1)
            const group = last?.day ?? last?.unit ?? last?.group ?? '1'
            const key = shown[0]
            setDraft([...table, Object.fromEntries(shown.map((c) => [c, c === key ? group : '']))])
          }}
        >
          <Plus size={16} /> {t('builder.addRow')}
        </Button>
        {draft && (
          <>
            <Button className="w-auto!" onClick={() => void saveRows()}>
              {t('builder.saveRows', { count: table.length })}
            </Button>
            <Button variant="soft" className="w-auto!" onClick={() => setDraft(null)}>
              {t('common.cancel')}
            </Button>
          </>
        )}
      </div>
    </div>
  )
}
