const BASE_URL = `${import.meta.env.VITE_API_URL ?? ''}/api/v1`

let accessToken: string | null = null

export function setAccessToken(token: string | null): void {
  accessToken = token
}

export function getAccessToken(): string | null {
  return accessToken
}

/** WebSocket address for an API path, e.g. "/battle/ws". */
export function socketUrl(path: string): string {
  const base = new URL(BASE_URL, window.location.href)
  base.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${base.toString().replace(/\/$/, '')}${path}`
}

export class ApiError extends Error {
  readonly status: number
  readonly detail: string

  constructor(status: number, detail: string) {
    super(detail)
    this.status = status
    this.detail = detail
  }
}

/** No request may hang the app: after this the request fails and can be retried. */
const TIMEOUT_MS = 30_000

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body && !(init.body instanceof FormData)) headers.set('Content-Type', 'application/json')
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`)

  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), TIMEOUT_MS)
  let response: Response
  try {
    response = await fetch(`${BASE_URL}${path}`, { ...init, headers, signal: controller.signal })
  } catch {
    throw new ApiError(0, controller.signal.aborted ? 'timeout' : 'network')
  } finally {
    window.clearTimeout(timer)
  }
  if (!response.ok) {
    let detail = response.statusText
    try {
      const body = (await response.json()) as { detail?: unknown }
      if (typeof body.detail === 'string') detail = body.detail
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(response.status, detail)
  }
  return response.status === 204 ? (undefined as T) : ((await response.json()) as T)
}

export const post = <T>(path: string, body?: unknown, init: RequestInit = {}) =>
  api<T>(path, {
    ...init,
    method: 'POST',
    body: body === undefined ? undefined : JSON.stringify(body),
  })

export const patch = <T>(path: string, body: unknown) =>
  api<T>(path, { method: 'PATCH', body: JSON.stringify(body) })

export const put = <T>(path: string, body: unknown) =>
  api<T>(path, { method: 'PUT', body: JSON.stringify(body) })

/** multipart/form-data upload (files); the browser sets the boundary header. */
export const upload = <T>(path: string, form: FormData) =>
  api<T>(path, { method: 'POST', body: form })

export const del = <T>(path: string) => api<T>(path, { method: 'DELETE' })
