import { useQuery } from '@tanstack/react-query'

import { api } from '@/lib/api'
import { playClip, preload } from '@/lib/audio'

import type { Form, Level, Status, Verb, VerbData } from './logic'

export * from './logic'

export interface Dashboard {
  total: number
  counts: Record<Status, number>
  learned: number
  remaining: number
  accuracy: number | null
  answers: number
  xp: { total: number; today: number; goal: number }
  goal_options: number[]
  streak: { current: number; longest: number; today: boolean }
  week: { day: string; xp: number; active: boolean; future: boolean }[]
  levels: { level: Level; total: number; mastered: number; percent: number }[]
  challenge: { title: string; goal: number; value: number; done: boolean; ends: string }
  difficult: { verb: string; mastery: number; wrong: number; correct: number }[]
  due: number
  recommend: string
  progress: Record<
    string,
    {
      status: Status
      mastery: number
      correct: number
      wrong: number
      box: number
      last_reviewed: string | null
      next_review: string | null
    }
  >
  badges: { code: string; icon: string; title: string; text: string; earned_at: string | null }[]
  new_badges: { code: string; icon: string; title: string }[]
}

export const verbKeys = {
  data: ['verbs', 'data'] as const,
  dashboard: ['verbs', 'dashboard'] as const,
}

export const useVerbData = () =>
  useQuery({
    queryKey: verbKeys.data,
    queryFn: () => api<VerbData>('/verbs'),
    staleTime: Infinity,
  })

export const useDashboard = () =>
  useQuery({ queryKey: verbKeys.dashboard, queryFn: () => api<Dashboard>('/verbs/dashboard') })

export const STATUS: Record<Status, { label: string; tone: string }> = {
  new: { label: 'Yangi', tone: 'bg-sky-100 text-sky-700' },
  learning: { label: "O'rganilmoqda", tone: 'bg-amber-100 text-amber-700' },
  familiar: { label: 'Tanish', tone: 'bg-violet-100 text-violet-700' },
  mastered: { label: 'Yodlangan', tone: 'bg-emerald-100 text-emerald-700' },
}

const API = `${import.meta.env.VITE_API_URL ?? ''}/api/v1`

type Part = Form | 'ex0' | 'ex1' | 'ex2'

export function clipUrl(verb: Verb, part: Part): string {
  return `${API}/tts/verb/${encodeURIComponent(verb.id)}/${part}.mp3`
}

/** Says a verb form or an example (server voice; the phone's voice if that fails). */
export function say(verb: Verb, part: Part): void {
  const text = part.startsWith('ex') ? verb.examples[Number(part[2])].text : verb[part as Form]
  void playClip(clipUrl(verb, part), text)
}

/** Load the three forms (and examples) before the student taps them. */
export function preloadVerb(verb: Verb, examples = false): void {
  const parts: Part[] = examples ? ['v1', 'v2', 'v3', 'ex0', 'ex1', 'ex2'] : ['v1', 'v2', 'v3']
  preload(parts.map((p) => clipUrl(verb, p)))
}
