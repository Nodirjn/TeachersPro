import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api, post } from '@/lib/api'

export type CollectionKind = 'word_path' | 'word_units' | 'forms' | 'embed'
export type GameId = 'flashcards' | 'quiz' | 'reverse' | 'match' | 'typing' | 'gap'

export interface CollectionCard {
  id: number
  kind: CollectionKind
  title: string
  subtitle: string
  description: string
  icon: string
  color: string
  skill: string
  placement: string
  course_id: number | null
  games: GameId[]
  form_names: string[]
  url: string
  battle: boolean
  total: number
  learned: number
  groups: number
  per_day: number
}

export interface CollectionGroup {
  group: number
  count: number
  learned: number
  done: boolean
  locked: boolean
  preview: string[]
  gap: boolean
}

export interface CollectionView extends Omit<
  CollectionCard,
  'total' | 'learned' | 'groups' | 'per_day'
> {
  groups: CollectionGroup[]
  total: number
  learned: number
  mistakes: number
}

export interface CollectionItem {
  id: number
  group: number
  term: string
  translation: string
  transcription?: string
  example?: string
  example_translation?: string
  forms?: string[]
  box: number
}

export interface Question {
  item_id: number
  game: GameId
  group: number
  prompt: string
  transcription?: string
  hint?: string
  ask?: string
  form?: number
  back?: string
  example?: string
  example_translation?: string
  options?: string[]
  letters?: number
  reversed?: boolean
}

export interface Round {
  game: GameId
  questions: Question[]
  pairs?: {
    left: { item_id: number; text: string }[]
    right: { item_id: number; text: string }[]
  }
}

export interface Verdict {
  correct: boolean
  solution: string
  group_done: boolean
}

export const useCollections = (
  filter: { placement?: 'practice' | 'games'; course_id?: number },
  enabled = true,
) => {
  const query = new URLSearchParams()
  if (filter.placement) query.set('placement', filter.placement)
  if (filter.course_id) query.set('course_id', String(filter.course_id))
  return useQuery({
    queryKey: ['collections', filter],
    queryFn: () => api<CollectionCard[]>(`/collections?${query}`),
    enabled,
  })
}

export const useCollection = (id: number) =>
  useQuery({
    queryKey: ['collection', id],
    queryFn: () => api<CollectionView>(`/collections/${id}`),
  })

export const useCollectionItems = (id: number, group?: number | null) =>
  useQuery({
    queryKey: ['collection', id, 'items', group ?? 'all'],
    queryFn: () =>
      group === -1
        ? Promise.resolve([])
        : api<CollectionItem[]>(`/collections/${id}/items${group ? `?group=${group}` : ''}`),
  })

export function useRound(id: number) {
  return useMutation({
    mutationFn: (body: { game: GameId; groups?: number[]; mistakes?: boolean; size?: number }) =>
      post<Round>(`/collections/${id}/round`, body),
  })
}

export function useAnswer(id: number) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: { item_id: number; game: GameId; value: unknown; form?: number }) =>
      post<Verdict>(`/collections/${id}/answer`, body),
    onSuccess: (verdict) => {
      if (verdict.group_done) void client.invalidateQueries({ queryKey: ['leaderboard'] })
    },
  })
}

/** After a round: fresh progress on the section page and the tiles. */
export function useRefreshCollection(id: number) {
  const client = useQueryClient()
  return () => {
    void client.invalidateQueries({ queryKey: ['collection', id] })
    void client.invalidateQueries({ queryKey: ['collections'] })
    void client.invalidateQueries({ queryKey: ['marathons'] })
  }
}

const API = `${import.meta.env.VITE_API_URL ?? ''}/api/v1`
export const itemAudio = (itemId: number, part: 'word' | 'example' | 'forms' = 'word') =>
  `${API}/tts/item/${itemId}.mp3?part=${part}`
