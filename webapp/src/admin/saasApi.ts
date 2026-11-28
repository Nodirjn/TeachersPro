import { useQuery } from '@tanstack/react-query'

import { api } from '@/lib/api'

import type { School } from './api'

export interface Catalog {
  ui: { code: string; name: string }[]
  target: { code: string; name: string; tts: string; script: string; rtl: boolean }[]
}

export interface Profile extends School {
  target_language: string
  ui_languages: string[]
  default_language: string
  modules: Record<string, boolean>
  module_names: Record<string, string>
  always_on: string[]
  leaderboard_period: 'week' | 'month' | 'all'
  setup_done: boolean
  billing_exempt: boolean
  catalog: Catalog
}

export interface ProductState {
  state: 'active' | 'grace' | 'suspended' | 'unpaid' | 'off' | 'exempt'
  usable: boolean
  paid_until: string | null
  days_left: number | null
  grace_ends: string | null
  enabled?: boolean
}

export interface Invoice {
  id: number
  number: string
  school_id: number
  product: 'setup' | 'platform' | 'ai'
  months: number
  amount: number
  currency: string
  status: 'open' | 'pending_review' | 'paid' | 'rejected' | 'void'
  method: string
  receipt_note: string
  failure: string
  provider_ref: string
  created_at: string | null
  paid_at: string | null
}

export interface Billing {
  exempt: boolean
  setup_paid: boolean
  platform: ProductState
  ai: ProductState & { enabled: boolean }
  invoices: Invoice[]
  prices: { setup: number; platform: number; ai: number }
  grace_days: number
  payments_mode: 'mock' | 'manual'
  test_cards: string[]
  now: string
  clock_offset_days: number
}

export interface Console {
  schools: {
    id: number
    name: string
    active: boolean
    exempt: boolean
    setup_paid: boolean
    platform: ProductState
    ai: ProductState
  }[]
  pending: Invoice[]
  recent: Invoice[]
  revenue: number
  prices: { setup: number; platform: number; ai: number }
  now: string
  clock_offset_days: number
  clock_available: boolean
}

export interface Question {
  id?: string
  type: 'mcq' | 'gap_fill' | 'error_correction' | 'transformation' | 'word_order'
  question?: string
  options?: string[]
  answer?: string
  answers?: string[]
  sentence?: string
  error_word?: string
  instruction?: string
  source?: string
  words?: string[]
  explanation_uz?: string
}

export interface PracticeSet {
  id: number
  title: string
  description: string
  skill: string
  level: string
  group: string
  published: boolean
  count: number
  students: number
  average: number | null
  questions?: Question[]
}

export interface MarathonTask {
  kind: 'text' | 'link' | 'practice'
  label: string
  url?: string
  set_id?: number
}

export interface Marathon {
  id: number
  title: string
  description: string
  prize: string
  day_points: number
  published: boolean
  participants: number
  kind: MarathonKind
  rules: { days?: number; start?: string; collection_id?: number }
  days: { day: number; title: string; tasks: MarathonTask[] }[]
}

export type MarathonKind = 'tasks' | 'streak' | 'points' | 'collection'

// --- Collections: the section builder -------------------------------------------------------

export type CollectionKind = 'word_path' | 'word_units' | 'forms' | 'embed'
export type GameId = 'flashcards' | 'quiz' | 'reverse' | 'match' | 'typing'

export interface AdminCollection {
  id: number
  kind: CollectionKind
  title: string
  subtitle: string
  description: string
  icon: string
  color: string
  skill: string
  placement: 'practice' | 'games' | 'both' | 'course'
  course_id: number | null
  published: boolean
  games: GameId[]
  form_names: string[]
  url: string
  battle: boolean
  items: number
  groups: number
  learners: number
  per_day: number
  position: number
}

