/**
 * Local demo only: the person chosen on the /demo page.
 *
 * The page stores who to sign in as in sessionStorage; the dev login uses it. In a
 * production build `/auth/dev` answers 404, so this has no effect there.
 */
const KEY = 'ustozpro.demo.persona'

export interface DemoPersona {
  telegram_id: number
  first_name: string
  school: string
}

export function demoPersona(): DemoPersona | null {
  try {
    const raw = sessionStorage.getItem(KEY)
    return raw ? (JSON.parse(raw) as DemoPersona) : null
  } catch {
    return null
  }
}

export function setDemoPersona(persona: DemoPersona | null): void {
  try {
    if (persona) sessionStorage.setItem(KEY, JSON.stringify(persona))
    else sessionStorage.removeItem(KEY)
    sessionStorage.setItem('ustozpro.school', persona?.school ?? '')
  } catch {
    /* private mode */
  }
}
