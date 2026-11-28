import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef } from 'react'

import { api, post } from '@/lib/api'

import { prepareWord, type RawWord, type StatsMap, type Word, type WordStats } from './logic'

export const DECK = 'enterprise3'
const progressKey = ['vocab', DECK, 'progress'] as const

interface DeckResponse {
  deck: string
  title: string
  words: RawWord[]
}

export function useDeck() {
  const query = useQuery({
    queryKey: ['vocab', DECK, 'words'],
    queryFn: () => api<DeckResponse>(`/vocab/${DECK}`),
    staleTime: Infinity,
  })
  const words = useMemo<Word[]>(() => query.data?.words.map(prepareWord) ?? [], [query.data])
  return { ...query, words, title: query.data?.title ?? 'Enterprise 3' }
}

export function useWordStats() {
  const query = useQuery({
    queryKey: progressKey,
    queryFn: async () => (await api<{ words: StatsMap }>(`/vocab/${DECK}/progress`)).words,
  })
  return { ...query, stats: query.data ?? {} }
}

const FLUSH_AT = 5
const FLUSH_AFTER_MS = 4000

/**
 * Records answers: updates the local progress at once and sends them to the
 * server in small batches, so a closed app loses at most a few seconds.
 */
export function useAnswerRecorder() {
  const client = useQueryClient()
  const queue = useRef<{ word_id: number; correct: boolean }[]>([])
  const timer = useRef<number | undefined>(undefined)

  const flush = useCallback(() => {
    window.clearTimeout(timer.current)
    if (!queue.current.length) return
    const answers = queue.current.splice(0)
    void post('/vocab/answers', { answers }, { keepalive: true }).catch(() => {
      queue.current.unshift(...answers) // try again with the next batch
    })
  }, [])

  const record = useCallback(
    (word: Word, correct: boolean) => {
      client.setQueryData<StatsMap>(progressKey, (old = {}) => {
        const [seen, right, wrong, streak]: WordStats = old[word.id] ?? [0, 0, 0, 0]
        const next: WordStats = correct
          ? [seen + 1, right + 1, wrong, streak + 1]
          : [seen + 1, right, wrong + 1, 0]
        return { ...old, [word.id]: next }
      })
      queue.current.push({ word_id: word.id, correct })
      if (queue.current.length >= FLUSH_AT) flush()
      else {
        window.clearTimeout(timer.current)
        timer.current = window.setTimeout(flush, FLUSH_AFTER_MS)
      }
    },
    [client, flush],
  )

  useEffect(() => {
    const onHide = () => document.visibilityState === 'hidden' && flush()
    document.addEventListener('visibilitychange', onHide)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      flush()
    }
  }, [flush])

  return { record, flush }
}
