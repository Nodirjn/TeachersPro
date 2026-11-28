import clsx from 'clsx'
import { Trash2 } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui'
import { put } from '@/lib/api'

import { errorText, field } from './form'

export interface BookQuestion {
  type: 'mcq' | 'true_false' | 'short'
  prompt: string
  options?: string[]
  answer?: number | boolean
  answers?: string[]
  explanation?: string
}

const TYPES: [BookQuestion['type'], string][] = [
  ['mcq', 'Variantli'],
  ['true_false', 'True / False'],
  ['short', 'Qisqa javob'],
]

function blank(type: BookQuestion['type']): BookQuestion {
  if (type === 'mcq') return { type, prompt: '', options: ['', '', ''], answer: 0 }
  if (type === 'true_false') return { type, prompt: '', answer: true }
  return { type, prompt: '', answers: [''] }
}

/** The optional 3–5 question quiz students may take after finishing a book. */
export function BookQuizEditor({
  url,
  initial,
  onDone,
}: {
  url: string
  initial: BookQuestion[]
  onDone(): void
}) {
  const [items, setItems] = useState<BookQuestion[]>(initial.length ? initial : [blank('mcq')])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const update = (i: number, value: Partial<BookQuestion>) =>
    setItems((xs) => xs.map((x, j) => (j === i ? { ...x, ...value } : x)))

  const save = async () => {
    setBusy(true)
    setError('')
    try {
      await put(url, {
        questions: items.map((q) => ({
          ...q,
          options: q.options?.map((o) => o.trim()).filter(Boolean),
          answers: q.answers?.map((a) => a.trim()).filter(Boolean),
        })),
      })
      onDone()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-2xl border-2 border-brand-200 p-4 text-sm">
      <p className="font-extrabold">🧩 Kitob bo‘yicha test (ixtiyoriy, 3–5 savol tavsiya)</p>
      <p className="text-xs text-ink-soft">
        O‘quvchi kitobni tugatgach ko‘radi. Majburiy emas — kitob testsiz ham o‘qilgan hisoblanadi.
      </p>
      {items.map((q, i) => (
        <div key={i} className="flex flex-col gap-2 rounded-2xl bg-brand-50 p-3">
          <div className="flex items-center gap-2">
            <span className="font-bold text-brand-600">{i + 1}.</span>
            <select
              value={q.type}
              onChange={(e) => update(i, blank(e.target.value as BookQuestion['type']))}
              className={clsx(field, 'w-40 py-1.5')}
            >
              {TYPES.map(([t, l]) => (
                <option key={t} value={t}>
                  {l}
                </option>
              ))}
            </select>
            <button
              type="button"
              aria-label="Savolni o‘chirish"
              onClick={() => setItems((xs) => xs.filter((_, j) => j !== i))}
              className="ml-auto text-rose-600"
            >
              <Trash2 size={16} />
            </button>
          </div>
          <input
            value={q.prompt}
            onChange={(e) => update(i, { prompt: e.target.value })}
            placeholder="Savol (inglizcha)"
            className={field}
          />
          {q.type === 'mcq' &&
            q.options!.map((o, k) => (
              <label key={k} className="flex items-center gap-2">
                <input
                  type="radio"
                  checked={q.answer === k}
                  onChange={() => update(i, { answer: k })}
                  title="To‘g‘ri javob"
                />
                <input
                  value={o}
                  onChange={(e) =>
                    update(i, { options: q.options!.map((x, j) => (j === k ? e.target.value : x)) })
                  }
                  placeholder={`${k + 1}-variant`}
                  className={clsx(field, 'py-1.5')}
                />
              </label>
            ))}
          {q.type === 'true_false' && (
            <div className="flex gap-2">
              {[true, false].map((v) => (
                <button
                  key={String(v)}
                  type="button"
                  onClick={() => update(i, { answer: v })}
                  className={clsx(
                    'rounded-full px-4 py-1.5 font-bold',
                    q.answer === v ? 'bg-brand-500 text-white' : 'bg-white',
                  )}
                >
                  {v ? 'True' : 'False'}
                </button>
              ))}
            </div>
          )}
          {q.type === 'short' && (
            <input
              value={(q.answers ?? []).join(' | ')}
              onChange={(e) => update(i, { answers: e.target.value.split('|') })}
              placeholder="To‘g‘ri javob(lar), | bilan ajrating: autumn | fall"
              className={field}
            />
          )}
          <input
            value={q.explanation ?? ''}
            onChange={(e) => update(i, { explanation: e.target.value })}
            placeholder="Izoh (javobdan keyin chiqadi, ixtiyoriy)"
            className={clsx(field, 'py-1.5 text-xs')}
          />
        </div>
      ))}
      {items.length < 10 && (
        <button
          type="button"
          onClick={() => setItems((xs) => [...xs, blank('mcq')])}
          className="self-start font-bold text-brand-600"
        >
          + Savol qo‘shish
        </button>
      )}
      {error && <p className="text-rose-600">{error}</p>}
      <div className="flex gap-2">
        <Button className="w-auto py-2" disabled={busy} onClick={() => void save()}>
          Saqlash
        </Button>
        <Button variant="soft" className="w-auto py-2" onClick={onDone}>
          Yopish
        </Button>
      </div>
    </div>
  )
}
