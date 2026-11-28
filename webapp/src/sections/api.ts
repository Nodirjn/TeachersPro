import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import type { Answer, CheckResult, Item } from '@/grammar/api'
import { api, post } from '@/lib/api'

export interface ResourceItem {
  id: number
  title: string
  description: string
  kind: 'link' | 'video' | 'audio' | 'pdf' | 'note'
  url: string
  body: string
  tag: string
}

export interface PracticeSetCard {
  id: number
  title: string
  description: string
  skill: string
  level: string
  group: string
  questions: number
  best: number | null
  attempts: number
}

export interface PracticeSetDetail {
  id: number
  title: string
  description: string
  skill: string
  questions: Item[]
}

export interface PracticeOutcome {
  score: number
  best: number
  attempts: number
  results: CheckResult[]
}

export interface MarathonTask {
  kind: 'text' | 'link' | 'practice'
  label: string
  url?: string
  set_id?: number
}

export interface MarathonDay {
  day: number
  title: string
  tasks: MarathonTask[]
  locked: boolean
  done: boolean
}

export interface Marathon {
  id: number
  title: string
  description: string
  prize: string
  day_points: number
  total_days: number
  participants: number
  joined: boolean
  joined_on: string | null
  completed: number
  days?: MarathonDay[]
  kind: 'tasks' | 'streak' | 'points' | 'collection'
  rules: { days?: number; start?: string; collection_id?: number }
  ends: string | null
  goal: number
  mine: number
  standings: { user_id: number; name: string; value: number; me: boolean }[]
}

export interface Leaderboard {
  period: 'week' | 'month' | 'all'
  rows: { rank: number; name: string; points: number; me: boolean }[]
  me: { rank: number; name: string; points: number } | null
}

export const useResources = () =>
  useQuery({ queryKey: ['resources'], queryFn: () => api<ResourceItem[]>('/resources') })

export const usePracticeSets = (enabled = true) =>
  useQuery({
    queryKey: ['practice', 'sets'],
    queryFn: () => api<PracticeSetCard[]>('/practice/sets'),
    enabled,
  })

export const usePracticeSet = (id: number) =>
  useQuery({
    queryKey: ['practice', 'set', id],
    queryFn: () => api<PracticeSetDetail>(`/practice/sets/${id}`),
    staleTime: Infinity, // keep the shuffled word order while answering
  })

export function useSubmitPracticeSet(id: number) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (answers: Record<string, Answer>) =>
      post<PracticeOutcome>(`/practice/sets/${id}/submit`, { answers }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['practice', 'sets'] })
      void client.invalidateQueries({ queryKey: ['leaderboard'] })
    },
  })
}

export const useMarathons = () =>
  useQuery({ queryKey: ['marathons'], queryFn: () => api<Marathon[]>('/marathons') })

export const useMarathon = (id: number) =>
  useQuery({ queryKey: ['marathon', id], queryFn: () => api<Marathon>(`/marathons/${id}`) })

export function useMarathonAction(id: number) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (action: { kind: 'join' } | { kind: 'done'; day: number }) =>
      post<Marathon>(
        action.kind === 'join'
          ? `/marathons/${id}/join`
          : `/marathons/${id}/days/${action.day}/done`,
        {},
      ),
    onSuccess: (data) => {
      client.setQueryData(['marathon', id], data)
      void client.invalidateQueries({ queryKey: ['marathons'] })
      void client.invalidateQueries({ queryKey: ['leaderboard'] })
    },
  })
}

export const useLeaderboard = (period: Leaderboard['period'] | null) =>
  useQuery({
    queryKey: ['leaderboard', period],
    queryFn: () => api<Leaderboard>(`/leaderboard${period ? `?period=${period}` : ''}`),
  })
