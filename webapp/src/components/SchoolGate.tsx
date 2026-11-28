import { PauseCircle } from 'lucide-react'
import { useEffect, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { useBrand, useSchool } from '@/api/hooks'
import { useAuth } from '@/auth/AuthProvider'
import { Button } from '@/components/ui'
import { isLanguage, setLanguage } from '@/i18n'
import { closeToChat, isTelegram } from '@/lib/telegram'

/**
 * Applies the school's settings once they load:
 * - the interface language must be one the school offers;
 * - when the school's subscription has ended, students see a "paused" screen
 *   (teachers still get in, to see what their students see).
 */
export function SchoolGate({ children }: { children: ReactNode }) {
  const { t, i18n } = useTranslation()
  const { school } = useSchool()
  const { user } = useAuth()
  const brand = useBrand()

  useEffect(() => {
    if (!school) return
    if (!school.ui_languages.includes(i18n.language) && isLanguage(school.language)) {
      setLanguage(school.language)
    }
    document.documentElement.dataset.target = school.target_language.code
  }, [school, i18n.language])

  if (school && !school.billing.open && user.role !== 'admin') {
    return (
      <div className="grid min-h-dvh place-items-center p-8 text-center">
        <div className="flex max-w-80 flex-col items-center gap-4">
          <span className="grid size-16 place-items-center rounded-3xl bg-amber-100 text-amber-600">
            <PauseCircle size={34} />
          </span>
          <h1 className="text-xl font-extrabold">{t('sections.closed.title')}</h1>
          <p className="text-ink-soft">{t('sections.closed.text', { school: brand.title })}</p>
          {isTelegram && (
            <Button variant="soft" onClick={closeToChat}>
              {t('sections.closed.toChat')}
            </Button>
          )}
        </div>
      </div>
    )
  }
  return <>{children}</>
}
