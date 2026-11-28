import { useQuery } from '@tanstack/react-query'

import { api } from '@/lib/api'

export type Component = 'analyzing' | 'comparing' | 'reasoning' | 'conclusion'

export interface CriticalQuestion {
  n: number
  component: Component
  instruction: string
  question: string
  options: string[]
}

export interface CriticalBest {
  score: number
  correct: number
  stars: number
  attempts: number
}

export interface CriticalGame {
  id: number
  title: string
  emoji: string
  units: string
  text: string
  unlocked: boolean
  best: CriticalBest | null
  questions: CriticalQuestion[]
}

export interface CriticalList {
  games: CriticalGame[]
  total_stars: number
  max_stars: number
  total_score: number
  solved: number
  badge: boolean
  seconds_per_question: number
}

export interface CheckResult {
  correct: boolean
  answer: number
  explanation: string
}

export interface FinishResult {
  score: number
  correct: number
  total: number
  stars: number
  components: Record<Component, [number, number]>
  best: CriticalBest
  is_best: boolean
  next_unlocked: boolean
  badge: boolean
}

export interface LeaderRow {
  rank: number
  name: string
  score: number
  stars: number
  me: boolean
}

export const COMPONENT_STYLE: Record<Component, { emoji: string; tone: string }> = {
  analyzing: { emoji: '🔍', tone: 'bg-sky-100 text-sky-700' },
  comparing: { emoji: '⚖️', tone: 'bg-amber-100 text-amber-700' },
  reasoning: { emoji: '🧠', tone: 'bg-fuchsia-100 text-fuchsia-700' },
  conclusion: { emoji: '✅', tone: 'bg-emerald-100 text-emerald-700' },
}

export const criticalKey = ['critical', 'list'] as const

export function useCriticalList() {
  return useQuery({ queryKey: criticalKey, queryFn: () => api<CriticalList>('/critical') })
}

export function useLeaderboard(mode: 'detective' | 'debate' = 'detective') {
  return useQuery({
    queryKey: ['critical', 'leaderboard', mode],
    queryFn: () =>
      api<{ rows: LeaderRow[]; me: LeaderRow | null }>(`/critical/leaderboard?mode=${mode}`),
  })
}
