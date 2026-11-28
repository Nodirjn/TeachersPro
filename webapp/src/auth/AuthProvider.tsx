import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'

import type { TokenResponse, User } from '@/api/types'
import { isLanguage, setLanguage, type Language } from '@/i18n'
import { patch, post, setAccessToken } from '@/lib/api'
import { demoPersona } from '@/lib/demo'
import { schoolSlug } from '@/lib/school'
import { isTelegram, webApp } from '@/lib/telegram'

import { AccessGate } from './AccessGate'

type AuthState =
  { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; user: User }

interface AuthContextValue {
  user: User
  changeLanguage(language: Language): Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

async function login(): Promise<TokenResponse> {
  if (isTelegram && webApp) {
    return post<TokenResponse>('/auth/telegram', {
      init_data: webApp.initData,
      teacher: schoolSlug,
    })
  }
  // Local demo: the person picked on /demo, else VITE_DEV_TELEGRAM_ID.
  const persona = demoPersona()
  const devId = persona?.telegram_id ?? import.meta.env.VITE_DEV_TELEGRAM_ID
  if (devId) {
    return post<TokenResponse>('/auth/dev', {
      telegram_id: Number(devId),
      first_name: persona?.first_name ?? 'Laylo',
      approved: !import.meta.env.VITE_DEV_UNAPPROVED,
      teacher: schoolSlug,
    })
  }
  throw new Error('not_in_telegram')
}

export function AuthProvider({
  children,
  fallback,
}: {
  children: ReactNode
  fallback(state: AuthState): ReactNode
}) {
  const [state, setState] = useState<AuthState>({ status: 'loading' })

  useEffect(() => {
    let cancelled = false
    login()
      .then(({ access_token, user }) => {
        if (cancelled) return
        setAccessToken(access_token)
        if (isLanguage(user.language)) setLanguage(user.language)
        setState({ status: 'ready', user })
      })
      .catch((error: unknown) => {
        if (!cancelled) setState({ status: 'error', message: String(error) })
      })
    return () => {
      cancelled = true
    }
  }, [])

  const changeLanguage = useCallback(async (language: Language) => {
    setLanguage(language)
    const user = await patch<User>('/me', { language })
    setState({ status: 'ready', user })
  }, [])

  if (state.status !== 'ready') return <>{fallback(state)}</>
  // Until a teacher approves the student, the app shows only the request screen.
  if (state.user.access !== 'approved') {
    return <AccessGate user={state.user} onChange={(user) => setState({ status: 'ready', user })} />
  }
  return (
    <AuthContext.Provider value={{ user: state.user, changeLanguage }}>
      {children}
    </AuthContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>')
  return value
}

export type { AuthState }
