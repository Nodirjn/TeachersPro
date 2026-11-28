import clsx from 'clsx'
import { BarChart3, BookOpen, ChevronLeft, Home, Menu, Target } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'

import { FullscreenButton } from '@/components/FullscreenButton'
import { webApp } from '@/lib/telegram'

const TABS = [
  { to: '/', icon: Home, label: 'nav.home', end: true },
  { to: '/courses', icon: BookOpen, label: 'nav.course' },
  { to: '/practice', icon: Target, label: 'nav.practice' },
  { to: '/progress', icon: BarChart3, label: 'nav.progress' },
  { to: '/more', icon: Menu, label: 'nav.more' },
] as const

export function AppShell() {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const navigate = useNavigate()

  // Telegram's native back button mirrors in-app navigation.
  useEffect(() => {
    const backButton = webApp?.BackButton
    if (!backButton) return
    const back = () => navigate(-1)
    if (pathname === '/') backButton.hide()
    else backButton.show()
    backButton.onClick(back)
    return () => backButton.offClick(back)
  }, [pathname, navigate])

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])

  useResumeLastPage(pathname, navigate)

  // Wider screens (tablets, desktop, full screen) get more room; phones stay as before.
  return (
    <div className="mx-auto flex min-h-dvh max-w-lg flex-col md:max-w-3xl lg:max-w-5xl">
      <main className="flex-1 px-4 pt-4 pb-28">
        <Outlet />
      </main>
      <nav className="fixed inset-x-0 bottom-0 z-20 mx-auto max-w-lg px-3 pb-[max(env(safe-area-inset-bottom),0.75rem)]">
        <div className="card flex justify-around px-2 py-2">
          {TABS.map(({ to, icon: Icon, label, ...rest }) => (
            <NavLink
              key={to}
              to={to}
              end={'end' in rest}
              className={({ isActive }) =>
                clsx(
                  'flex min-w-14 flex-col items-center gap-0.5 rounded-2xl px-2 py-1.5 text-[11px] font-semibold transition-colors',
                  isActive ||
                    (to === '/courses' && /^\/(course|unit|lesson|activit)/.test(pathname))
                    ? 'text-brand-600'
                    : 'text-ink-soft',
                )
              }
            >
              <Icon size={22} strokeWidth={2.1} />
              {t(label)}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  )
}

export function PageHeader({
  title,
  back = true,
  action,
}: {
  title: string
  back?: boolean
  action?: ReactNode
}) {
  const navigate = useNavigate()
  return (
    <header className="mb-4 flex min-h-11 items-center gap-2">
      {back && (
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="pressable -ml-1 grid size-10 place-items-center rounded-full text-ink"
          aria-label="Back"
        >
          <ChevronLeft size={26} />
        </button>
      )}
      <h1 className={clsx('flex-1 truncate text-xl font-extrabold', back && 'text-center')}>
        {title}
      </h1>
      <span className="grid size-10 place-items-center">{action ?? <FullscreenButton />}</span>
    </header>
  )
}

const LAST_PAGE_KEY = 'last-page'
const RESUME_WITHIN_MS = 2 * 60 * 60 * 1000

/**
 * Telegram always opens the Mini App at "/". When a student leaves to watch a video
 * in the bot chat and comes back, take them to the page they were on.
 */
function useResumeLastPage(pathname: string, navigate: ReturnType<typeof useNavigate>) {
  const checked = useRef(false)

  useEffect(() => {
    if (checked.current) return
    checked.current = true
    if (pathname !== '/') return
    try {
      const saved = JSON.parse(localStorage.getItem(LAST_PAGE_KEY) ?? 'null') as {
        path: string
        at: number
      } | null
      if (saved && saved.path !== '/' && Date.now() - saved.at < RESUME_WITHIN_MS) {
        navigate(saved.path)
      }
    } catch {
      /* storage unavailable: start from home */
    }
  }, [pathname, navigate])

  useEffect(() => {
    try {
      localStorage.setItem(LAST_PAGE_KEY, JSON.stringify({ path: pathname, at: Date.now() }))
    } catch {
      /* ignore */
    }
  }, [pathname])
}
