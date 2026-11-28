import { useSchool } from '@/api/hooks'
import { playClip } from '@/lib/audio'

import { itemAudio } from './api'

/** Says a word of a teacher's section in the voice of the language the school teaches. */
export function useSpeak() {
  const { school } = useSchool()
  const lang = school?.target_language.tts ?? 'en-US'
  return (itemId: number, text: string, part: 'word' | 'example' | 'forms' = 'word') =>
    void playClip(itemAudio(itemId, part), text, 0.95, lang)
}

export const GAME_META = {
  flashcards: { emoji: '🃏', tone: 'from-brand-500 to-brand-600' },
  quiz: { emoji: '✅', tone: 'from-violet-500 to-fuchsia-500' },
  reverse: { emoji: '🔁', tone: 'from-sky-500 to-cyan-500' },
  match: { emoji: '🧩', tone: 'from-amber-500 to-orange-500' },
  typing: { emoji: '⌨️', tone: 'from-emerald-500 to-teal-500' },
  gap: { emoji: '🧷', tone: 'from-cyan-500 to-sky-600' },
} as const
