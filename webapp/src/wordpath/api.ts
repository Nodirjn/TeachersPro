import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'

import { api, post } from '@/lib/api'

import type { PathWord } from './logic'

export const PATH_DECK = 'beginner1000'

export interface PathState {
  deck: string
  title: string
  total_days: number
  words_per_day: number
  total_words: number
  learned: number
  current_day: number
  can_start_new: boolean
  finished: boolean
  streak: number
  premium: boolean
  completed: { day: number; correct: number; total: number }[]
  topics: { name: string; total: number; learned: number }[]
}

export interface PathSession {
  day: number
  is_new: boolean
  word_ids: number[]
  review_ids: number[]
  premium: boolean
}

export function usePathState() {
  return useQuery({ queryKey: ['path', 'state'], queryFn: () => api<PathState>('/path') })
}

export function usePathWords() {
  return useQuery({
    queryKey: ['vocab', PATH_DECK, 'words'],
    queryFn: async () => (await api<{ words: PathWord[] }>(`/vocab/${PATH_DECK}`)).words,
    staleTime: Infinity,
  })
}

export function usePathSession(day: number) {
  return useQuery({
    queryKey: ['path', 'day', day],
    queryFn: () => api<PathSession>(`/path/days/${day}`),
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  })
}

export function useCompleteDay() {
  const client = useQueryClient()
  return useCallback(
    async (day: number, correct: number, total: number) => {
      const state = await post<PathState>(`/path/days/${day}/complete`, { correct, total })
      client.setQueryData(['path', 'state'], state)
      return state
    },
    [client],
  )
}

/** Sends answers so the review picks up the words a student keeps missing. */
export function sendAnswers(answers: { word_id: number; correct: boolean }[]): void {
  for (let i = 0; i < answers.length; i += 200) {
    void post('/vocab/answers', { answers: answers.slice(i, i + 200) }, { keepalive: true }).catch(
      () => undefined,
    )
  }
}
