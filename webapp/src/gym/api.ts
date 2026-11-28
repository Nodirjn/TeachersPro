import { useQuery } from '@tanstack/react-query'

import { api } from '@/lib/api'

export type ActivityKey =
  | 'why_ladder'
  | 'argument_builder'
  | 'example_hunter'
  | 'three_reasons'
  | 'reason_ranking'
  | 'missing_link'
  | 'five_perspectives'
  | 'argument_auction'
  | 'weak_argument'

export type Level = 'beginner' | 'intermediate' | 'advanced'
export type Status = 'relevant' | 'needs_development' | 'reconsider'

export const LEVELS: Level[] = ['beginner', 'intermediate', 'advanced']
export const DIMENSIONS = [
  'relevance',
  'reasoning',
  'explanation',
  'example',
  'coherence',
  'evaluation',
] as const

export const ACTIVITY_EMOJI: Record<ActivityKey, string> = {
  why_ladder: '🪜',
  argument_builder: '🧱',
  example_hunter: '🔎',
  three_reasons: '3️⃣',
  reason_ranking: '📊',
  missing_link: '🔗',
  five_perspectives: '🖐️',
  argument_auction: '🪙',
  weak_argument: '🕳️',
}

export interface SetSummary {
  id: string
  title: string
  topic: string
  level: Level
  grades: number[]
  done?: boolean
}

export interface ActivityCard {
  key: ActivityKey
  number: number
  title: string
  dimensions: string[]
  sets: SetSummary[]
  attempts: number
  best: number | null
  sets_done: number
}

export interface Assignment {
  id: number
  activity: ActivityKey
  activity_title: string
  set_id: string | null
  level: Level | null
  note: string
  due: string | null
  done?: boolean
}

export interface GymHome {
  activities: ActivityCard[]
  assignments: Assignment[]
  progress: {
    completed: number
    total_activities: number
    attempts: number
    average: number | null
    level: Level
  }
  is_teacher: boolean
}

export interface FeedbackItem {
  key: string
  label: string
  status: Status
  message: string
  original: boolean
  teacher?: boolean
  [extra: string]: unknown
}

export interface Attempt {
  id: number
  activity: ActivityKey
  activity_title: string
  set_id: string
  set_title: string
  level: Level
  score: number
  scores: Record<string, number>
  needs_review: boolean
  reviewed: boolean
  teacher_comment: string
  created_at: string | null
  answers?: Record<string, unknown>
  feedback?: FeedbackItem[]
  reveal?: Record<string, unknown> | null
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  set?: any
}

export interface Badge {
  key: string
  emoji: string
  title: string
  text: string
  earned: boolean
}

export interface Progress {
  completed: number
  total_activities: number
  attempts: number
  average: number | null
  dimensions: Record<string, number>
  strongest: string[]
  improve: string[]
  level: Level
  badges: Badge[]
  activities: Record<ActivityKey, { attempts: number; best: number | null; sets_done: number }>
  history?: Attempt[]
}

export const gymKey = ['gym', 'home'] as const

export function useGymHome() {
  return useQuery({ queryKey: gymKey, queryFn: () => api<GymHome>('/gym') })
}

export function useGymProgress() {
  return useQuery({ queryKey: ['gym', 'progress'], queryFn: () => api<Progress>('/gym/progress') })
}

export function useGymSet(activity: string, setId: string) {
  return useQuery({
    queryKey: ['gym', 'set', activity, setId],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    queryFn: () => api<any>(`/gym/sets/${activity}/${setId}`),
    staleTime: Infinity,
  })
}

export function useAttempt(id: number | null) {
  return useQuery({
    queryKey: ['gym', 'attempt', id],
    queryFn: () => api<Attempt>(`/gym/attempts/${id}`),
    enabled: id !== null,
  })
}
