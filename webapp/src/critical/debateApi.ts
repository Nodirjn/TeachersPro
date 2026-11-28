import { useQuery } from '@tanstack/react-query'

import { api } from '@/lib/api'

import type { CriticalBest } from './api'

export type Side = 'for' | 'against' | 'irrelevant'
export type Stage = 'sort' | 'evidence' | 'conclusion'

export interface Debate {
  id: number
  title: string
  emoji: string
  units: string
  motion: string
  unlocked: boolean
  best: CriticalBest | null
  statements: { n: number; text: string }[]
  evidence: { question: string; options: string[] }
  conclusion: { question: string; options: string[] }
}

export interface DebateList {
  debates: Debate[]
  total_stars: number
  max_stars: number
  total_score: number
  solved: number
  max_score: number
}

export interface DebateCheck {
  correct: boolean
  answer: Side | number
  why: string
  why_picked: string
}

export interface DebateFinish {
  score: number
  max_score: number
  stars: number
  parts: Record<Stage, [number, number]>
  best: CriticalBest
  is_best: boolean
  next_unlocked: boolean
  all_done: boolean
}

export const SIDE_STYLE: Record<Side, { emoji: string; tone: string }> = {
  for: { emoji: '👍', tone: 'border-emerald-300 bg-emerald-50 text-emerald-800' },
  against: { emoji: '👎', tone: 'border-rose-300 bg-rose-50 text-rose-800' },
  irrelevant: { emoji: '🚫', tone: 'border-line bg-surface text-ink-soft' },
}

export const debateKey = ['debate', 'list'] as const

export function useDebates() {
  return useQuery({ queryKey: debateKey, queryFn: () => api<DebateList>('/debate') })
}
