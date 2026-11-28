import { useQuery } from '@tanstack/react-query'

import { api } from '@/lib/api'

export interface School {
  id: number
  slug: string
  name: string
  is_default: boolean
  active: boolean
  bot_username: string
  bot_running: boolean
  admin_ids: number[]
  app_url: string
  reminders_enabled: boolean
  weekly_report: boolean
  app_title: string
  tagline: string
  brand_color: string
  logo_url: string | null
}

export interface AdminMe {
  telegram_id: number
  owner: boolean
  schools: School[]
}

export interface Person {
  id: number
  telegram_id: number
  name: string
  telegram_name: string
  username: string | null
  group: string
  access: 'approved' | 'pending' | 'rejected' | 'new'
  requested_at: string | null
  last_seen_at: string | null
  joined_at: string | null
}

export interface StudentRow extends Person {
  courses: number
  lessons_done: number
  words_seen: number
  words_accuracy: number | null
  word_path_days: number
  speaking_days: number
  speaking_average: number | null
  gym_attempts: number
  gym_average: number | null
  gym_to_review: number
  critical_stars: number
  battles: number
  battle_wins: number
  battle_points: number
}

export interface Overview {
  school: School
  students: number
  pending: number
  active_week: number
  course_requests: number
  gym_to_review: number
  speaking_days: number
  lessons_done: number
  top: StudentRow[]
  inactive: StudentRow[]
}

export interface CourseRequest {
  id: number
  student: Person
  course: { id: number; title: string }
  created_at: string | null
}

export interface AdminCourse {
  id: number
  slug: string
  title: string
  level: string | null
  access: string
  published: boolean
}