export interface CollectionsMeta {
  templates: { kind: CollectionKind; icon: string; title: string; example: string; text: string }[]
  kinds: Record<CollectionKind, { columns: string[]; required: string[]; games: GameId[] }>
  icons: string[]
  placements: string[]
}

export type CollectionRow = Record<string, string>

export const useCollections = (schoolId: number) =>
  useQuery({
    queryKey: ['admin', 'collections', schoolId],
    queryFn: () => api<AdminCollection[]>(`/admin/schools/${schoolId}/collections`),
  })

export const useCollectionsMeta = (schoolId: number) =>
  useQuery({
    queryKey: ['admin', 'collections-meta', schoolId],
    queryFn: () => api<CollectionsMeta>(`/admin/schools/${schoolId}/collections/meta`),
    staleTime: Infinity,
  })

export const useCollectionRows = (schoolId: number, id: number | null) =>
  useQuery({
    queryKey: ['admin', 'collection-items', schoolId, id],
    queryFn: () =>
      api<(CollectionRow & { id: number; group: number; forms?: string[] })[]>(
        `/admin/schools/${schoolId}/collections/${id}/items`,
      ),
    enabled: id !== null,
  })

export interface Lead {
  id: number
  audience: 'tutor' | 'center' | 'university'
  name: string
  organisation: string
  contact: string
  telegram_id: number | null
  students: string
  school_id: number | null
  note: string
  created_at: string | null
}

export const useLeads = (enabled: boolean) =>
  useQuery({ queryKey: ['admin', 'leads'], queryFn: () => api<Lead[]>('/public/leads'), enabled })

export interface Resource {
  id: number
  title: string
  description: string
  kind: 'link' | 'video' | 'audio' | 'pdf' | 'note'
  url: string
  body: string
  tag: string
  published: boolean
  position: number
}

export interface Templates {
  courses: { key: string; title: string; description: string; units: string[]; lessons: string[] }[]
  marathons: { key: string; days: number; title: string; tasks: string[] }[]
  tips: Record<'daily_task' | 'marathons' | 'practice', string[]>
  question_types: Record<string, string>
}

export const useProfile = (schoolId: number) =>
  useQuery({
    queryKey: ['admin', 'profile', schoolId],
    queryFn: () => api<Profile>(`/admin/schools/${schoolId}/profile`),
  })

export const useBilling = (schoolId: number) =>
  useQuery({
    queryKey: ['admin', 'billing', schoolId],
    queryFn: () => api<Billing>(`/admin/schools/${schoolId}/billing`),
  })

export const useConsole = (enabled: boolean) =>
  useQuery({
    queryKey: ['admin', 'console'],
    queryFn: () => api<Console>('/admin/billing'),
    enabled,
  })

export const useTemplates = () =>
  useQuery({
    queryKey: ['admin', 'templates'],
    queryFn: () => api<Templates>('/admin/templates'),
    staleTime: Infinity,
  })

export const usePracticeSets = (schoolId: number) =>
  useQuery({
    queryKey: ['admin', 'practice', schoolId],
    queryFn: () => api<PracticeSet[]>(`/admin/schools/${schoolId}/practice-sets`),
  })

export const useMarathons = (schoolId: number) =>
  useQuery({
    queryKey: ['admin', 'marathons', schoolId],
    queryFn: () => api<Marathon[]>(`/admin/schools/${schoolId}/marathons`),
  })

export const useResources = (schoolId: number) =>
  useQuery({
    queryKey: ['admin', 'resources', schoolId],
    queryFn: () => api<Resource[]>(`/admin/schools/${schoolId}/resources`),
  })

export const useSchoolLeaderboard = (schoolId: number, period: string) =>
  useQuery({
    queryKey: ['admin', 'leaderboard', schoolId, period],
    queryFn: () =>
      api<{ rows: { rank: number; name: string; points: number }[] }>(
        `/admin/schools/${schoolId}/leaderboard?period=${period}`,
      ),
  })

export const day = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : '—'
