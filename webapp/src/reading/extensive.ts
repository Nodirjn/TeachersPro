import { useQuery } from '@tanstack/react-query'

import { api } from '@/lib/api'
import { playClip, speakOnDevice } from '@/lib/audio'

export interface BadgeInfo {
  code: string
  icon: string
  title: string
  text: string
  group: 'streak' | 'books' | 'time' | 'words' | 'reflect'
  earned_at: string | null
}

export interface DayInfo {
  day: string
  seconds: number
  active: boolean
  goal: boolean
  future: boolean
}

export interface Stats {
  today: {
    seconds: number
    pages: number
    goal_minutes: number
    goal_pages: number | null
    percent: number
    done: boolean
  }
  streak: { current: number; longest: number; today_counted: boolean; next_badge: number | null }
  week: DayInfo[]
  week_goal_days: number
  four_weeks_goal_days: number
  goal_options: number[]
  badges: BadgeInfo[]
  new_badges: { code: string; icon: string; title: string }[]
  totals: Record<string, number>
  words: { total: number; due: number }
  continue: {
    assignment_id: number
    material_id: number
    title: string
    page: number
    status: string
  } | null
}

export interface MonthData {
  month: string
  today: string
  days: { day: string; seconds: number; pages: number; sessions: number; active: boolean }[]
  active_days: number
  seconds: number
  sessions: number
  pages: number
  weeks: { week: number; seconds: number }[]
}

export interface Lookup {
  id: number
  word: string
  form: string
  pos: string
  phonetic: string
  definition: string
  uzbek: string
  example: string
  source: 'ai' | 'list'
  saved: boolean
}

export type WordStatus = 'new' | 'learning' | 'familiar' | 'mastered'

export interface BankWord {
  id: number
  word: string
  pos: string
  phonetic: string
  definition: string
  uzbek: string
  example: string
  list: string
  status: WordStatus
  box: number
  due: string | null
  reviews: number
  correct: number
  lookup_id: number | null
  created_at: string | null
}

export interface Note {
  id: number
  material_id: number
  title: string
  page: number
  kind: 'bookmark' | 'highlight'
  quote: string
  note: string
  span: [number, number] | null
  updated_at: string | null
}

export interface Journal {
  material_id: number
  title: string
  questions: string[]
  answers: Record<string, string>
  feedback: {
    summary_uz: string
    grammar: { wrong: string; right: string; why_uz: string }[]
    vocabulary: string[]
    clarity_uz: string
  } | null
  updated_at: string | null
}

export interface QuizQuestion {
  id: string
  type: 'mcq' | 'true_false' | 'short'
  prompt: string
  options?: string[]
}

export interface AfterBook {
  finished: boolean
  journal: Journal
  quiz: QuizQuestion[]
  quiz_result: { best: number; last: number; attempts: number } | null
}

export const STATUS_INFO: Record<WordStatus, { label: string; tone: string }> = {
  new: { label: 'New', tone: 'bg-sky-100 text-sky-700' },
  learning: { label: 'Learning', tone: 'bg-amber-100 text-amber-700' },
  familiar: { label: 'Familiar', tone: 'bg-violet-100 text-violet-700' },
  mastered: { label: 'Mastered', tone: 'bg-emerald-100 text-emerald-700' },
}

export const extKeys = {
  stats: ['extensive', 'stats'] as const,
  words: ['extensive', 'words'] as const,
  notes: (material?: number) => ['extensive', 'notes', material ?? 'all'] as const,
  journal: ['extensive', 'journal'] as const,
  after: (material: number) => ['extensive', 'after', material] as const,
  month: (month: string) => ['extensive', 'month', month] as const,
}

export const useStats = () =>
  useQuery({ queryKey: extKeys.stats, queryFn: () => api<Stats>('/extensive/stats') })

export const useWords = () =>
  useQuery({
    queryKey: extKeys.words,
    queryFn: () =>
      api<{
        words: BankWord[]
        counts: Record<WordStatus, number>
        due: number
        lists: string[]
      }>('/extensive/words'),
  })

export const useNotes = (material?: number) =>
  useQuery({
    queryKey: extKeys.notes(material),
    queryFn: () => api<Note[]>(`/extensive/notes${material ? `?material_id=${material}` : ''}`),
  })

export const useMonth = (month: string) =>
  useQuery({
    queryKey: extKeys.month(month),
    queryFn: () => api<MonthData>(`/extensive/calendar${month ? `?month=${month}` : ''}`),
  })

const API = `${import.meta.env.VITE_API_URL ?? ''}/api/v1`

export const lookupClip = (lookupId: number) => `${API}/tts/lookup/${lookupId}.mp3`

/** Pronunciation of a looked-up word (server voice, the phone's voice as a fallback). */
export function sayWord(lookupId: number | null, text: string): void {
  if (!lookupId) {
    void speakOnDevice(text)
    return
  }
  void playClip(lookupClip(lookupId), text)
}

export function mins(seconds: number): string {
  const m = Math.round(seconds / 60)
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`
}
