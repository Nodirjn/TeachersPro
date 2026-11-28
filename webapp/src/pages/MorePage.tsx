import clsx from 'clsx'
import { GraduationCap } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { useAuth } from '@/auth/AuthProvider'
import { PageHeader } from '@/components/layout'
import { useBrand, useSchool } from '@/api/hooks'
import { isLanguage, LANGUAGE_NAMES, LANGUAGES } from '@/i18n'

export function MorePage() {
  const { t, i18n } = useTranslation()
  const { user, changeLanguage } = useAuth()
  const { school } = useSchool()
  const brand = useBrand()
  // Only the languages this school offers (all of them until the school loads).
  const offered = (school?.ui_languages ?? [...LANGUAGES]).filter(isLanguage)

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t('more.title')} back={false} />
      <div className="card flex items-center gap-4 p-5">
        <span className="grid size-14 place-items-center overflow-hidden rounded-full bg-brand-100 text-xl font-extrabold text-brand-600">
          {user.photo_url ? (
            <img src={user.photo_url} alt="" className="size-full object-cover" />
          ) : (
            user.first_name.slice(0, 1)
          )}
        </span>
        <div>
          <p className="text-lg font-extrabold">
            {user.first_name} {user.last_name}
          </p>
          <p className="text-sm text-ink-soft">
            {user.username ? `@${user.username} · ` : ''}
            {t(`more.role.${user.role}`)}
          </p>
        </div>
      </div>

      <div className="card flex flex-col gap-3 p-5">
        <p className="font-bold">{t('more.language')}</p>
        <p className="-mt-2 text-xs text-ink-soft">{t('more.languageHint')}</p>
        <div className="grid grid-cols-2 gap-2">
          {offered.map((language) => (
            <button
              key={language}
              type="button"
              onClick={() => void changeLanguage(language)}
              className={clsx(
                'pressable flex-1 rounded-2xl border-2 py-3 font-bold',
                i18n.language === language
                  ? 'border-brand-500 bg-brand-50 text-brand-700'
                  : 'border-line',
              )}
            >
              {LANGUAGE_NAMES[language].flag} {LANGUAGE_NAMES[language].name}
            </button>
          ))}
        </div>
      </div>

      <div className="card flex items-start gap-3 p-5 text-sm text-ink-soft">
        <GraduationCap className="shrink-0 text-brand-600" />
        <div>
          <p>{t('more.about', { school: brand.title })}</p>
          {school && (
            <p className="mt-2 font-semibold text-ink">
              {t('sections.learning', { language: school.target_language.name })}
            </p>
          )}
          <p className="mt-2 text-xs">{t('more.version', { version: __APP_VERSION__ })}</p>
        </div>
      </div>
    </div>
  )
}
