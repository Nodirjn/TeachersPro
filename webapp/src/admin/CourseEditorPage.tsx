import { useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { ArrowDown, ArrowUp, ChevronLeft, Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'

import { ACTIVITY_STYLE } from '@/components/activityStyle'
import { Button, ErrorState, IconTile, Skeleton } from '@/components/ui'
import { api, del, patch, post, put } from '@/lib/api'

import {
  contentBase,
  type EditorActivity,
  type EditorCourse,
  type EditorLesson,
  type Question,
} from './api'
import { errorText, field } from './form'
import { useSchoolId } from './useSchoolId'

const KINDS: { kind: string; label: string }[] = [
  { kind: 'vocabulary', label: 'Lug‘at' },
  { kind: 'grammar', label: 'Grammatika' },
  { kind: 'reading', label: 'O‘qish' },
  { kind: 'listening', label: 'Tinglash' },
  { kind: 'quiz', label: 'Test' },
  { kind: 'speaking', label: 'Gapirish' },
  { kind: 'writing', label: 'Yozish' },
]
const GRADED = new Set(['vocabulary', 'grammar', 'reading', 'listening', 'quiz'])
const kindLabel = (kind: string) => KINDS.find((k) => k.kind === kind)?.label ?? kind

/** All edits return the whole course; this keeps the cache in step. */
function useEditor(courseId: number) {
  const schoolId = useSchoolId()
  const client = useQueryClient()
  const key = ['admin', 'school', schoolId, 'content', 'course', courseId]
  const base = contentBase(schoolId)
  const query = useQuery({
    queryKey: key,
    queryFn: () => api<EditorCourse>(`${base}/courses/${courseId}`),
  })
  const [error, setError] = useState('')
  const run = async (job: () => Promise<EditorCourse | undefined>) => {
    setError('')
    try {
      const course = await job()
      if (course) client.setQueryData(key, course)
      void client.invalidateQueries({
        queryKey: ['admin', 'school', schoolId, 'content', 'courses'],
      })
      return true
    } catch (e) {
      setError(errorText(e))
      return false
    }
  }
  return { query, base, run, error, setError }
}

type Editor = ReturnType<typeof useEditor>

function SmallButton({
  onClick,
  label,
  children,
  danger,
  disabled,
}: {
  onClick(): void
  label: string
  children: React.ReactNode
  danger?: boolean
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={clsx(
        'rounded-lg p-1.5 text-ink-soft disabled:opacity-30',
        danger ? 'hover:bg-rose-50 hover:text-rose-600' : 'hover:bg-brand-50 hover:text-brand-700',
      )}
    >
      {children}
    </button>
  )
}

// --- course settings ------------------------------------------------------------------------

function CourseSettings({ course, editor }: { course: EditorCourse; editor: Editor }) {
  const navigate = useNavigate()
  const schoolId = useSchoolId()
  const [form, setForm] = useState({
    title: course.title,
    subtitle: course.subtitle,
    description: course.description,
    level: course.level,
    access: course.access,
    sequential: course.sequential,
    published: course.published,
  })
  const [saved, setSaved] = useState(false)
  const set = (patchValue: Partial<typeof form>) => {
    setSaved(false)
    setForm((f) => ({ ...f, ...patchValue }))
  }
  const save = async () => {
    if (await editor.run(() => patch(`${editor.base}/courses/${course.id}`, form))) setSaved(true)
  }
  const remove = async () => {
    if (!window.confirm(`“${course.title}” kursi butunlay o‘chirilsinmi?`)) return
    if (await editor.run(() => del(`${editor.base}/courses/${course.id}`)))
      navigate(`/admin/s/${schoolId}/content`)
  }
  return (
    <section className="card grid gap-3 p-5 md:grid-cols-2">
      <label className="flex flex-col gap-1 text-sm font-semibold md:col-span-2">
        Kurs nomi
        <input
          value={form.title}
          onChange={(e) => set({ title: e.target.value })}
          maxLength={128}
          className={field}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Qisqa tavsif
        <input
          value={form.subtitle}
          onChange={(e) => set({ subtitle: e.target.value })}
          maxLength={256}
          className={field}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Daraja
        <input
          value={form.level}
          onChange={(e) => set({ level: e.target.value })}
          maxLength={16}
          placeholder="A2, B1, IELTS…"
          className={field}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold md:col-span-2">
        Batafsil
        <textarea
          value={form.description}
          onChange={(e) => set({ description: e.target.value })}
          rows={3}
          maxLength={4000}
          className={field}
        />
      </label>
      <div className="flex flex-col gap-2 text-sm md:col-span-2">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={form.published}
            onChange={(e) => set({ published: e.target.checked })}
          />
          <span>
            <b>Nashrda</b> — o‘quvchilar ilovada ko‘radi
          </span>
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={form.access === 'public'}
            onChange={(e) => set({ access: e.target.checked ? 'public' : 'private' })}
          />
          <span>
            <b>Hammaga ochiq</b> — o‘chiq bo‘lsa, faqat siz ruxsat bergan o‘quvchilar kiradi
          </span>
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={form.sequential}
            onChange={(e) => set({ sequential: e.target.checked })}
          />
          <span>
            <b>Ketma-ket</b> — keyingi dars oldingisi tugagach ochiladi
          </span>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-3 md:col-span-2">
        <Button className="w-auto" onClick={() => void save()}>
          Saqlash
        </Button>
        {saved && <span className="text-sm text-emerald-700">✓ Saqlandi</span>}
        <button
          type="button"
          onClick={() => void remove()}
          className="ml-auto flex items-center gap-1.5 text-sm font-bold text-rose-600"
        >
          <Trash2 size={16} /> Kursni o‘chirish
        </button>
      </div>
    </section>
  )
}

// --- activities -----------------------------------------------------------------------------

function emptyQuestion(): Question {
  return { prompt: '', options: ['', ''], answer: 0, explanation: '' }
}

function ActivityForm({
  lesson,
  activity,
  kind,
  editor,
  onDone,
}: {
  lesson: EditorLesson
  activity?: EditorActivity
  kind: string
  editor: Editor
  onDone(): void
}) {
  const p = activity?.payload ?? {}
  const graded = GRADED.has(kind)
  const [title, setTitle] = useState(activity?.title ?? kindLabel(kind))
  const [prompt, setPrompt] = useState(p.prompt ?? '')
  const [text, setText] = useState(p.text ?? '')
  const [audio, setAudio] = useState(p.audio_url ?? '')
  const [maxSeconds, setMaxSeconds] = useState(p.max_seconds ?? 120)
  const [questions, setQuestions] = useState<Question[]>(
    p.questions?.length ? p.questions : [emptyQuestion()],
  )
  const update = (i: number, value: Partial<Question>) =>
    setQuestions((qs) => qs.map((q, j) => (j === i ? { ...q, ...value } : q)))

  const save = async () => {
    const body = {
      kind,
      title,
      prompt,
      text,
      audio_url: audio,
      max_seconds: maxSeconds,
      questions: graded
        ? questions.map((q) => ({ ...q, options: q.options.map((o) => o.trim()) }))
        : [],
    }
    const ok = await editor.run(() =>
      activity
        ? put(`${editor.base}/activities/${activity.id}`, body)
        : post(`${editor.base}/lessons/${lesson.id}/activities`, body),
    )
    if (ok) onDone()
  }

  return (
    <div className="flex flex-col gap-3 rounded-2xl border-2 border-brand-200 bg-surface p-4 text-sm">
      <p className="font-extrabold">
        {activity ? 'Mashqni tahrirlash' : 'Yangi mashq'} · {kindLabel(kind)}
      </p>
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        maxLength={128}
        className={field}
      />
      {graded ? (
        <>
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={1}
            placeholder="Ko‘rsatma (ixtiyoriy), masalan: Choose the correct word."
            className={field}
          />
          {(kind === 'reading' || kind === 'listening') && (
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={4}
              placeholder={kind === 'reading' ? 'O‘qish uchun matn' : 'Audio matni (ixtiyoriy)'}
              className={field}
            />
          )}
          {kind === 'listening' && (
            <input
              value={audio}
              onChange={(e) => setAudio(e.target.value)}
              placeholder="Audio havolasi (https://…mp3)"
              className={field}
            />
          )}
          <ol className="flex flex-col gap-3">
            {questions.map((q, i) => (
              <li key={i} className="flex flex-col gap-2 rounded-2xl bg-brand-50 p-3">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-brand-600">{i + 1}.</span>
                  <input
                    value={q.prompt}
                    onChange={(e) => update(i, { prompt: e.target.value })}
                    placeholder="Savol, masalan: We ___ to Samarkand last year."
                    className={field}
                  />
                  <SmallButton
                    label="Savolni o‘chirish"
                    danger
                    disabled={questions.length === 1}
                    onClick={() => setQuestions((qs) => qs.filter((_, j) => j !== i))}
                  >
                    <Trash2 size={16} />
                  </SmallButton>
                </div>
                {q.options.map((option, oi) => (
                  <label key={oi} className="flex items-center gap-2 pl-6">
                    <input
                      type="radio"
                      name={`answer-${i}`}
                      checked={q.answer === oi}
                      onChange={() => update(i, { answer: oi })}
                      title="To‘g‘ri javob"
                    />
                    <input
                      value={option}
                      onChange={(e) =>
                        update(i, {
                          options: q.options.map((o, k) => (k === oi ? e.target.value : o)),
                        })
                      }
                      placeholder={`${oi + 1}-javob`}
                      className={clsx(field, 'py-1.5', q.answer === oi && 'border-emerald-300')}
                    />
                    <SmallButton
                      label="Javobni o‘chirish"
                      danger
                      disabled={q.options.length <= 2}
                      onClick={() =>
                        update(i, {
                          options: q.options.filter((_, k) => k !== oi),
                          answer: q.answer >= oi && q.answer > 0 ? q.answer - 1 : q.answer,
                        })
                      }
                    >
                      <Trash2 size={14} />
                    </SmallButton>
                  </label>
                ))}
                <div className="flex flex-wrap items-center gap-2 pl-6">
                  {q.options.length < 6 && (
                    <button
                      type="button"
                      onClick={() => update(i, { options: [...q.options, ''] })}
                      className="text-xs font-bold text-brand-600"
                    >
                      + javob
                    </button>
                  )}
                  <input
                    value={q.explanation ?? ''}
                    onChange={(e) => update(i, { explanation: e.target.value })}
                    placeholder="Izoh (tekshirgandan keyin chiqadi, ixtiyoriy)"
                    className={clsx(field, 'flex-1 py-1.5 text-xs')}
                  />
                </div>
              </li>
            ))}
          </ol>
          <button
            type="button"
            onClick={() => setQuestions((qs) => [...qs, emptyQuestion()])}
            className="self-start text-sm font-bold text-brand-600"
          >
            + Savol qo‘shish
          </button>
          <p className="text-xs text-ink-soft">
            Doira bilan belgilangan javob — to‘g‘ri javob. O‘quvchiga ko‘rinmaydi, server
            tekshiradi.
          </p>
        </>
      ) : (
        <>
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={3}
            placeholder={
              kind === 'speaking'
                ? 'Topshiriq: Talk about a trip you are planning…'
                : 'Topshiriq: Write 80–100 words about…'
            }
            className={field}
          />
          {kind === 'speaking' && (
            <label className="flex items-center gap-2">
              Eng ko‘pi
              <input
                type="number"
                min={15}
                max={900}
                value={maxSeconds}
                onChange={(e) => setMaxSeconds(Number(e.target.value))}
                className={clsx(field, 'w-24 py-1.5')}
              />
              soniya
            </label>
          )}
        </>
      )}
      {editor.error && <p className="text-rose-600">{editor.error}</p>}
      <div className="flex gap-2">
        <Button className="w-auto py-2" onClick={() => void save()}>
          Saqlash
        </Button>
        <Button variant="soft" className="w-auto py-2" onClick={onDone}>
          Bekor qilish
        </Button>
      </div>
    </div>
  )
}

// --- lessons ------------------------------------------------------------------------------------

function LessonForm({
  lesson,
  editor,
  onDone,
}: {
  lesson: EditorLesson
  editor: Editor
  onDone(): void
}) {
  const [title, setTitle] = useState(lesson.title)
  const [description, setDescription] = useState(lesson.description)
  const [video, setVideo] = useState(lesson.video_provider === 'youtube' ? lesson.video_id : '')
  const [duration, setDuration] = useState(
    lesson.duration_seconds
      ? `${Math.floor(lesson.duration_seconds / 60)}:${String(lesson.duration_seconds % 60).padStart(2, '0')}`
      : '',
  )
  const [published, setPublished] = useState(lesson.published)
  const [preview, setPreview] = useState(lesson.free_preview)
  const ownVideo = !['none', 'youtube'].includes(lesson.video_provider)
  const save = async () => {
    const body: Record<string, unknown> = {
      title,
      description,
      published,
      free_preview: preview,
      duration,
    }
    if (!ownVideo || video.trim()) body.video = video
    if (await editor.run(() => patch(`${editor.base}/lessons/${lesson.id}`, body))) onDone()
  }
  return (
    <div className="flex flex-col gap-2 rounded-2xl border-2 border-brand-200 p-3 text-sm">
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        maxLength={128}
        className={field}
      />
      <textarea
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        rows={2}
        placeholder="Video ostidagi matn (ixtiyoriy)"
        className={field}
      />
      <div className="flex flex-wrap gap-2">
        <input
          value={video}
          onChange={(e) => setVideo(e.target.value)}
          placeholder={
            ownVideo ? 'Video bot orqali yuklangan' : 'YouTube havolasi (ochiq kurslar uchun)'
          }
          className={clsx(field, 'min-w-56 flex-1')}
        />
        <input
          value={duration}
          onChange={(e) => setDuration(e.target.value)}
          placeholder="mm:ss"
          className={clsx(field, 'w-24')}
        />
      </div>
      <p className="text-xs text-ink-soft">
        Yopiq video uchun: videoni botga yuboring va izohiga kurs, unit va dars raqamini yozing.
        {ownVideo && ' Bu darsda bot orqali yuklangan video bor.'}
      </p>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={published}
          onChange={(e) => setPublished(e.target.checked)}
        />
        Ko‘rinadi
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={preview} onChange={(e) => setPreview(e.target.checked)} />
        Bepul namuna (kursga kirmaganlar ham ko‘radi)
      </label>
      {editor.error && <p className="text-rose-600">{editor.error}</p>}
      <div className="flex gap-2">
        <Button className="w-auto py-2" onClick={() => void save()}>
          Saqlash
        </Button>
        <Button variant="soft" className="w-auto py-2" onClick={onDone}>
          Bekor qilish
        </Button>
      </div>
    </div>
  )
}

function LessonBlock({
  lesson,
  first,
  last,
  editor,
}: {
  lesson: EditorLesson
  first: boolean
  last: boolean
  editor: Editor
}) {
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState<{ kind: string; activity?: EditorActivity } | null>(null)
  const [adding, setAdding] = useState(false)
  const move = (kind: string, id: number, dir: 'up' | 'down') =>
    editor.run(() => post(`${editor.base}/move/${kind}/${id}/${dir}`))
  const remove = (path: string, name: string) => {
    if (window.confirm(`“${name}” o‘chirilsinmi?`)) void editor.run(() => del(path))
  }
  return (
    <li className="rounded-2xl bg-canvas p-3">
      <div className="flex items-center gap-1">
        <span className="min-w-0 flex-1">
          <span className={clsx('font-bold', !lesson.published && 'text-ink-soft line-through')}>
            {lesson.title}
          </span>
          <span className="ml-2 text-xs text-ink-soft">
            {lesson.video_provider !== 'none' ? '🎬 video' : 'videosiz'} ·{' '}
            {lesson.activities.length} mashq
            {lesson.free_preview && ' · bepul'}
          </span>
        </span>
        <SmallButton
          label="Yuqoriga"
          disabled={first}
          onClick={() => void move('lesson', lesson.id, 'up')}
        >
          <ArrowUp size={16} />
        </SmallButton>
        <SmallButton
          label="Pastga"
          disabled={last}
          onClick={() => void move('lesson', lesson.id, 'down')}
        >
          <ArrowDown size={16} />
        </SmallButton>
        <SmallButton label="Tahrirlash" onClick={() => setEditing(!editing)}>
          <Pencil size={16} />
        </SmallButton>
        <SmallButton
          label="Darsni o‘chirish"
          danger
          onClick={() => remove(`${editor.base}/lessons/${lesson.id}`, lesson.title)}
        >
          <Trash2 size={16} />
        </SmallButton>
      </div>
      {editing && (
        <div className="mt-2">
          <LessonForm lesson={lesson} editor={editor} onDone={() => setEditing(false)} />
        </div>
      )}
      <ul className="mt-2 flex flex-col gap-1.5 pl-2">
        {lesson.activities.map((a, i) => {
          const style = ACTIVITY_STYLE[a.kind as keyof typeof ACTIVITY_STYLE]
          const editable = a.kind !== 'worksheet'
          return (
            <li key={a.id}>
              <div className="flex items-center gap-2 rounded-xl bg-surface px-2 py-1.5 text-sm">
                {style && (
                  <span className="scale-75">
                    <IconTile icon={style.icon} tone={style.tone} />
                  </span>
                )}
                <span className="min-w-0 flex-1 truncate">
                  {a.title}
                  <span className="ml-2 text-xs text-ink-soft">
                    {kindLabel(a.kind)}
                    {a.payload.questions ? ` · ${a.payload.questions.length} savol` : ''}
                  </span>
                </span>
                <SmallButton
                  label="Yuqoriga"
                  disabled={i === 0}
                  onClick={() => void move('activity', a.id, 'up')}
                >
                  <ArrowUp size={14} />
                </SmallButton>
                <SmallButton
                  label="Pastga"
                  disabled={i === lesson.activities.length - 1}
                  onClick={() => void move('activity', a.id, 'down')}
                >
                  <ArrowDown size={14} />
                </SmallButton>
                {editable && (
                  <SmallButton
                    label="Tahrirlash"
                    onClick={() => setForm({ kind: a.kind, activity: a })}
                  >
                    <Pencil size={14} />
                  </SmallButton>
                )}
                <SmallButton
                  label="Mashqni o‘chirish"
                  danger
                  onClick={() => remove(`${editor.base}/activities/${a.id}`, a.title)}
                >
                  <Trash2 size={14} />
                </SmallButton>
              </div>
              {form?.activity?.id === a.id && (
                <div className="mt-2">
                  <ActivityForm
                    lesson={lesson}
                    activity={a}
                    kind={a.kind}
                    editor={editor}
                    onDone={() => setForm(null)}
                  />
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {form && !form.activity && (
        <div className="mt-2">
          <ActivityForm
            lesson={lesson}
            kind={form.kind}
            editor={editor}
            onDone={() => setForm(null)}
          />
        </div>
      )}
      {!form &&
        (adding ? (
          <div className="mt-2 flex flex-wrap gap-1.5 pl-2">
            {KINDS.map((k) => (
              <button
                key={k.kind}
                type="button"
                onClick={() => {
                  setForm({ kind: k.kind })
                  setAdding(false)
                }}
                className="rounded-full bg-brand-100 px-3 py-1 text-xs font-bold text-brand-700"
              >
                {k.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setAdding(false)}
              className="px-2 text-xs text-ink-soft"
            >
              bekor
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="mt-2 pl-2 text-xs font-bold text-brand-600"
          >
            + Mashq qo‘shish
          </button>
        ))}
    </li>
  )
}

// --- units --------------------------------------------------------------------------------------

function AddByTitle({
  placeholder,
  button,
  onAdd,
}: {
  placeholder: string
  button: string
  onAdd(title: string): Promise<boolean>
}) {
  const [title, setTitle] = useState('')
  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (title.trim())
          void onAdd(title).then((ok) => {
            if (ok) setTitle('')
          })
      }}
    >
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        maxLength={128}
        placeholder={placeholder}
        className={clsx(field, 'py-2')}
      />
      <button
        type="submit"
        disabled={!title.trim()}
        className="flex shrink-0 items-center gap-1 rounded-full bg-brand-100 px-4 text-sm font-bold text-brand-700 disabled:opacity-50"
      >
        <Plus size={16} /> {button}
      </button>
    </form>
  )
}

export function CourseEditorPage() {
  const schoolId = useSchoolId()
  const courseId = Number(useParams().courseId)
  const editor = useEditor(courseId)
  const [renaming, setRenaming] = useState<number | null>(null)
  const [unitTitle, setUnitTitle] = useState('')
  const { query } = editor
  if (query.isPending) return <Skeleton className="h-96" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const course = query.data
  const units = course.units ?? []
  return (
    <div className="flex flex-col gap-4">
      <Link
        to={`/admin/s/${schoolId}/content`}
        className="flex items-center gap-1 text-sm font-bold text-brand-600"
      >
        <ChevronLeft size={16} /> Kurslar
      </Link>
      <h1 className="text-2xl font-extrabold">{course.title}</h1>
      {course.students > 0 && (
        <p className="text-sm text-ink-soft">
          {course.students} o‘quvchi yozilgan — o‘zgarishlar ularda darhol ko‘rinadi. O‘quvchi
          bajargan mashq va darslarni o‘chirib bo‘lmaydi, ularni yashirish mumkin.
        </p>
      )}
      <CourseSettings key={course.id} course={course} editor={editor} />
      {editor.error && (
        <p className="card p-3 text-sm text-rose-600" role="alert">
          {editor.error}
        </p>
      )}
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-extrabold">Unitlar va darslar</h2>
        {units.map((unit, ui) => (
          <div key={unit.id} className="card p-4">
            <div className="mb-2 flex items-center gap-1">
              {renaming === unit.id ? (
                <form
                  className="flex flex-1 gap-2"
                  onSubmit={(e) => {
                    e.preventDefault()
                    void editor
                      .run(() => patch(`${editor.base}/units/${unit.id}`, { title: unitTitle }))
                      .then((ok) => ok && setRenaming(null))
                  }}
                >
                  <input
                    value={unitTitle}
                    onChange={(e) => setUnitTitle(e.target.value)}
                    className={clsx(field, 'py-1.5')}
                    autoFocus
                  />
                  <Button type="submit" className="w-auto py-1.5">
                    OK
                  </Button>
                </form>
              ) : (
                <h3 className="flex-1 font-extrabold">
                  Unit {unit.number}: {unit.title}
                </h3>
              )}
              <SmallButton
                label="Yuqoriga"
                disabled={ui === 0}
                onClick={() =>
                  void editor.run(() => post(`${editor.base}/move/unit/${unit.id}/up`))
                }
              >
                <ArrowUp size={16} />
              </SmallButton>
              <SmallButton
                label="Pastga"
                disabled={ui === units.length - 1}
                onClick={() =>
                  void editor.run(() => post(`${editor.base}/move/unit/${unit.id}/down`))
                }
              >
                <ArrowDown size={16} />
              </SmallButton>
              <SmallButton
                label="Nomini o‘zgartirish"
                onClick={() => {
                  setRenaming(unit.id)
                  setUnitTitle(unit.title)
                }}
              >
                <Pencil size={16} />
              </SmallButton>
              <SmallButton
                label="Unitni o‘chirish"
                danger
                onClick={() => {
                  if (window.confirm(`Unit ${unit.number} va uning darslari o‘chirilsinmi?`))
                    void editor.run(() => del(`${editor.base}/units/${unit.id}`))
                }}
              >
                <Trash2 size={16} />
              </SmallButton>
            </div>
            <ul className="flex flex-col gap-2">
              {unit.lessons.map((lesson, li) => (
                <LessonBlock
                  key={lesson.id}
                  lesson={lesson}
                  first={li === 0}
                  last={li === unit.lessons.length - 1}
                  editor={editor}
                />
              ))}
            </ul>
            <div className="mt-3">
              <AddByTitle
                placeholder="Yangi dars nomi"
                button="Dars"
                onAdd={(title) =>
                  editor.run(() => post(`${editor.base}/units/${unit.id}/lessons`, { title }))
                }
              />
            </div>
          </div>
        ))}
        <div className="card p-4">
          <AddByTitle
            placeholder="Yangi unit nomi, masalan: Travel"
            button="Unit"
            onAdd={(title) =>
              editor.run(() => post(`${editor.base}/courses/${course.id}/units`, { title }))
            }
          />
        </div>
      </section>
    </div>
  )
}
