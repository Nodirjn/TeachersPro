import { useEffect, useState } from 'react'

import type { Status } from './api'

export const STATUS_STYLE: Record<Status, { emoji: string; tone: string; bar: string }> = {
  relevant: { emoji: '✅', tone: 'border-emerald-300 bg-emerald-50', bar: 'bg-emerald-500' },
  needs_development: { emoji: '🟡', tone: 'border-amber-300 bg-amber-50', bar: 'bg-amber-500' },
  reconsider: { emoji: '🔁', tone: 'border-rose-300 bg-rose-50', bar: 'bg-rose-500' },
}

/** Soft timer for Challenge mode: shows time left, never deletes work. */
export function useCountdown(seconds: number, active: boolean) {
  const [left, setLeft] = useState(seconds)
  useEffect(() => {
    if (!active || seconds <= 0) return
    const end = Date.now() + seconds * 1000
    const id = window.setInterval(() => {
      const l = Math.max(0, Math.ceil((end - Date.now()) / 1000))
      setLeft(l)
      if (l === 0) window.clearInterval(id)
    }, 250)
    return () => window.clearInterval(id)
  }, [seconds, active])
  return left
}
