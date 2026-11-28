import { useQuery, useQueryClient } from '@tanstack/react-query'
import { BookmarkPlus, Check, Volume2, X } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Spinner } from '@/components/ui'
import { api, ApiError, post } from '@/lib/api'

import { extKeys, lookupClip, sayWord, type Lookup } from './extensive'
import { preload } from '@/lib/audio'

/** Tap-to-translate: a small sheet over the page; the reader stays where it is. */
export function WordPopup({
  word,
  context,
  materialId,
  onClose,
}: {
  word: string
  context: string
  materialId: number
  onClose(): void
}) {
  const client = useQueryClient()
  const query = useQuery({
    queryKey: ['extensive', 'lookup', word.toLowerCase()],
    queryFn: () =>
      api<Lookup>(
        `/extensive/lookup?word=${encodeURIComponent(word)}&context=${encodeURIComponent(context.slice(0, 280))}`,
      ),
    retry: false,
    staleTime: Infinity,
  })
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const data = query.data
  useEffect(() => {
    if (data) preload([lookupClip(data.id)])
  }, [data])
  const isSaved = saved || Boolean(data?.saved)

  const save = async () => {
    if (!data) return
    setBusy(true)
    try {
      await post('/extensive/words', { lookup_id: data.id, material_id: materialId })
      setSaved(true)
      void client.invalidateQueries({ queryKey: extKeys.words })
      void client.invalidateQueries({ queryKey: extKeys.stats })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center" onClick={onClose}>
      <div
        role="dialog"
        aria-label={`Meaning of ${word}`}
        onClick={(e) => e.stopPropagation()}
        className="card m-3 mb-[max(0.75rem,env(safe-area-inset-bottom))] w-full max-w-md p-4 shadow-2xl ring-1 ring-line"
      >
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-baseline gap-x-2 text-xl font-extrabold">
              {data?.word ?? word}
              {data?.phonetic && (
                <span className="text-sm font-semibold text-ink-soft">{data.phonetic}</span>
              )}
              {data?.pos && (
                <span className="rounded-md bg-brand-100 px-1.5 text-xs font-bold text-brand-700">
                  {data.pos}
                </span>
              )}
            </p>
            {data && data.form !== data.word && (
              <p className="text-xs text-ink-soft">in the text: “{data.form}”</p>
            )}
          </div>
          {data && (
            <button
              type="button"
              aria-label="Listen"
              onClick={() => sayWord(data.id, data.word)}
              className="grid size-9 place-items-center rounded-full bg-brand-50 text-brand-700"
            >
              <Volume2 size={18} />
            </button>
          )}
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="grid size-9 place-items-center rounded-full text-ink-soft"
          >
            <X size={18} />
          </button>
        </div>

        {query.isPending ? (
          <div className="py-4">
            <Spinner />
          </div>
        ) : query.error ? (
          <p className="py-3 text-sm text-ink-soft">
            {query.error instanceof ApiError && query.error.status === 404
              ? 'No meaning found for this word. Try guessing it from the sentence!'
              : 'Could not load the meaning. Check your connection.'}
          </p>
        ) : (
          data && (
            <div className="mt-2 flex flex-col gap-2 text-sm">
              {data.uzbek && <p className="text-base font-bold text-brand-700">🇺🇿 {data.uzbek}</p>}
              {data.definition && <p>{data.definition}</p>}
              {data.example && <p className="text-ink-soft italic">“{data.example}”</p>}
              <button
                type="button"
                disabled={busy || isSaved}
                onClick={() => void save()}
                className="mt-1 flex items-center justify-center gap-2 rounded-full bg-brand-500 py-2.5 font-bold text-white disabled:bg-emerald-500"
              >
                {isSaved ? (
                  <>
                    <Check size={18} /> In My Vocabulary
                  </>
                ) : (
                  <>
                    <BookmarkPlus size={18} /> Save to My Vocabulary
                  </>
                )}
              </button>
              <p className="text-center text-[11px] text-ink-soft">
                Tip: you don’t need every word — keep reading and enjoy the story.
              </p>
            </div>
          )
        )}
      </div>
    </div>
  )
}
