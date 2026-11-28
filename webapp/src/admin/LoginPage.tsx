import { useQuery } from '@tanstack/react-query'
import { GraduationCap } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui'
import { demoPersona } from '@/lib/demo'
import { api, ApiError, post } from '@/lib/api'

interface WidgetUser {
  id: number
  first_name?: string
  last_name?: string
  username?: string
  photo_url?: string
  auth_date: number
  hash: string
}

declare global {
  interface Window {
    __ustozproTelegramAuth?: (user: WidgetUser) => void
  }
}

const ERRORS: Record<string, string> = {
  not_admin:
    'Bu Telegram akkaunt hech bir maktabning admini emas. Platforma egasiga murojaat qiling.',
  'Invalid Telegram data': "Telegram ma'lumotlari tasdiqlanmadi. Qaytadan urinib ko'ring.",
}

/** Sign in with the Telegram Login Widget (the default teacher's bot). */
export function LoginPage({ onSignedIn }: { onSignedIn(token: string): void }) {
  const config = useQuery({
    queryKey: ['admin', 'auth-config'],
    queryFn: () => api<{ bot_username: string; dev: boolean }>('/admin/auth/config'),
  })
  const box = useRef<HTMLDivElement>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const finish = async (path: string, body: unknown) => {
    setBusy(true)
    setError('')
    try {
      const res = await post<{ access_token: string }>(path, body)
      onSignedIn(res.access_token)
    } catch (e) {
      const detail = e instanceof ApiError ? e.detail : ''
      setError(ERRORS[detail] ?? 'Kirib bo‘lmadi. Qaytadan urinib ko‘ring.')
    } finally {
      setBusy(false)
    }
  }

  const bot = config.data?.bot_username
  useEffect(() => {
    if (!bot || !box.current) return
    window.__ustozproTelegramAuth = (user) => void finish('/admin/auth/telegram', user)
    const script = document.createElement('script')
    script.src = 'https://telegram.org/js/telegram-widget.js?22'
    script.async = true
    script.dataset.telegramLogin = bot
    script.dataset.size = 'large'
    script.dataset.radius = '16'
    script.dataset.onauth = '__ustozproTelegramAuth(user)'
    script.dataset.requestAccess = 'write'
    box.current.replaceChildren(script)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bot])

  // Local demo: the teacher or owner picked on /demo signs in with one click.
  const persona = demoPersona()
  const devId = persona?.telegram_id ?? import.meta.env.VITE_DEV_TELEGRAM_ID
  const autoTried = useRef(false)
  useEffect(() => {
    if (config.data?.dev && persona && !autoTried.current) {
      autoTried.current = true
      void finish('/admin/auth/dev', { telegram_id: persona.telegram_id })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.data])

  return (
    <div className="grid min-h-dvh place-items-center p-4">
      <div className="card flex w-full max-w-sm flex-col items-center gap-5 p-8 text-center">
        <span className="grid size-16 place-items-center rounded-3xl bg-gradient-to-br from-brand-400 to-brand-700 text-white shadow-card">
          <GraduationCap size={32} />
        </span>
        <div>
          <h1 className="text-2xl font-extrabold">Ustozpro admin</h1>
          <p className="mt-1 text-sm text-ink-soft">
            Ustozlar uchun panel: o‘quvchilar, natijalar va so‘rovlar.
          </p>
        </div>
        <div ref={box} className="min-h-12" />
        {config.data && !bot && (
          <p className="text-sm text-ink-soft">
            Bot hali ishga tushmagan. Bir daqiqadan keyin sahifani yangilang.
          </p>
        )}
        {busy && <p className="text-sm text-ink-soft">Tekshirilmoqda…</p>}
        {error && <p className="rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
        {config.data?.dev && devId && (
          <Button
            variant="soft"
            onClick={() => void finish('/admin/auth/dev', { telegram_id: Number(devId) })}
          >
            Dev: {devId} sifatida kirish
          </Button>
        )}
        <p className="text-xs text-ink-soft">Kirish faqat Telegram orqali. Parol kerak emas.</p>
      </div>
    </div>
  )
}
