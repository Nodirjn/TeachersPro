/**
 * Telegram sometimes opens a saved copy of the Mini App. When the server has a newer
 * build than the one running, reload once from a fresh address.
 */
const KEY = 'ustozpro.reloaded-for'

async function serverBuild(): Promise<string | null> {
  try {
    const res = await fetch(`/version.json?ts=${Date.now()}`, { cache: 'no-store' })
    if (!res.ok) return null
    const data = (await res.json()) as { build?: string }
    return data.build ?? null
  } catch {
    return null
  }
}

function alreadyTried(build: string): boolean {
  try {
    return sessionStorage.getItem(KEY) === build
  } catch {
    return false
  }
}

function remember(build: string): void {
  try {
    sessionStorage.setItem(KEY, build)
  } catch {
    /* storage blocked: the URL change still loads the new build */
  }
}

export async function reloadIfOutdated(): Promise<void> {
  if (import.meta.env.DEV) return
  const latest = await serverBuild()
  if (!latest || latest === __BUILD_ID__ || alreadyTried(latest)) return
  remember(latest) // never loop, even if the new copy can't be fetched
  const url = new URL(window.location.href)
  url.searchParams.set('v', latest)
  window.location.replace(url.toString())
}

/** Check now, and again whenever the app comes back to the screen. */
export function watchForUpdates(): void {
  void reloadIfOutdated()
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void reloadIfOutdated()
  })
}
