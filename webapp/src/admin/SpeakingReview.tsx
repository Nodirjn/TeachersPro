/* eslint-disable @typescript-eslint/no-explicit-any */
import { useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { Play } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'

import { Button } from '@/components/ui'
import { ApiError, getAccessToken, post } from '@/lib/api'

import { date, type SpeakingItem } from './api'

/** Plays the student's voice answer (loaded only when the teacher asks for it). */
function Audio({ schoolId, id }: { schoolId: number; id: number }) {
  const [url, setUrl] = useState<string | null>(null)
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle')
  const load = async () => {
    setState('loading')
    try {
      const res = await fetch(
        `${import.meta.env.VITE_API_URL ?? ''}/api/v1/admin/schools/${schoolId}/speaking/${id}/audio`,
        { headers: { Authorization: `Bearer ${getAccessToken() ?? ''}` } },
      )
      if (!res.ok) throw new Error(String(res.status))
      setUrl(URL.createObjectURL(await res.blob()))
      setState('idle')
    } catch {
      setState('error')
    }
  }
  if (url) return <audio src={url} controls autoPlay className="h-10 w-full max-w-md" />
  return (
    <button
      type="button"
      onClick={() => void load()}
      disabled={state === 'loading'}
      className="flex items-center gap-2 self-start rounded-full bg-brand-500 px-4 py-2 text-sm font-bold text-white disabled:opacity-60"
    >
      <Play size={16} />
      {state === 'loading'
        ? 'Yuklanmoqda…'
        : state === 'error'
          ? 'Ovoz topilmadi — qayta urinish'
          : 'Ovozli javobni tinglash'}
    </button>
  )
}

/** One daily-speaking answer: listen, read the AI feedback, give your own mark. */
export function SpeakingReview({
  item,
  schoolId,
  showStudent = false,
  defaultOpen = false,
}: {
  item: SpeakingItem
  schoolId: number
  showStudent?: boolean
  defaultOpen?: boolean
}) {
  const client = useQueryClient()
  const [open, setOpen] = useState(defaultOpen)
  const [score, setScore] = useState(item.teacher_score != null ? String(item.teacher_score) : '')
  const [comment, setComment] = useState(item.teacher_comment ?? '')
  const [saved, setSaved] = useState(item.reviewed)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const fb = (item.feedback ?? {}) as any

  const save = async () => {
    setBusy(true)
    setError('')
    try {
      await post(`/admin/schools/${schoolId}/speaking/${item.id}/review`, {
        score: score === '' ? null : Number(score.replace(',', '.')),
        comment,
      })
      setSaved(true)
      void client.invalidateQueries({ queryKey: ['admin', 'school', schoolId] })
    } catch (e) {
      setError(e instanceof ApiError ? e.detail : 'Xatolik')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className={clsx(
        'rounded-2xl border-2 p-3',
        saved ? 'border-line' : 'border-brand-200 bg-brand-50/40',
      )}
    >
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-3 text-left text-sm"
      >
        <span className="w-20 shrink-0 text-ink-soft tabular-nums">{date(item.day)}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-bold">
            {showStudent && item.student ? `${item.student.name} · ` : ''}
            {item.topic}
          </span>
          <span className="text-xs text-ink-soft">
            {item.level ? `${item.level} · ` : ''}
            {item.duration} soniya
            {saved ? ' · ✅ tekshirilgan' : ''}
          </span>
        </span>
        <span className="shrink-0 text-right">
          <span className="block font-extrabold text-brand-700 tabular-nums">
            {item.score != null ? `AI ${item.score}/10` : item.status === 'failed' ? '⚠️' : '…'}
          </span>
          {item.teacher_score != null && (
            <span className="block text-xs font-bold text-emerald-700">
              Ustoz {item.teacher_score}/10
            </span>
          )}
        </span>
      </button>
      {open && (
        <div className="mt-3 flex flex-col gap-3 text-sm">
          {showStudent && item.student && (
            <Link
              to={`/admin/s/${schoolId}/students/${item.student.id}`}
              className="text-xs font-bold text-brand-600"
            >
              {item.student.name} {item.student.group ? `(${item.student.group})` : ''} →
            </Link>
          )}
          {item.prompt && <p className="text-xs text-ink-soft">❓ {item.prompt}</p>}
          <Audio schoolId={schoolId} id={item.id} />
          {item.transcript && (
            <p className="rounded-xl bg-white p-3">
              <b>Matni:</b> {item.transcript}
            </p>
          )}
          {fb.summary && <p className="text-ink-soft">🤖 {fb.summary}</p>}
          {Array.isArray(fb.corrections) && fb.corrections.length > 0 && (
            <ul className="list-disc pl-5">
              {fb.corrections.map((c: any, i: number) => (
                <li key={i}>
                  <s className="text-rose-600">{c.original}</s> →{' '}
                  <b className="text-emerald-700">{c.corrected}</b>
                  {c.explanation ? ` — ${c.explanation}` : ''}
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-col gap-2 rounded-2xl bg-brand-50 p-3">
            <p className="font-extrabold">Sizning bahoyingiz</p>
            <div className="flex items-center gap-2">
              <input
                value={score}
                onChange={(e) => setScore(e.target.value.replace(/[^\d.,]/g, '').slice(0, 4))}
                placeholder={item.score != null ? String(item.score) : '0–10'}
                className="w-20 rounded-xl border-2 border-line bg-surface px-2 py-1.5 text-center font-bold"
              />
              <span className="text-ink-soft">/ 10 (ixtiyoriy)</span>
            </div>
            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              rows={3}
              placeholder="O‘quvchiga izoh — u botda xabar bo‘lib boradi…"
              className="rounded-2xl border-2 border-line bg-surface p-3 outline-none focus:border-brand-400"
            />
            <Button className="w-auto self-start py-2" disabled={busy} onClick={() => void save()}>
              {saved ? '✅ Saqlandi — qayta yuborish' : 'Saqlash va o‘quvchiga yuborish'}
            </Button>
            {error && <p className="text-xs text-rose-600">{error}</p>}
          </div>
        </div>
      )}
    </div>
  )
}
