import type { TFunction } from 'i18next'

import type { Scope } from './logic'

export const formatTime = (ms: number) => {
  const seconds = ms / 1000
  return seconds < 60
    ? `${seconds.toFixed(1)} s`
    : `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`
}

export function scopeTitle(scope: Scope, t: TFunction): string {
  if (scope.kind === 'unit') return t('vocab.unit', { n: scope.unit })
  if (scope.kind === 'mixed') {
    const range = scope.from === scope.to ? `${scope.from}` : `${scope.from}–${scope.to}`
    return `${t('vocab.mixed')} · ${t('vocab.unit', { n: range })} · ${scope.length}`
  }
  return t('vocab.mistakes')
}
