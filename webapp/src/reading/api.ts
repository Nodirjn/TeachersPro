import { useQuery } from '@tanstack/react-query'

import { api } from '@/lib/api'

export type ReadingStatus = 'assigned' | 'in_progress' | 'completed' | 'overdue'

export interface ReadingProgress {
  status: ReadingStatus
  viewed_pages: number[]
  pages_viewed: number
  pages_total: number
  active_seconds: number
  min_seconds: number
  current_page: number
  completed_at: string | null
}

export interface ReadingTask {
  id: number
  title: string
  author: string
  level: string
  material_id: number
  start_page: number
  end_page: number
  material_pages: number
  deadline: string | null
  note: string
  self_chosen?: boolean
  progress: ReadingProgress
}

export interface LibraryBook {
  material_id: number
  title: string
  author: string
  level: string
  total_pages: number
  assignment_id: number | null
  progress: ReadingProgress | null
}

export const readingKeys = {
  list: ['reading'] as const,
  library: ['reading', 'library'] as const,
  task: (id: number) => ['reading', id] as const,
}

export const useReadingList = () =>
  useQuery({ queryKey: readingKeys.list, queryFn: () => api<ReadingTask[]>('/reading') })

export const useLibrary = () =>
  useQuery({ queryKey: readingKeys.library, queryFn: () => api<LibraryBook[]>('/reading/library') })

export const useReadingTask = (id: number) =>
  useQuery({
    queryKey: readingKeys.task(id),
    queryFn: () => api<ReadingTask>(`/reading/assignments/${id}`),
  })

export function minutes(seconds: number): string {
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

export const STATUS_LABEL: Record<ReadingStatus, string> = {
  assigned: 'Not started',
  in_progress: 'In progress',
  completed: 'Completed',
  overdue: 'Overdue',
}

export const STATUS_TONE: Record<ReadingStatus, string> = {
  assigned: 'bg-brand-100 text-brand-700',
  in_progress: 'bg-sky-100 text-sky-700',
  completed: 'bg-emerald-100 text-emerald-700',
  overdue: 'bg-rose-100 text-rose-700',
}

export function dueText(iso: string | null): string {
  if (!iso) return 'No deadline'
  const d = new Date(iso)
  return `Due ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`
}
