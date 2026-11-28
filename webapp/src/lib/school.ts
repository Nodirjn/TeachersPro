/**
 * Which teacher's school this Mini App was opened for.
 *
 * Each teacher's bot opens the app as `…/?t=<slug>` (Laylo's opens it without `t`).
 * Read it once at start-up: the router drops the query string on the first navigation.
 */
const KEY = 'ustozpro.school'

function readSlug(): string | null {
  const fromUrl = new URLSearchParams(window.location.search).get('t')
  try {
    if (fromUrl) sessionStorage.setItem(KEY, fromUrl)
    return fromUrl ?? sessionStorage.getItem(KEY)
  } catch {
    return fromUrl
  }
}

export const schoolSlug: string | null = readSlug() ?? import.meta.env.VITE_DEV_TEACHER ?? null
