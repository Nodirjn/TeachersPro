import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { api, post, put } from '@/lib/api'

import type {
  ActivityDetail,
  CourseCard,
  CourseDetail,
  LessonDetail,
  LessonProgress,
  ProgressOverview,
  SpeakingLevel,
  SpeakingToday,
  SubmitResult,
  UnitDetail,
} from './types'

const speakingKey = ['speaking', 'today'] as const

export type SectionKey =
  | 'courses'
  | 'extra_practice'
  | 'daily_task'
  | 'marathons'
  | 'games'
  | 'progress'
  | 'leaderboard'
  | 'resources'
  | 'reading'

export interface School {
  slug: string
  name: string
  bot_username: string
  is_default: boolean
  app_title: string
  tagline: string
  brand_color: string
  logo_url: string | null
  /** Interface languages the school offers, and the student's current one. */
  ui_languages: string[]
  default_language: string
  language: string
  /** What the school teaches: drives the voice, script and text direction of content. */
  target_language: { code: string; name: string; tts: string; script: string; rtl: boolean }
  /** Home-screen sections the teacher switched on. */
  modules: Record<SectionKey, boolean>
  /** The subscription: when not open, students see a "paused" screen. */
  billing: { open: boolean; state: string; ai: boolean }
  leaderboard_period: 'week' | 'month' | 'all'
  features: Record<
    | 'courses'
    | 'beginner1000'
    | 'enterprise3'
    | 'speaking'
    | 'gym'
    | 'grammar'
    | 'detective'
    | 'debate'
    | 'battle',
    boolean
  > & { reading_books?: number; practice_sets?: number; word_sections?: number }
}

/** The school's name and look in the Mini App (defaults until the school info loads). */
export function useBrand() {
  const { t } = useTranslation()
  const { school } = useSchool()
  const custom = school && !school.is_default
  return {
    title: school?.app_title || (custom ? school.name : t('brand.name')),
    tagline: school?.tagline || (custom ? '' : t('brand.tagline')),
    logo: school?.logo_url ?? null,
    color: school?.brand_color ?? null,
  }
}

/** The student's school. Until it loads every section counts as available. */
export function useSchool() {
  const query = useQuery({
    queryKey: ['me', 'school'],
    queryFn: () => api<School>('/me/school'),
    staleTime: 10 * 60_000,
  })
  const has = (feature: keyof School['features']) => query.data?.features[feature] ?? true
  /** Is a home-screen section switched on in this school? (true until loaded) */
  const on = (section: SectionKey) => query.data?.modules?.[section] ?? true
  return { school: query.data, has, on, isPending: query.isPending }
}

export const keys = {
  catalog: ['courses'] as const,
  myCourses: ['me', 'courses'] as const,
  progress: ['me', 'progress'] as const,
  course: (slug: string) => ['course', slug] as const,
  unit: (id: number) => ['unit', id] as const,
  lesson: (id: number) => ['lesson', id] as const,
  activity: (id: number) => ['activity', id] as const,
}

export const useCatalog = () =>
  useQuery({ queryKey: keys.catalog, queryFn: () => api<CourseCard[]>('/courses') })

export const useMyCourses = () =>
  useQuery({ queryKey: keys.myCourses, queryFn: () => api<CourseCard[]>('/me/courses') })

export const useProgress = () =>
  useQuery({ queryKey: keys.progress, queryFn: () => api<ProgressOverview>('/me/progress') })

export const useCourse = (slug: string) =>
  useQuery({ queryKey: keys.course(slug), queryFn: () => api<CourseDetail>(`/courses/${slug}`) })

export const useUnit = (id: number) =>
  useQuery({ queryKey: keys.unit(id), queryFn: () => api<UnitDetail>(`/units/${id}`) })

export const useLesson = (id: number) =>
  useQuery({ queryKey: keys.lesson(id), queryFn: () => api<LessonDetail>(`/lessons/${id}`) })

export const useActivity = (id: number) =>
  useQuery({
    queryKey: keys.activity(id),
    queryFn: () => api<ActivityDetail>(`/activities/${id}`),
  })

/** Progress changes ripple through every screen, so refresh broadly. */
function useInvalidateLearning() {
  const client = useQueryClient()
  return () =>
    Promise.all(
      [['me'], ['course'], ['courses'], ['unit'], ['lesson'], ['activity']].map((queryKey) =>
        client.invalidateQueries({ queryKey }),
      ),
    )
}

export function useRequestEnrollment(slug: string) {
  const invalidate = useInvalidateLearning()
  return useMutation({
    mutationFn: () => post(`/courses/${slug}/enrollment-requests`),
    onSuccess: invalidate,
  })
}

export function useSaveWatchProgress(lessonId: number) {
  const invalidate = useInvalidateLearning()
  return useMutation({
    mutationFn: (body: { position_seconds: number; watched_seconds: number }) =>
      post<LessonProgress>(`/lessons/${lessonId}/progress`, body),
    onSuccess: (result, _vars, _ctx) => {
      if (result.completed) void invalidate()
    },
  })
}

export function useCompleteLesson(lessonId: number) {
  const invalidate = useInvalidateLearning()
  return useMutation({
    mutationFn: () => post<LessonProgress>(`/lessons/${lessonId}/complete`),
    onSuccess: invalidate,
  })
}

export function useSubmitAnswers(activityId: number) {
  const invalidate = useInvalidateLearning()
  return useMutation({
    mutationFn: (answers: Record<string, number>) =>
      post<SubmitResult>(`/activities/${activityId}/submit`, { answers }),
    onSuccess: invalidate,
  })
}

export function useCompleteActivity(activityId: number) {
  const invalidate = useInvalidateLearning()
  return useMutation({
    mutationFn: () => post<void>(`/activities/${activityId}/complete`),
    onSuccess: invalidate,
  })
}

export const getWorksheetLink = (activityId: number) =>
  api<{ url: string }>(`/activities/${activityId}/file`)

export function useSendVideo(lessonId: number) {
  return useMutation({ mutationFn: () => post<void>(`/lessons/${lessonId}/send-video`) })
}

export const useSpeakingToday = () =>
  useQuery({
    queryKey: speakingKey,
    queryFn: () => api<SpeakingToday>('/speaking/today'),
    // Results arrive in the bot chat; refresh when the student comes back.
    refetchOnWindowFocus: true,
  })

export function useAskSpeaking() {
  return useMutation({ mutationFn: () => post<void>('/speaking/today/ask') })
}

/**
 * Switches level at once on screen (the old topic disappears straight away),
 * then loads the new level's topic. On failure the previous level comes back.
 */
export function useSetSpeakingLevel() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (level: SpeakingLevel) => put<void>('/speaking/level', { level }),
    onMutate: async (level) => {
      await client.cancelQueries({ queryKey: speakingKey })
      const previous = client.getQueryData<SpeakingToday>(speakingKey)
      if (previous) {
        client.setQueryData<SpeakingToday>(speakingKey, {
          ...previous,
          level,
          title: '',
          prompt: '',
          questions: [],
        })
      }
      return { previous }
    },
    onError: (_error, _level, context) => {
      if (context?.previous) client.setQueryData(speakingKey, context.previous)
    },
    onSettled: () => client.invalidateQueries({ queryKey: speakingKey }),
  })
}
