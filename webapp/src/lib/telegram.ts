/**
 * Minimal typed wrapper around the Telegram Mini Apps runtime
 * (https://core.telegram.org/bots/webapps). The script is loaded in index.html.
 */

interface TelegramBackButton {
  show(): void
  hide(): void
  onClick(cb: () => void): void
  offClick(cb: () => void): void
}

interface TelegramWebApp {
  initData: string
  initDataUnsafe: { user?: { id: number; first_name: string; language_code?: string } }
  platform: string
  ready(): void
  expand(): void
  setHeaderColor(color: string): void
  setBackgroundColor(color: string): void
  openLink(url: string): void
  close(): void
  showConfirm?(message: string, callback: (ok: boolean) => void): void
  disableVerticalSwipes?(): void
  isVersionAtLeast?(version: string): boolean
  requestFullscreen?(): void
  exitFullscreen?(): void
  isFullscreen?: boolean
  onEvent?(event: string, cb: () => void): void
  offEvent?(event: string, cb: () => void): void
  BackButton: TelegramBackButton
  CloudStorage?: {
    getItem(key: string, callback: (error: string | null, value?: string) => void): void
    setItem(key: string, value: string, callback?: (error: string | null) => void): void
  }
  HapticFeedback?: {
    impactOccurred(style: 'light' | 'medium' | 'heavy'): void
    notificationOccurred(type: 'error' | 'success' | 'warning'): void
  }
}

declare global {
  interface Window {
    Telegram?: { WebApp: TelegramWebApp }
  }
}

export const webApp: TelegramWebApp | undefined = window.Telegram?.WebApp

/** True when the page runs inside Telegram (initData is present). */
export const isTelegram = Boolean(webApp?.initData)

export function initTelegram(): void {
  if (!webApp) return
  webApp.ready()
  webApp.expand()
  webApp.disableVerticalSwipes?.()
  webApp.setHeaderColor('#f6f2fd')
  webApp.setBackgroundColor('#f6f2fd')
}

// --- Full screen (Telegram 8.0+; in a normal browser, the browser's own) -------------------

const tgFullscreen = Boolean(isTelegram && webApp?.isVersionAtLeast?.('8.0'))

export const canFullscreen: boolean =
  tgFullscreen || (!isTelegram && Boolean(document.documentElement.requestFullscreen))

export function isFullscreen(): boolean {
  return tgFullscreen ? Boolean(webApp?.isFullscreen) : Boolean(document.fullscreenElement)
}

export function toggleFullscreen(): void {
  if (tgFullscreen && webApp) {
    if (webApp.isFullscreen) webApp.exitFullscreen?.()
    else webApp.requestFullscreen?.()
  } else if (document.fullscreenElement) {
    void document.exitFullscreen()
  } else {
    void document.documentElement.requestFullscreen?.()
  }
}

/** Calls `cb` whenever full screen turns on or off; returns the unsubscribe function. */
export function onFullscreenChange(cb: () => void): () => void {
  const sync = () => {
    // In Telegram full screen the page goes under Telegram's own buttons: leave room.
    document.documentElement.classList.toggle('tg-fs', tgFullscreen && isFullscreen())
    cb()
  }
  if (tgFullscreen && webApp?.onEvent) {
    webApp.onEvent('fullscreenChanged', sync)
    return () => webApp.offEvent?.('fullscreenChanged', sync)
  }
  document.addEventListener('fullscreenchange', sync)
  return () => document.removeEventListener('fullscreenchange', sync)
}

export function haptic(kind: 'light' | 'success' | 'error' = 'light'): void {
  const feedback = webApp?.HapticFeedback
  if (!feedback) return
  if (kind === 'light') feedback.impactOccurred('light')
  else feedback.notificationOccurred(kind)
}

export function openExternal(url: string): void {
  if (webApp) webApp.openLink(url)
  else window.open(url, '_blank', 'noopener')
}

/** Closes the Mini App so the user lands in the bot chat. */
export function closeToChat(): void {
  webApp?.close()
}

/** Yes/no question: Telegram's own dialog inside the app, the browser's elsewhere. */
export function confirmAction(message: string): Promise<boolean> {
  if (webApp?.showConfirm && isTelegram) {
    return new Promise((resolve) => {
      try {
        webApp.showConfirm!(message, resolve)
      } catch {
        resolve(window.confirm(message))
      }
    })
  }
  return Promise.resolve(window.confirm(message))
}