export interface SpeakingItem {
  id: number
  student?: { id: number; name: string; group: string }
  prompt?: string
  teacher_score: number | null
  teacher_comment: string
  reviewed: boolean
  day: string
  level: string | null
  topic: string
  status: string
  score: number | null
  duration: number
  transcript: string | null
  feedback: Record<string, unknown> | null
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface StudentReport {
  student: Person
  skills: Record<string, number | null>
  skill_breakdown: Record<
    string,
    {
      overall: number | null
      parts: {
        group: string
        label: string
        percent: number | null
        done: number | null
        total: number | null
        unit: string
        finished: boolean
      }[]
    }
  >
  courses: {
    id: number
    title: string
    enrolled: boolean
    active: boolean
    expires_at: string | null
    completed: number
    total: number
    percent: number
    finished: boolean
    units: { number: number; title: string; completed: number; total: number; percent: number }[]
  }[]
  words: { seen: number; accuracy: number | null }
  word_path: { day: number; correct: number; total: number; date: string }[]
  speaking: SpeakingItem[]
  gym: { progress: any; attempts: any[] }
  critical: { mode: string; game: number; best_score: number; stars: number; attempts: number }[]
  battle: {
    battles: number
    wins: number
    robot_wins: number
    losses: number
    draws: number
    points: number
    best_score: number
  } | null
}

export interface TeacherRow extends School {
  students: number
  pending: number
  active_week: number
}

export const adminKeys = {
  me: ['admin', 'me'] as const,
  school: (id: number) => ['admin', 'school', id] as const,
}

export const useAdminMe = () =>
  useQuery({ queryKey: adminKeys.me, queryFn: () => api<AdminMe>('/admin/me') })

export const useOverview = (schoolId: number) =>
  useQuery({
    queryKey: [...adminKeys.school(schoolId), 'overview'],
    queryFn: () => api<Overview>(`/admin/schools/${schoolId}/overview`),
    refetchInterval: 60_000,
  })

export const useStudents = (schoolId: number) =>
  useQuery({
    queryKey: [...adminKeys.school(schoolId), 'students'],
    queryFn: () => api<StudentRow[]>(`/admin/schools/${schoolId}/students`),
    refetchInterval: 30_000,
  })

export const useStudent = (schoolId: number, userId: number) =>
  useQuery({
    queryKey: [...adminKeys.school(schoolId), 'student', userId],
    queryFn: () => api<StudentReport>(`/admin/schools/${schoolId}/students/${userId}`),
  })

export const useCourses = (schoolId: number) =>
  useQuery({
    queryKey: [...adminKeys.school(schoolId), 'courses'],
    queryFn: () => api<AdminCourse[]>(`/admin/schools/${schoolId}/courses`),
  })

export const useCourseRequests = (schoolId: number) =>
  useQuery({
    queryKey: [...adminKeys.school(schoolId), 'course-requests'],
    queryFn: () => api<CourseRequest[]>(`/admin/schools/${schoolId}/course-requests`),
    refetchInterval: 30_000,
  })

export const useTeachers = (enabled: boolean) =>
  useQuery({
    queryKey: ['admin', 'teachers'],
    queryFn: () => api<TeacherRow[]>('/admin/teachers'),
    enabled,
  })

// --- helpers ------------------------------------------------------------------------------

export function ago(iso: string | null): string {
  if (!iso) return '—'
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000)
  if (minutes < 2) return 'hozir'
  if (minutes < 60) return `${minutes} daq. oldin`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} soat oldin`
  const days = Math.round(hours / 24)
  if (days < 31) return `${days} kun oldin`
  return new Date(iso).toLocaleDateString('uz-UZ')
}

export function date(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface InboxData {
  access_pending: number
  course_requests: number
  gym: any[]
  speaking: SpeakingItem[]
  bot_running: boolean
}

export const useInbox = (schoolId: number) =>
  useQuery({
    queryKey: ['admin', 'school', schoolId, 'inbox'],
    queryFn: () => api<InboxData>(`/admin/schools/${schoolId}/inbox`),
    refetchInterval: 60_000,
  })

// --- batch 3: platform, history, content ----------------------------------------------------

export interface PlatformData {
  days: string[]
  series: Record<
    'active' | 'new' | 'lessons' | 'activities' | 'speaking' | 'words' | 'reading',
    number[]
  >
  totals: Record<
    'schools' | 'students' | 'pending' | 'active_week' | 'new' | 'lessons' | 'speaking' | 'words',
    number
  >
  schools: {
    id: number
    name: string
    active: boolean
    bot_username: string
    students: number
    pending: number
    active_week: number
    new: number
    lessons: number
    activities: number
    speaking: number
    words: number
    reading: number
  }[]
}

export const usePlatform = (enabled: boolean) =>
  useQuery({
    queryKey: ['admin', 'platform'],
    queryFn: () => api<PlatformData>('/admin/platform'),
    enabled,
  })

export interface AuditItem {
  id: number
  at: string
  actor_id: number
  actor: string
  school: string
  action: string
  label: string
  summary: string
}

export interface Question {
  id?: string
  prompt: string
  options: string[]
  answer: number
  explanation?: string
}

export interface EditorActivity {
  id: number
  key: string
  kind: string
  title: string
  position: number
  payload: {
    questions?: Question[]
    text?: string
    audio_url?: string
    prompt?: string
    max_seconds?: number
    file_key?: string
  }
}

export interface EditorLesson {
  id: number
  number: number
  title: string
  description: string
  video_provider: string
  video_id: string
  duration_seconds: number
  published: boolean
  free_preview: boolean
  activities_count: number
  activities: EditorActivity[]
}

export interface EditorCourse {
  id: number
  slug: string
  title: string
  subtitle: string
  description: string
  level: string
  access: 'public' | 'private'
  sequential: boolean
  published: boolean
  position: number
  edited_in_panel: boolean
  students: number
  units_count?: number
  lessons_count?: number
  units?: { id: number; number: number; title: string; lessons: EditorLesson[] }[]
}

export interface VocabDeck {
  deck: string
  title: string
  unit_label: string
  units: { unit: number; words: number }[]
  words: number
  from_panel: boolean
}

export interface TopicCell {
  title: string
  prompt: string
  questions: string[]
  own: boolean
}

export const contentBase = (schoolId: number) => `/admin/schools/${schoolId}/content`
