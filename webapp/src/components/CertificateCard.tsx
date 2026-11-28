import { useQuery } from '@tanstack/react-query'
import { Award } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui'
import { api, post } from '@/lib/api'
import { haptic } from '@/lib/telegram'

/** Shown on a finished course: the bot sends the student a PDF certificate. */
export function CertificateCard({ slug }: { slug: string }) {
  const { t } = useTranslation()
  const query = useQuery({
    queryKey: ['certificate', slug],
    queryFn: () => api<{ available: boolean; code: string | null }>(`/courses/${slug}/certificate`),
  })
  const [state, setState] = useState<'idle' | 'busy' | 'sent' | 'error'>('idle')
  if (!query.data?.available) return null

  const send = async () => {
    setState('busy')
    try {
      const res = await post<{ code: string; sent: boolean }>(`/courses/${slug}/certificate`)
      setState(res.sent ? 'sent' : 'error')
      haptic(res.sent ? 'success' : 'error')
    } catch {
      setState('error')
    }
  }

  return (
    <div className="card flex flex-col gap-3 bg-gradient-to-br from-amber-50 to-white p-5">
      <div className="flex items-center gap-3">
        <span className="grid size-12 place-items-center rounded-2xl bg-amber-400 text-white shadow-card">
          <Award size={26} />
        </span>
        <div>
          <p className="text-lg font-extrabold">{t('certificate.title')}</p>
          <p className="text-sm text-ink-soft">{t('certificate.text')}</p>
        </div>
      </div>
      <Button disabled={state === 'busy'} onClick={() => void send()}>
        🎓 {state === 'sent' ? t('certificate.sent') : t('certificate.get')}
      </Button>
      {state === 'error' && <p className="text-sm text-rose-600">{t('errors.generic')}</p>}
    </div>
  )
}
