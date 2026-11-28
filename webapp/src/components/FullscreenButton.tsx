import clsx from 'clsx'
import { Maximize2, Minimize2 } from 'lucide-react'
import { useEffect, useState } from 'react'

import { canFullscreen, isFullscreen, onFullscreenChange, toggleFullscreen } from '@/lib/telegram'

/** Full screen on/off (hidden where the Telegram app is too old to support it). */
export function FullscreenButton({ className }: { className?: string }) {
  const [full, setFull] = useState(isFullscreen)
  useEffect(() => onFullscreenChange(() => setFull(isFullscreen())), [])
  if (!canFullscreen) return null
  return (
    <button
      type="button"
      aria-label={full ? 'Exit full screen' : 'Full screen'}
      onClick={toggleFullscreen}
      className={clsx(
        'grid size-9 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700',
        className,
      )}
    >
      {full ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
    </button>
  )
}
