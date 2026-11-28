/**
 * Pronunciation: the server's recorded voice first (same on every phone), and the
 * phone's own speech engine if the audio can't be loaded. Clips are kept in memory
 * (src/lib/audio.ts), and `preloadWord` fetches them before they are needed.
 */
import { playClip, preload } from '@/lib/audio'

const API = `${import.meta.env.VITE_API_URL ?? ''}/api/v1`

function url(wordId: number, part: 'word' | 'example', slow: boolean): string {
  return `${API}/tts/word/${wordId}.mp3?part=${part}${slow ? '&slow=true' : ''}`
}

export function canSpeak(): boolean {
  return typeof Audio !== 'undefined' || 'speechSynthesis' in window
}

export function preloadWord(wordId: number, example = false): void {
  preload(
    example
      ? [url(wordId, 'word', false), url(wordId, 'example', false)]
      : [url(wordId, 'word', false)],
  )
}

/** Says a word (or its example sentence). Never throws. */
export async function speak(
  wordId: number,
  text: string,
  { part = 'word', slow = false }: { part?: 'word' | 'example'; slow?: boolean } = {},
): Promise<void> {
  await playClip(url(wordId, part, slow), text.replace(/\s*\([^)]*\)/g, ''), slow ? 0.7 : 0.95)
}
