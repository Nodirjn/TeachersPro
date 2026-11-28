import i18n from 'i18next'
import { useTranslation } from 'react-i18next'

import { isLanguage, setLanguage, type Language } from '@/i18n'

import en from './locales/en.json'
import ko from './locales/ko.json'
import ru from './locales/ru.json'
import tr from './locales/tr.json'
import uz from './locales/uz.json'

/**
 * The admin panel's own translations (namespace "admin"). Uzbek is the source
 * language; missing keys fall back to English like the Mini App.
 */
const BUNDLES: Record<Language, object> = { uz, en, ru, ko, tr }
for (const [lang, bundle] of Object.entries(BUNDLES)) {
  i18n.addResourceBundle(lang, 'admin', bundle, true, true)
}

const KEY = 'ustozpro.admin.lang'

export function savedAdminLanguage(): Language | null {
  try {
    const value = localStorage.getItem(KEY)
    return isLanguage(value) ? value : null
  } catch {
    return null
  }
}

export function setAdminLanguage(language: Language): void {
  setLanguage(language)
  try {
    localStorage.setItem(KEY, language)
  } catch {
    /* private mode */
  }
}

export const useAdminT = () => useTranslation('admin')
