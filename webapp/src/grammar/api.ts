import { useQuery } from '@tanstack/react-query'

import { api } from '@/lib/api'

export interface TestResult {
  best: number
  last: number
  attempts: number
  passed: boolean
}

export interface Overview {
  title: string
  mixed_count: number
  units: {
    unit: number
    title: string
    practice: number
    passed_topics: number
    test: TestResult | null
    topics: { id: string; title: string; exercises: number; test: TestResult | null }[]
  }[]
}

export type Item =
  | { id: string; type: 'mcq'; question: string; options: string[] }
  | { id: string; type: 'gap_fill'; sentence: string; gaps: number }
  | { id: string; type: 'error_correction'; sentence: string; words: string[]; options: string[] }
  | { id: string; type: 'transformation'; instruction: string; source: string }
  | { id: string; type: 'word_order'; words: string[] }
  | {
      id: string
      type: 'text_gap'
      instruction: string
      text: string
      gaps: { n: number; hint: string }[]
      explanation?: string
    }
  | {
      id: string
      type: 'dialogue_gap'
      instruction: string
      lines: { speaker: string; text: string }[]
      gaps: { n: number; hint: string }[]
      explanation?: string
    }

/** What the student entered: a string, an error-correction pair or gap answers. */
export type Answer = string | { word: number | null; option: string } | Record<string, string>

export interface CheckResult {
  id: string
  correct: boolean
  score: number
  solution: string | { error_word: string; answer: string } | Record<string, string>
  explanation: string
  feedback: string | null
  found?: boolean
  fixed?: boolean
  span?: [number, number] | null
  gaps?: Record<string, boolean>
}

export interface Topic {
  id: string
  title: string
  unit: number
  unit_title: string
  lesson: { formula?: string; explanation_uz?: string; examples?: string[] }
  exercises: Item[]
  mini_test: { question_count: number; pass_percent: number }
  test: TestResult | null
  prev: string | null
  next: string | null
}

export interface UnitDetail {
  unit: number
  title: string
  topics: { id: string; title: string; test: TestResult | null }[]
  practice: Item[]
  mini_test: { question_count: number; pass_percent: number }
  test: TestResult | null
}

export interface Test {
  kind: 'topic' | 'unit' | 'mixed'
  ref: string
  pass_percent: number
  questions: Item[]
}

export interface TestOutcome {
  score: number
  correct: number
  total: number
  passed: boolean
  pass_percent: number
  best: number
  results: CheckResult[]
}

export const useGrammar = () =>
  useQuery({ queryKey: ['grammar'], queryFn: () => api<Overview>('/grammar') })

export const useTopic = (id: string) =>
  useQuery({
    queryKey: ['grammar', 'topic', id],
    queryFn: () => api<Topic>(`/grammar/topics/${id}`),
  })

export const useUnit = (n: number) =>
  useQuery({
    queryKey: ['grammar', 'unit', n],
    queryFn: () => api<UnitDetail>(`/grammar/units/${n}`),
  })

/** Has the student given an answer at all (so "Check" can be pressed)? */
export function answered(item: Item, value: Answer | undefined): boolean {
  if (value === undefined) return false
  if (item.type === 'error_correction') {
    const v = value as { word: number | null; option: string }
    return v.word !== null && Boolean(v.option)
  }
  if (item.type === 'text_gap' || item.type === 'dialogue_gap') {
    const v = value as Record<string, string>
    return item.gaps.some((g) => (v[String(g.n)] ?? '').trim())
  }
  return typeof value === 'string' && value.trim().length > 0
}

export const GAP_JOIN = '\u001f'

/** The answer as the server expects it (gap parts are joined with spaces). */
export function toPayload(item: Item, value: Answer | undefined): Answer {
  if (value === undefined) return item.type === 'error_correction' ? { word: null, option: '' } : ''
  if (item.type === 'gap_fill' && typeof value === 'string')
    return value
      .split(GAP_JOIN)
      .map((p) => p.trim())
      .join(' ')
  return value
}
