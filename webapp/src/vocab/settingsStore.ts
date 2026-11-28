/**
 * Small per-student settings (last unit, Mixed range, best times) kept in Telegram
 * CloudStorage, so they follow the student across devices. Falls back to
 * localStorage outside Telegram. Every access is guarded and time-limited:
 * storage may be missing, and a game's result must never wait on it.
 */
import { webApp } from '@/lib/telegram'

const PREFIX = 'vocab_'
const READ_TIMEOUT_MS = 1500

/** CloudStorage keys may only hold A-Z, a-z, 0-9, _ and - (up to 128 characters). */
export function storageKey(key: string): string {
  return (PREFIX + key).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 128)
}

export function readSetting(key: string): Promise<string | null> {
  const name = storageKey(key)
  const cloud = webApp?.CloudStorage
  if (cloud && webApp?.initData) {
    const read = new Promise<string | null>((resolve) => {
      try {
        cloud.getItem(name, (error, value) => resolve(error ? null : value || null))
      } catch {
        resolve(null)
      }
    })
    const timeout = new Promise<null>((resolve) =>
      window.setTimeout(() => resolve(null), READ_TIMEOUT_MS),
    )
    return Promise.race([read, timeout])
  }
  try {
    return Promise.resolve(localStorage.getItem(name))
  } catch {
    return Promise.resolve(null)
  }
}

export function writeSetting(key: string, value: string): void {
  const name = storageKey(key)
  const cloud = webApp?.CloudStorage
  try {
    if (cloud && webApp?.initData) cloud.setItem(name, value)
    else localStorage.setItem(name, value)
  } catch {
    /* settings are a convenience; losing one is harmless */
  }
}

export async function readJson<T>(key: string): Promise<T | null> {
  const raw = await readSetting(key)
  if (!raw) return null
  try {
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

export const writeJson = (key: string, value: unknown) => writeSetting(key, JSON.stringify(value))

/** Keep the best result for a game and scope; returns the previous best. */
export async function saveBest(
  key: string,
  value: number,
  better: (a: number, b: number) => boolean,
): Promise<{ previous: number | null; isNew: boolean }> {
  const raw = await readSetting(key).catch(() => null)
  const previous = raw === null ? null : Number(raw)
  const known = previous !== null && !Number.isNaN(previous)
  const isNew = !known || better(value, previous)
  if (isNew) writeSetting(key, String(value))
  return { previous: known ? previous : null, isNew }
}
