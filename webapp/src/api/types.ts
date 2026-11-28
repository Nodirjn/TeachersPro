// Mirrors backend/app/schemas. Keep in sync when the API changes.

export type Role = 'student' | 'admin'
export type AccessState = 'admin' | 'public' | 'enrolled' | 'expired' | 'pending' | 'none'
export type ActivityKind =
  'vocabulary' | 'grammar' | 'reading' | 'listening' | 'speaking' | 'writing' | 'quiz' | 'worksheet'

export interface User {
  id: number
  telegram_id: number
  first_name: string
  last_name: string | null
  username: string | null
  photo_url: string | null
  language: string
  role: Role
  /** App access: a teacher approves every student before they can use the app. */
  access: 'new' | 'pending' | 'approved' | 'rejected'
  real_name: string
  group_name: string
  retry_in_seconds: number | null
}

export interface TokenResponse {
  access_token: string
  user: User
}

export interface Enrollment {
  status: string
  starts_at: string
  expires_at: string | null
  month_current: number | null
  month_total: number | null
}

export interface CourseCard {
  id: number
  slug: string
  title: string
  subtitle: string | null
  level: string | null
  cover_url: string | null
  access: 'public' | 'private'
  access_state: AccessState
  total_lessons: number
  completed_lessons: number
  percent: number
  next_lesson_id: number | null
  enrollment: Enrollment | null
}

export interface UnitSummary {
  id: number
  number: number
  title: string
  total_lessons: number
  completed_lessons: number
  percent: number
  locked: boolean
}

export interface CourseDetail extends CourseCard {
  description: string | null
  units: UnitSummary[]
}

export interface LessonItem {
  id: number
  number: number
  title: string
  duration_seconds: number
  has_video: boolean
  completed: boolean
  locked: boolean
}

export interface ActivityItem {
  id: number
  kind: ActivityKind
  title: string
  completed: boolean
  score: number | null
}

export interface UnitDetail {
  id: number
  number: number
  title: string
  course_slug: string
  course_title: string
  lessons: LessonItem[]
  materials: ActivityItem[]
}

export type Playback =
  | { provider: 'youtube'; video_id: string }
  | { provider: 'mux'; playback_id: string; token: string }
  | { provider: 'telegram' }

export interface LessonProgress {
  position_seconds: number
  watched_seconds: number
  completed: boolean
}

export interface LessonDetail {
  id: number
  number: number
  title: string
  description: string | null
  duration_seconds: number
  course_slug: string
  course_title: string
  unit: { id: number; number: number; title: string }
  playback: Playback | null
  progress: LessonProgress
  activities: ActivityItem[]
  prev_lesson_id: number | null
  next_lesson_id: number | null
}

export interface Question {
  id: string
  prompt: string
  options: string[]
}

export interface ActivityDetail {
  id: number
  lesson_id: number
  kind: ActivityKind
  title: string
  payload: {
    questions?: Question[]
    prompt?: string
    max_seconds?: number
    instructions?: string
    text?: string
    audio_url?: string
  }
  completed: boolean
  score: number | null
}

export interface SubmitResult {
  score: number
  correct: number
  total: number
  results: { id: string; correct: boolean; answer: number; explanation: string | null }[]
}

export type Skill = 'vocabulary' | 'grammar' | 'listening' | 'reading' | 'speaking' | 'writing'

export interface ProgressOverview {
  courses: CourseCard[]
  lessons_completed: number
  activities_completed: number
  skills: Record<Skill, number | null>
}

export type SpeakingLevel = 'A2' | 'B1' | 'B2' | 'C1'

export interface SpeakingToday {
  date: string
  level: SpeakingLevel
  levels: SpeakingLevel[]
  title: string
  prompt: string
  questions: string[]
  attempts_used: number
  attempts_max: number
  best_score: number | null
  streak: number
  max_seconds: number
  week: { date: string; done: boolean; is_today: boolean; is_future: boolean }[]
  latest: { score: number; level: string | null; summary: string; created_at: string } | null
  ai_enabled: boolean
}
