import { CheckCircle2, MessageCircle, Play } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { useSendVideo } from '@/api/hooks'
import { Button } from '@/components/ui'
import { ApiError } from '@/lib/api'
import { closeToChat, haptic, isTelegram } from '@/lib/telegram'

/**
 * Lesson videos hosted in Telegram: the bot sends the video to the student's chat
 * with forwarding and saving disabled. The file never passes through the Mini App.
 */
export function TelegramVideoCard({ lessonId, title }: { lessonId: number; title: string }) {
  const { t } = useTranslation()
  const send = useSendVideo(lessonId)

  const error =
    send.error instanceof ApiError && send.error.detail === 'bot_not_started'
      ? t('lesson.botNotStarted')
      : send.error
        ? t('lesson.sendFailed')
        : null

  return (
    <div className="card overflow-hidden">
      <button
        type="button"
        disabled={send.isPending}
        onClick={() => send.mutate(undefined, { onSuccess: () => haptic('success') })}
        className="group relative flex aspect-video w-full flex-col items-center justify-center gap-3 bg-gradient-to-br from-brand-600 via-brand-500 to-fuchsia-400 text-white"
      >
        <span className="grid size-16 place-items-center rounded-full bg-white/25 backdrop-blur transition-transform group-active:scale-95">
          <Play size={30} fill="currentColor" className="ml-1" />
        </span>
        <span className="px-6 text-center text-lg font-extrabold">{title}</span>
        <span className="flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1 text-xs font-semibold">
          <MessageCircle size={14} /> {t('lesson.watchVideo')}
        </span>
      </button>

      <div className="flex flex-col gap-3 p-4">
        {send.isSuccess ? (
          <>
            <p className="flex items-center gap-2 font-semibold text-emerald-700">
              <CheckCircle2 size={18} /> {t('lesson.videoSent')}
            </p>
            {isTelegram && <Button onClick={closeToChat}>{t('lesson.goToChat')}</Button>}
          </>
        ) : (
          <p className="text-sm text-ink-soft">{t('lesson.videoInChat')}</p>
        )}
        {error && <p className="text-sm font-semibold text-rose-600">{error}</p>}
      </div>
    </div>
  )
}
