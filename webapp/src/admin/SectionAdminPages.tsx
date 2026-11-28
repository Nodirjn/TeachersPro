import { useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import {
  ArrowDown,
  ArrowUp,
  Download,
  Lightbulb,
  Pencil,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { useRef, useState } from 'react'

import { Button, ErrorState, Segmented, Skeleton } from '@/components/ui'
import { del, getAccessToken, post, put, upload } from '@/lib/api'

import { errorText, field } from './form'
import { useAdminT } from './i18n'
import { PageTitle } from './OverviewPage'
import {
  useMarathons,
  usePracticeSets,
  useResources,
  useSchoolLeaderboard,
  useTemplates,
  useCollections,
  type Marathon,
  type MarathonKind,
  type MarathonTask,
  type PracticeSet,
  type Question,
  type Resource,
} from './saasApi'
import { useSchoolId } from './useSchoolId'

const lines = (text: string) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)

function Tips({ items }: { items?: string[] }) {
  const { t } = useAdminT()
  if (!items?.length) return null
  return (
    <div className="card flex flex-col gap-1.5 bg-amber-50/70 p-4 text-sm">
      <p className="flex items-center gap-2 font-bold text-amber-700">
        <Lightbulb size={16} /> {t('common.tips')}
      </p>
      {items.map((tip) => (
        <p key={tip} className="text-ink-soft">
          • {tip}
        </p>
      ))}
    </div>
  )
}

function useSaver() {
  const client = useQueryClient()
  const [error, setError] = useState('')
  const run = async (job: () => Promise<unknown>) => {
    setError('')
    try {
      await job()
      await client.invalidateQueries({ queryKey: ['admin'] })
      return true
    } catch (e) {
      setError(errorText(e))
      return false
    }
  }
  return { error, run, setError }
}

// --- Extra Practice ---------------------------------------------------------------------------

const EMPTY_Q: Record<Question['type'], Question> = {
  mcq: { type: 'mcq', question: '', options: ['', ''], answer: '', explanation_uz: '' },
  gap_fill: { type: 'gap_fill', sentence: '', answers: [''], explanation_uz: '' },
  error_correction: {
    type: 'error_correction',
    sentence: '',
    error_word: '',
    options: [''],
    answer: '',
    explanation_uz: '',
  },
  transformation: {
    type: 'transformation',
    instruction: '',
    source: '',
    answers: [''],
    explanation_uz: '',
  },
  word_order: { type: 'word_order', words: [''], answers: [''], explanation_uz: '' },
}

function QuestionEditor({
  q,
  onChange,
  onRemove,
  onMove,
}: {
  q: Question
  onChange(q: Question): void
  onRemove(): void
  onMove(d: -1 | 1): void
}) {
  const { t } = useAdminT()
  const text = (label: string, value: string, set: (v: string) => void, rows = 1) => (
    <label className="flex flex-col gap-1 text-xs font-bold">
      {label}
      {rows > 1 ? (
        <textarea
          className={field}
          rows={rows}
          value={value}
          onChange={(e) => set(e.target.value)}
        />
      ) : (
        <input className={field} value={value} onChange={(e) => set(e.target.value)} />
      )}
    </label>
  )
  return (
    <div className="flex flex-col gap-2 rounded-2xl border-2 border-line p-3">
      <div className="flex items-center gap-2">
        <select
          className={clsx(field, 'w-auto py-1.5')}
          value={q.type}
          onChange={(e) => onChange({ ...EMPTY_Q[e.target.value as Question['type']], id: q.id })}
        >
          {(Object.keys(EMPTY_Q) as Question['type'][]).map((type) => (
            <option key={type} value={type}>
              {t(`practice.types.${type}`)}
            </option>
          ))}
        </select>
        <span className="flex-1" />
        <button type="button" onClick={() => onMove(-1)} className="p-1 text-ink-soft">
          <ArrowUp size={16} />
        </button>
        <button type="button" onClick={() => onMove(1)} className="p-1 text-ink-soft">
          <ArrowDown size={16} />
        </button>
        <button type="button" onClick={onRemove} className="p-1 text-rose-500">
          <X size={16} />
        </button>
      </div>
      {q.type === 'mcq' && (
        <>
          {text(t('practice.question'), q.question ?? '', (v) => onChange({ ...q, question: v }))}
          {text(
            t('practice.options'),
            (q.options ?? []).join('\n'),
            (v) => {
              const options = v.split('\n')
              onChange({
                ...q,
                options,
                answer: options.map((o) => o.trim()).includes(q.answer ?? '')
                  ? q.answer
                  : options[0]?.trim(),
              })
            },
            4,
          )}
          <label className="flex flex-col gap-1 text-xs font-bold">
            {t('practice.answer')}
            <select
              className={field}
              value={q.answer}
              onChange={(e) => onChange({ ...q, answer: e.target.value })}
            >
              {lines((q.options ?? []).join('\n')).map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          </label>
        </>
      )}
      {q.type === 'gap_fill' && (
        <>
          {text(t('practice.sentence'), q.sentence ?? '', (v) => onChange({ ...q, sentence: v }))}
          {text(
            t('practice.answers'),
            (q.answers ?? []).join('\n'),
            (v) => onChange({ ...q, answers: v.split('\n') }),
            2,
          )}
        </>
      )}
      {q.type === 'error_correction' && (
        <>
          {text(t('practice.sentence').split('—')[0], q.sentence ?? '', (v) =>
            onChange({ ...q, sentence: v }),
          )}
          {text(t('practice.errorWord'), q.error_word ?? '', (v) =>
            onChange({ ...q, error_word: v }),
          )}
          {text(
            t('practice.fixes'),
            (q.options ?? []).join('\n'),
            (v) => {
              const options = v.split('\n')
              onChange({ ...q, options, answer: options[0]?.trim() ?? '' })
            },
            3,
          )}
        </>
      )}
      {q.type === 'transformation' && (
        <>
          {text(t('practice.instruction'), q.instruction ?? '', (v) =>
            onChange({ ...q, instruction: v }),
          )}
          {text(t('practice.source'), q.source ?? '', (v) => onChange({ ...q, source: v }))}
          {text(
            t('practice.answers'),
            (q.answers ?? []).join('\n'),
            (v) => onChange({ ...q, answers: v.split('\n') }),
            2,
          )}
        </>
      )}
      {q.type === 'word_order' &&
        text(
          t('practice.words'),
          (q.words ?? []).join('\n'),
          (v) => {
            const words = v.split('\n')
            onChange({ ...q, words, answers: [lines(v).join(' ')] })
          },
          4,
        )}
      {text(t('practice.explanation'), q.explanation_uz ?? '', (v) =>
        onChange({ ...q, explanation_uz: v }),
      )}
    </div>
  )
}

/** Clean up what the form holds into the API's question format. */
function cleanQuestion(q: Question): Question {
  const out: Question = { ...q }
  if (out.options) out.options = lines(out.options.join('\n'))
  if (out.answers) out.answers = lines(out.answers.join('\n'))
  if (out.words) out.words = lines(out.words.join('\n'))
  return out
}

function PracticeEditor({
  schoolId,
  initial,
  onClose,
}: {
  schoolId: number
  initial: PracticeSet | null
  onClose(): void
}) {
  const { t } = useAdminT()
  const { error, run } = useSaver()
  const [form, setForm] = useState({
    title: initial?.title ?? '',
    description: initial?.description ?? '',
    skill: initial?.skill ?? 'grammar',
    level: initial?.level ?? '',
    group: initial?.group ?? '',
    published: initial?.published ?? true,
  })
  const [questions, setQuestions] = useState<Question[]>(initial?.questions ?? [{ ...EMPTY_Q.mcq }])
  const move = (i: number, d: -1 | 1) => {
    const j = i + d
    if (j < 0 || j >= questions.length) return
    const next = [...questions]
    ;[next[i], next[j]] = [next[j], next[i]]
    setQuestions(next)
  }
  const save = async () => {
    const body = { ...form, questions: questions.map(cleanQuestion) }
    const ok = await run(() =>
      initial
        ? put(`/admin/schools/${schoolId}/practice-sets/${initial.id}`, body)
        : post(`/admin/schools/${schoolId}/practice-sets`, body),
    )
    if (ok) onClose()
  }
  return (
    <div className="card flex flex-col gap-3 p-5">
      <div className="grid gap-2 md:grid-cols-2">
        <input
          className={field}
          placeholder={t('practice.titleField')}
          value={form.title}
          onChange={(e) => setForm({ ...form, title: e.target.value })}
        />
        <input
          className={field}
          placeholder={t('practice.group')}
          value={form.group}
          onChange={(e) => setForm({ ...form, group: e.target.value })}
        />
        <select
          className={field}
          value={form.skill}
          onChange={(e) => setForm({ ...form, skill: e.target.value })}
        >
          {['grammar', 'vocabulary', 'reading', 'listening', 'writing', 'mixed'].map((s) => (
            <option key={s} value={s}>
              {t('practice.skill')}: {s}
            </option>
          ))}
        </select>
        <input
          className={field}
          placeholder={t('practice.level')}
          value={form.level}
          maxLength={8}
          onChange={(e) => setForm({ ...form, level: e.target.value })}
        />
      </div>
      <textarea
        className={field}
        rows={2}
        placeholder={t('practice.description')}
        value={form.description}
        onChange={(e) => setForm({ ...form, description: e.target.value })}
      />
      <p className="text-sm font-bold">
        {t('practice.questions')} ({questions.length})
      </p>
      {questions.map((q, i) => (
        <QuestionEditor
          key={i}
          q={q}
          onChange={(next) => setQuestions(questions.map((x, k) => (k === i ? next : x)))}
          onRemove={() => setQuestions(questions.filter((_, k) => k !== i))}
          onMove={(d) => move(i, d)}
        />
      ))}
      <Button
        variant="soft"
        className="w-auto! self-start"
        onClick={() => setQuestions([...questions, { ...EMPTY_Q.mcq }])}
      >
        <Plus size={16} /> {t('practice.addQuestion')}
      </Button>
      <label className="flex items-center gap-2 text-sm font-semibold">
        <input
          type="checkbox"
          checked={form.published}
          onChange={(e) => setForm({ ...form, published: e.target.checked })}
        />
        {t('common.published')}
      </label>
      {error && <p className="rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      <div className="flex gap-2">
        <Button className="w-auto!" onClick={() => void save()}>
          {t('common.save')}
        </Button>
        <Button variant="soft" className="w-auto!" onClick={onClose}>
          {t('common.cancel')}
        </Button>
      </div>
    </div>
  )
}

interface ImportPreview {
  groups: { group: string; sets: { title: string; count: number }[] }[]
  sets: number
  questions: number
  problems: string[]
  ai: boolean
  created?: number
}

async function downloadGrammarTemplate(schoolId: number) {
  const res = await fetch(
    `${import.meta.env.VITE_API_URL ?? ''}/api/v1/admin/schools/${schoolId}/practice-sets/template.csv`,
    { headers: { Authorization: `Bearer ${getAccessToken() ?? ''}` } },
  )
  if (!res.ok) return
  const url = URL.createObjectURL(await res.blob())
  const a = document.createElement('a')
  a.href = url
  a.download = 'grammar-namuna.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** Drop the spreadsheet; the server sorts it into units and topics, shows it, then saves. */
function SheetImport({ schoolId, onDone }: { schoolId: number; onDone(count: number): void }) {
  const { t } = useAdminT()
  const client = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [skill, setSkill] = useState('grammar')
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [over, setOver] = useState(false)

  const send = async (f: File, dryRun: boolean) => {
    setBusy(true)
    setError('')
    const form = new FormData()
    form.append('file', f)
    form.append('dry_run', String(dryRun))
    form.append('skill', skill)
    try {
      const res = await upload<ImportPreview>(
        `/admin/schools/${schoolId}/practice-sets/import`,
        form,
      )
      if (dryRun) setPreview(res)
      else {
        setPreview(null)
        setFile(null)
        onDone(res.created ?? 0)
        await client.invalidateQueries({ queryKey: ['admin'] })
      }
    } catch (e) {
      setPreview(null)
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const pick = (f: File | undefined) => {
    if (!f) return
    setFile(f)
    void send(f, true)
  }

  return (
    <div className="card flex flex-col gap-3 p-5">
      <p className="font-extrabold">📥 {t('practice.sheetTitle')}</p>
      <p className="text-sm text-ink-soft">{t('practice.sheetText')}</p>
      <div className="flex flex-wrap items-center gap-2">
        <select
          className={clsx(field, 'w-auto py-2')}
          value={skill}
          onChange={(e) => setSkill(e.target.value)}
        >
          {['grammar', 'vocabulary', 'reading', 'listening', 'writing', 'mixed'].map((k) => (
            <option key={k} value={k}>
              {t('practice.skill')}: {k}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => void downloadGrammarTemplate(schoolId)}
          className="flex items-center gap-1.5 text-sm font-bold text-brand-600"
        >
          <Download size={16} /> {t('practice.sheetTemplate')}
        </button>
      </div>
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
          pick(e.dataTransfer.files?.[0])
        }}
        className={clsx(
          'flex flex-col items-center gap-2 rounded-3xl border-2 border-dashed p-8 text-center transition-colors',
          over ? 'border-brand-500 bg-brand-50' : 'border-line',
        )}
      >
        <Upload size={28} className="text-brand-600" />
        <span className="font-extrabold">{file ? file.name : t('practice.sheetDrop')}</span>
        <span className="text-xs text-ink-soft">Excel (.xlsx) · CSV · JSON</span>
      </button>
      <input
        ref={input}
        type="file"
        accept=".xlsx,.csv,.json,application/json"
        hidden
        onChange={(e) => {
          pick(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      {busy && <Skeleton className="h-24" />}
      {error && <p className="rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {preview && !busy && (
        <div className="flex flex-col gap-3 rounded-2xl bg-bg p-4">
          <p className="font-extrabold">
            {t('practice.sheetFound', {
              groups: preview.groups.length,
              sets: preview.sets,
              questions: preview.questions,
            })}
            {preview.ai && (
              <span className="ml-2 rounded-full bg-violet-100 px-2 py-0.5 text-xs text-violet-700">
                ✨ {t('practice.sheetAi')}
              </span>
            )}
          </p>
          <div className="grid gap-2 md:grid-cols-2">
            {preview.groups.map((g) => (
              <div key={g.group} className="rounded-2xl bg-surface p-3">
                <p className="font-bold text-brand-700">{g.group}</p>
                {g.sets.map((set) => (
                  <p key={set.title} className="flex justify-between text-sm">
                    <span>• {set.title}</span>
                    <span className="text-ink-soft">{set.count}</span>
                  </p>
                ))}
              </div>
            ))}
          </div>
          {preview.problems.length > 0 && (
            <div className="rounded-2xl bg-amber-50 p-3 text-xs text-amber-800">
              <p className="font-bold">
                {t('practice.sheetSkipped', { count: preview.problems.length })}
              </p>
              {preview.problems.map((p) => (
                <p key={p}>{p}</p>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <Button className="w-auto!" onClick={() => file && void send(file, false)}>
              {t('practice.sheetSave', { count: preview.sets })}
            </Button>
            <Button
              variant="soft"
              className="w-auto!"
              onClick={() => {
                setPreview(null)
                setFile(null)
              }}
            >
              {t('common.cancel')}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

export function PracticeAdminPage() {
  const { t } = useAdminT()
  const schoolId = useSchoolId()
  const sets = usePracticeSets(schoolId)
  const templates = useTemplates()
  const { error, run } = useSaver()
  const [editing, setEditing] = useState<PracticeSet | 'new' | null>(null)
  const [note, setNote] = useState('')

  const open = async (item: PracticeSet) => {
    const full = await import('@/lib/api').then(({ api }) =>
      api<PracticeSet>(`/admin/schools/${schoolId}/practice-sets/${item.id}`),
    )
    setEditing(full)
  }

  if (sets.error) return <ErrorState error={sets.error} onRetry={() => void sets.refetch()} />
  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <PageTitle title={t('practice.title')} sub={t('practice.sub')} />
      {editing ? (
        <PracticeEditor
          schoolId={schoolId}
          initial={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            <Button className="w-auto!" onClick={() => setEditing('new')}>
              <Plus size={16} /> {t('practice.new')}
            </Button>
          </div>
          <SheetImport
            schoolId={schoolId}
            onDone={(n) => setNote(t('practice.imported', { count: n }))}
          />

          {note && <p className="text-sm font-semibold text-emerald-600">{note}</p>}
          {error && <p className="rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
          <Tips items={templates.data?.tips.practice} />
          {sets.isPending ? (
            <Skeleton className="h-40" />
          ) : sets.data.length === 0 ? (
            <p className="text-sm text-ink-soft">{t('common.none')}</p>
          ) : (
            <div className="card flex flex-col divide-y divide-line">
              {sets.data.map((s) => (
                <div key={s.id} className="flex items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-bold">
                      {s.group && <span className="mr-2 text-xs text-brand-600">{s.group}</span>}
                      {s.title}
                    </p>
                    <p className="text-xs text-ink-soft">
                      {t('practice.count', { count: s.count })} · {s.students}{' '}
                      {t('common.students')}
                      {s.average !== null &&
                        ` · ${t('practice.average', { score: Math.round(s.average * 100) })}`}
                      {!s.published && ` · ${t('common.draft')}`}
                    </p>
                  </div>
                  <button type="button" onClick={() => void open(s)} className="p-2 text-ink-soft">
                    <Pencil size={16} />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      window.confirm(t('common.confirmDelete')) &&
                      void run(() => del(`/admin/schools/${schoolId}/practice-sets/${s.id}`))
                    }
                    className="p-2 text-rose-500"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}

// --- Marathons --------------------------------------------------------------------------------

const MARATHON_ICON: Record<MarathonKind, string> = {
  tasks: '📋',
  streak: '🔥',
  points: '🏆',
  collection: '🗂️',
}

function MarathonEditor({
  schoolId,
  initial,
  onClose,
}: {
  schoolId: number
  initial: Marathon | null
  onClose(): void
}) {
  const { t } = useAdminT()
  const sets = usePracticeSets(schoolId)
  const collections = useCollections(schoolId)
  const { error, run } = useSaver()
  const [form, setForm] = useState({
    title: initial?.title ?? '',
    description: initial?.description ?? '',
    prize: initial?.prize ?? '',
    day_points: initial?.day_points ?? 10,
    published: initial?.published ?? true,
  })
  const [kind, setKind] = useState<MarathonKind>(initial?.kind ?? 'tasks')
  const [rules, setRules] = useState(() => ({
    days: initial?.rules.days ?? 21,
    start: initial?.rules.start ?? new Date().toISOString().slice(0, 10),
    collection_id: initial?.rules.collection_id ?? 0,
  }))
  const [days, setDays] = useState(
    initial?.days ?? [{ day: 1, title: '', tasks: [{ kind: 'text', label: '' } as MarathonTask] }],
  )
  const setDay = (i: number, patch: Partial<(typeof days)[number]>) =>
    setDays(days.map((d, k) => (k === i ? { ...d, ...patch } : d)))
  const setTask = (i: number, j: number, patch: Partial<MarathonTask>) =>
    setDay(i, { tasks: days[i].tasks.map((task, k) => (k === j ? { ...task, ...patch } : task)) })

  const save = async () => {
    const body = {
      ...form,
      kind,
      rules,
      days:
        kind !== 'tasks'
          ? []
          : days.map((d, i) => ({
              ...d,
              day: i + 1,
              tasks: d.tasks.filter((task) => task.label.trim()),
            })),
    }
    const ok = await run(() =>
      initial
        ? put(`/admin/schools/${schoolId}/marathons/${initial.id}`, body)
        : post(`/admin/schools/${schoolId}/marathons`, body),
    )
    if (ok) onClose()
  }

  return (
    <div className="card flex flex-col gap-3 p-5">
      <p className="text-sm font-bold">{t('marathons.kind')}</p>
      <div className="grid gap-2 md:grid-cols-4">
        {(['tasks', 'streak', 'points', 'collection'] as const).map((k) => (
          <button
            key={k}
            type="button"
            disabled={Boolean(initial) && k !== kind}
            onClick={() => setKind(k)}
            className={clsx(
              'flex flex-col items-start gap-1 rounded-2xl border-2 p-3 text-left disabled:opacity-40',
              kind === k ? 'border-brand-500 bg-brand-50' : 'border-line bg-surface',
            )}
          >
            <span className="text-xl">{MARATHON_ICON[k]}</span>
            <span className="text-sm font-extrabold">{t(`marathons.kinds.${k}`)}</span>
            <span className="text-[11px] text-ink-soft">{t(`marathons.kindText.${k}`)}</span>
          </button>
        ))}
      </div>
      {kind !== 'tasks' && (
        <div className="grid gap-2 md:grid-cols-3">
          <label className="flex flex-col gap-1 text-xs font-bold">
            {kind === 'streak' ? t('marathons.streakDays') : t('marathons.length')}
            <input
              type="number"
              min={1}
              max={365}
              className={field}
              value={rules.days}
              onChange={(e) => setRules({ ...rules, days: Number(e.target.value) })}
            />
          </label>
          {kind !== 'streak' && (
            <label className="flex flex-col gap-1 text-xs font-bold">
              {t('marathons.start')}
              <input
                type="date"
                className={field}
                value={rules.start}
                onChange={(e) => setRules({ ...rules, start: e.target.value })}
              />
            </label>
          )}
          {kind === 'collection' && (
            <label className="flex flex-col gap-1 text-xs font-bold">
              {t('marathons.collection')}
              <select
                className={field}
                value={rules.collection_id || ''}
                onChange={(e) => setRules({ ...rules, collection_id: Number(e.target.value) })}
              >
                <option value="">—</option>
                {collections.data
                  ?.filter((c) => c.kind !== 'embed')
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.icon} {c.title} ({c.items})
                    </option>
                  ))}
              </select>
            </label>
          )}
        </div>
      )}
      <div className="grid gap-2 md:grid-cols-2">
        <input
          className={field}
          placeholder={t('practice.titleField')}
          value={form.title}
          onChange={(e) => setForm({ ...form, title: e.target.value })}
        />
        <input
          className={field}
          placeholder={t('marathons.prize')}
          value={form.prize}
          onChange={(e) => setForm({ ...form, prize: e.target.value })}
        />
      </div>
      <textarea
        className={field}
        rows={2}
        placeholder={t('practice.description')}
        value={form.description}
        onChange={(e) => setForm({ ...form, description: e.target.value })}
      />
      <label className="flex items-center gap-2 text-sm font-bold">
        {t('marathons.dayPoints')}
        <input
          type="number"
          min={0}
          max={100}
          className={clsx(field, 'w-24')}
          value={form.day_points}
          onChange={(e) => setForm({ ...form, day_points: Number(e.target.value) })}
        />
      </label>
      {kind === 'tasks' && (
        <>
          <p className="text-sm font-bold">
            {t('marathons.days')} ({days.length})
          </p>
          {days.map((d, i) => (
            <div key={i} className="flex flex-col gap-2 rounded-2xl border-2 border-line p-3">
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-extrabold text-amber-700">
                  {t('marathons.dayN', { day: i + 1 })}
                </span>
                <input
                  className={clsx(field, 'py-1.5')}
                  placeholder={t('marathons.dayTitle')}
                  value={d.title}
                  onChange={(e) => setDay(i, { title: e.target.value })}
                />
                <button
                  type="button"
                  className="p-1 text-rose-500"
                  onClick={() => setDays(days.filter((_, k) => k !== i))}
                >
                  <X size={16} />
                </button>
              </div>
              {d.tasks.map((task, j) => (
                <div key={j} className="flex flex-wrap items-center gap-2">
                  <select
                    className={clsx(field, 'w-auto py-1.5')}
                    value={task.kind}
                    onChange={(e) =>
                      setTask(i, j, { kind: e.target.value as MarathonTask['kind'] })
                    }
                  >
                    <option value="text">{t('marathons.taskText')}</option>
                    <option value="link">{t('marathons.taskLink')}</option>
                    <option value="practice">{t('marathons.taskPractice')}</option>
                  </select>
                  <input
                    className={clsx(field, 'flex-1 py-1.5')}
                    value={task.label}
                    onChange={(e) => setTask(i, j, { label: e.target.value })}
                  />
                  {task.kind === 'link' && (
                    <input
                      className={clsx(field, 'flex-1 py-1.5')}
                      placeholder={t('marathons.url')}
                      value={task.url ?? ''}
                      onChange={(e) => setTask(i, j, { url: e.target.value })}
                    />
                  )}
                  {task.kind === 'practice' && (
                    <select
                      className={clsx(field, 'flex-1 py-1.5')}
                      value={task.set_id ?? ''}
                      onChange={(e) => setTask(i, j, { set_id: Number(e.target.value) })}
                    >
                      <option value="">{t('marathons.chooseSet')}</option>
                      {sets.data?.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.title}
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    type="button"
                    className="p-1 text-ink-soft"
                    onClick={() => setDay(i, { tasks: d.tasks.filter((_, k) => k !== j) })}
                  >
                    <X size={14} />
                  </button>
                </div>
              ))}
              <button
                type="button"
                className="self-start text-xs font-bold text-brand-600"
                onClick={() => setDay(i, { tasks: [...d.tasks, { kind: 'text', label: '' }] })}
              >
                + {t('marathons.addTask')}
              </button>
            </div>
          ))}
          <Button
            variant="soft"
            className="w-auto! self-start"
            onClick={() =>
              setDays([
                ...days,
                { day: days.length + 1, title: '', tasks: [{ kind: 'text', label: '' }] },
              ])
            }
          >
            <Plus size={16} /> {t('marathons.addDay')}
          </Button>
        </>
      )}
      <label className="flex items-center gap-2 text-sm font-semibold">
        <input
          type="checkbox"
          checked={form.published}
          onChange={(e) => setForm({ ...form, published: e.target.checked })}
        />
        {t('common.published')}
      </label>
      {error && <p className="rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      <div className="flex gap-2">
        <Button className="w-auto!" onClick={() => void save()}>
          {t('common.save')}
        </Button>
        <Button variant="soft" className="w-auto!" onClick={onClose}>
          {t('common.cancel')}
        </Button>
      </div>
    </div>
  )
}

export function MarathonsAdminPage() {
  const { t } = useAdminT()
  const schoolId = useSchoolId()
  const marathons = useMarathons(schoolId)
  const templates = useTemplates()
  const { error, run } = useSaver()
  const [editing, setEditing] = useState<Marathon | 'new' | null>(null)

  if (marathons.error)
    return <ErrorState error={marathons.error} onRetry={() => void marathons.refetch()} />
  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <PageTitle title={t('marathons.title')} sub={t('marathons.sub')} />
      {editing ? (
        <MarathonEditor
          schoolId={schoolId}
          initial={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            <Button className="w-auto!" onClick={() => setEditing('new')}>
              <Plus size={16} /> {t('marathons.new')}
            </Button>
            {templates.data?.marathons.map((tpl) => (
              <Button
                key={tpl.key}
                variant="soft"
                className="w-auto!"
                onClick={() =>
                  void run(() =>
                    post(`/admin/schools/${schoolId}/templates/marathon`, { template: tpl.key }),
                  )
                }
              >
                {t('marathons.fromTemplate')}: {tpl.title}
              </Button>
            ))}
          </div>
          {error && <p className="rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
          <Tips items={templates.data?.tips.marathons} />
          {marathons.isPending ? (
            <Skeleton className="h-40" />
          ) : marathons.data.length === 0 ? (
            <p className="text-sm text-ink-soft">{t('common.none')}</p>
          ) : (
            <div className="card flex flex-col divide-y divide-line">
              {marathons.data.map((m) => (
                <div key={m.id} className="flex items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-bold">
                      {MARATHON_ICON[m.kind]} {m.title}
                    </p>
                    <p className="text-xs text-ink-soft">
                      {t(`marathons.kinds.${m.kind}`)} ·{' '}
                      {m.kind === 'tasks' ? m.days.length : (m.rules.days ?? 0)} {t('common.days')}{' '}
                      · {t('marathons.participants', { count: m.participants })}
                      {!m.published && ` · ${t('common.draft')}`}
                    </p>
                  </div>
                  <button type="button" onClick={() => setEditing(m)} className="p-2 text-ink-soft">
                    <Pencil size={16} />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      window.confirm(t('common.confirmDelete')) &&
                      void run(() => del(`/admin/schools/${schoolId}/marathons/${m.id}`))
                    }
                    className="p-2 text-rose-500"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}

// --- Resources --------------------------------------------------------------------------------

const EMPTY_RESOURCE = {
  title: '',
  description: '',
  kind: 'link' as Resource['kind'],
  url: '',
  body: '',
  tag: '',
  published: true,
}

export function ResourcesAdminPage() {
  const { t } = useAdminT()
  const schoolId = useSchoolId()
  const resources = useResources(schoolId)
  const { error, run } = useSaver()
  const [form, setForm] = useState(EMPTY_RESOURCE)
  const [editId, setEditId] = useState<number | null>(null)

  const save = async () => {
    const ok = await run(() =>
      editId
        ? put(`/admin/schools/${schoolId}/resources/${editId}`, form)
        : post(`/admin/schools/${schoolId}/resources`, form),
    )
    if (ok) {
      setForm(EMPTY_RESOURCE)
      setEditId(null)
    }
  }

  if (resources.error)
    return <ErrorState error={resources.error} onRetry={() => void resources.refetch()} />
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <PageTitle title={t('resources.title')} sub={t('resources.sub')} />
      <div className="card flex flex-col gap-2 p-5">
        <p className="font-extrabold">{editId ? t('common.edit') : t('resources.new')}</p>
        <div className="grid gap-2 md:grid-cols-2">
          <input
            className={field}
            placeholder={t('practice.titleField')}
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
          />
          <select
            className={field}
            value={form.kind}
            onChange={(e) => setForm({ ...form, kind: e.target.value as Resource['kind'] })}
          >
            {(['link', 'video', 'audio', 'pdf', 'note'] as const).map((k) => (
              <option key={k} value={k}>
                {t(`resources.kinds.${k}`)}
              </option>
            ))}
          </select>
        </div>
        {form.kind === 'note' ? (
          <textarea
            className={field}
            rows={4}
            placeholder={t('resources.body')}
            value={form.body}
            onChange={(e) => setForm({ ...form, body: e.target.value })}
          />
        ) : (
          <input
            className={field}
            placeholder={t('resources.url')}
            value={form.url}
            onChange={(e) => setForm({ ...form, url: e.target.value })}
          />
        )}
        <div className="grid gap-2 md:grid-cols-2">
          <input
            className={field}
            placeholder={t('practice.description')}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
          />
          <input
            className={field}
            placeholder={t('resources.tag')}
            value={form.tag}
            onChange={(e) => setForm({ ...form, tag: e.target.value })}
          />
        </div>
        {error && <p className="rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
        <div className="flex gap-2">
          <Button className="w-auto!" disabled={!form.title} onClick={() => void save()}>
            {editId ? t('common.save') : t('common.add')}
          </Button>
          {editId && (
            <Button
              variant="soft"
              className="w-auto!"
              onClick={() => {
                setEditId(null)
                setForm(EMPTY_RESOURCE)
              }}
            >
              {t('common.cancel')}
            </Button>
          )}
        </div>
      </div>
      {resources.isPending ? (
        <Skeleton className="h-32" />
      ) : resources.data.length === 0 ? (
        <p className="text-sm text-ink-soft">{t('common.none')}</p>
      ) : (
        <div className="card flex flex-col divide-y divide-line">
          {resources.data.map((r) => (
            <div key={r.id} className="flex items-center gap-3 px-4 py-3">
              <span className="rounded-full bg-brand-50 px-2 py-0.5 text-xs font-bold text-brand-700">
                {t(`resources.kinds.${r.kind}`)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-bold">{r.title}</p>
                <p className="truncate text-xs text-ink-soft">
                  {r.kind === 'note' ? r.body : r.url}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditId(r.id)
                  setForm({
                    title: r.title,
                    description: r.description,
                    kind: r.kind,
                    url: r.url,
                    body: r.body,
                    tag: r.tag,
                    published: r.published,
                  })
                }}
                className="p-2 text-ink-soft"
              >
                <Pencil size={16} />
              </button>
              <button
                type="button"
                onClick={() =>
                  window.confirm(t('common.confirmDelete')) &&
                  void run(() => del(`/admin/schools/${schoolId}/resources/${r.id}`))
                }
                className="p-2 text-rose-500"
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// --- Leaderboard ------------------------------------------------------------------------------

export function LeaderboardAdminPage() {
  const { t } = useAdminT()
  const schoolId = useSchoolId()
  const [period, setPeriod] = useState<'week' | 'month' | 'all'>('week')
  const board = useSchoolLeaderboard(schoolId, period)
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <PageTitle title={t('leaderboard.title')} sub={t('leaderboard.sub')} />
      <Segmented<'week' | 'month' | 'all'>
        value={period}
        onChange={setPeriod}
        options={(['week', 'month', 'all'] as const).map((p) => ({
          value: p,
          label: t(`profile.${p}`),
        }))}
      />
      {board.isPending ? (
        <Skeleton className="h-48" />
      ) : !board.data?.rows.length ? (
        <p className="text-sm text-ink-soft">{t('leaderboard.empty')}</p>
      ) : (
        <div className="card flex flex-col divide-y divide-line">
          {board.data.rows.map((row) => (
            <div key={row.rank} className="flex items-center gap-3 px-4 py-2.5">
              <span className="w-8 text-center font-extrabold">
                {['🥇', '🥈', '🥉'][row.rank - 1] ?? row.rank}
              </span>
              <span className="flex-1 font-semibold">{row.name}</span>
              <span className="font-extrabold text-brand-700">{row.points}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
