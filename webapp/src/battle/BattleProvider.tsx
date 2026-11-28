import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router-dom'

import { BattleContext, type Battle } from './context'
import { sourceName, useBattleConnection } from './useBattle'

/**
 * Keeps the battle connection open for the whole app, so every student who has the app
 * open counts as online and gets a notification when a classmate looks for an opponent.
 */
export function BattleProvider({ children }: { children: ReactNode }) {
  const battle = useBattleConnection()
  return (
    <BattleContext.Provider value={battle}>
      {children}
      <InviteBanner battle={battle} />
    </BattleContext.Provider>
  )
}

/** The notification: tap it to open Battle, where the student presses Join. */
function InviteBanner({ battle }: { battle: Battle }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const invite = battle.invite
  if (!invite || pathname === '/battle' || battle.view.name === 'battle') return null

  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-50 flex justify-center px-3 pt-[max(env(safe-area-inset-top),12px)]">
      <div className="pointer-events-auto flex w-full max-w-md animate-[slide-down_0.3s_ease-out] items-center gap-3 rounded-3xl bg-gradient-to-r from-orange-500 to-rose-600 p-3 pr-2 text-white shadow-xl">
        <button
          type="button"
          onClick={() => navigate('/battle')}
          className="flex min-w-0 flex-1 items-center gap-3 text-left"
        >
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-white/20 text-2xl">
            ⚔️
          </span>
          <span className="min-w-0">
            <span className="block truncate font-extrabold">
              {t('battle.invite', { name: invite.name })}
            </span>
            <span className="block truncate text-xs opacity-90">
              {sourceName(t, battle.sources, invite.source)} · {t(`battle.modes.${invite.mode}`)} ·{' '}
              {t('battle.tapToOpen')}
            </span>
          </span>
        </button>
        <button
          type="button"
          aria-label="Close"
          onClick={battle.dismissInvite}
          className="grid size-8 shrink-0 place-items-center rounded-full bg-white/20 text-sm font-bold"
        >
          ✕
        </button>
      </div>
    </div>
  )
}
