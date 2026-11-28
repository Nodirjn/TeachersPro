/** A school's colour in the Mini App: the `brand` palette is swapped at runtime. */

type Shades = [string, string, string, string, string, string, string, string]
const STEPS = [50, 100, 200, 300, 400, 500, 600, 700] as const

export const PALETTES: Record<string, { label: string; shades: Shades }> = {
  violet: {
    label: 'Binafsha',
    shades: [
      '#f4effd',
      '#ebe2fb',
      '#d8c7f7',
      '#bda1f1',
      '#a07be8',
      '#8a5ce0',
      '#7647d0',
      '#6236b3',
    ],
  },
  indigo: {
    label: 'Indigo',
    shades: [
      '#eef2ff',
      '#e0e7ff',
      '#c7d2fe',
      '#a5b4fc',
      '#818cf8',
      '#6366f1',
      '#4f46e5',
      '#4338ca',
    ],
  },
  blue: {
    label: 'Ko‘k',
    shades: [
      '#eff6ff',
      '#dbeafe',
      '#bfdbfe',
      '#93c5fd',
      '#60a5fa',
      '#3b82f6',
      '#2563eb',
      '#1d4ed8',
    ],
  },
  teal: {
    label: 'Moviy-yashil',
    shades: [
      '#f0fdfa',
      '#ccfbf1',
      '#99f6e4',
      '#5eead4',
      '#2dd4bf',
      '#14b8a6',
      '#0d9488',
      '#0f766e',
    ],
  },
  emerald: {
    label: 'Yashil',
    shades: [
      '#ecfdf5',
      '#d1fae5',
      '#a7f3d0',
      '#6ee7b7',
      '#34d399',
      '#10b981',
      '#059669',
      '#047857',
    ],
  },
  orange: {
    label: 'To‘q sariq',
    shades: [
      '#fff7ed',
      '#ffedd5',
      '#fed7aa',
      '#fdba74',
      '#fb923c',
      '#f97316',
      '#ea580c',
      '#c2410c',
    ],
  },
  rose: {
    label: 'Pushti',
    shades: [
      '#fff1f2',
      '#ffe4e6',
      '#fecdd3',
      '#fda4af',
      '#fb7185',
      '#f43f5e',
      '#e11d48',
      '#be123c',
    ],
  },
  slate: {
    label: 'Kulrang',
    shades: [
      '#f8fafc',
      '#f1f5f9',
      '#e2e8f0',
      '#cbd5e1',
      '#94a3b8',
      '#64748b',
      '#475569',
      '#334155',
    ],
  },
}

/** CSS variables for a palette (also used for live previews in the admin panel). */
export function brandVars(color: string): Record<string, string> {
  const palette = PALETTES[color] ?? PALETTES.violet
  const vars: Record<string, string> = {}
  STEPS.forEach((step, i) => {
    vars[`--color-brand-${step}`] = palette.shades[i]
  })
  if (color !== 'violet') {
    vars['--color-canvas'] = palette.shades[0]
    vars['--color-line'] = palette.shades[1]
  }
  return vars
}

const KEY = 'ustozpro.brand'

export function applyBrand(color: string): void {
  const root = document.documentElement
  const defaults = brandVars('violet')
  for (const name of ['--color-canvas', '--color-line', ...Object.keys(defaults)]) {
    root.style.removeProperty(name)
  }
  if (color !== 'violet') {
    for (const [name, value] of Object.entries(brandVars(color)))
      root.style.setProperty(name, value)
  }
  try {
    localStorage.setItem(KEY, color)
  } catch {
    /* storage blocked: the colour comes back with the school info */
  }
}

/** Last known colour, applied before the school info loads (no violet flash). */
export function applySavedBrand(): void {
  try {
    const saved = localStorage.getItem(KEY)
    if (saved && saved in PALETTES) applyBrand(saved)
  } catch {
    /* ignore */
  }
}
