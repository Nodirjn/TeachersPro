export function formatDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds))
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  const mm = h ? String(m).padStart(2, '0') : String(m)
  return `${h ? `${h}:` : ''}${mm}:${String(s).padStart(2, '0')}`
}

export function formatDate(iso: string, language: string): string {
  return new Date(iso).toLocaleDateString(language === 'uz' ? 'uz-UZ' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}
