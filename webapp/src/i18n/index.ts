import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'

import en from './en.json'
import ko from './ko.json'
import ru from './ru.json'
import tr from './tr.json'
import uz from './uz.json'

/**
 * Interface languages. A school chooses which of them its students may use
 * (`ui_languages` in /me/school). Missing keys fall back to English, so a new
 * language can ship with the core screens translated first.
 */
export const LANGUAGES = ['uz', 'en', 'ru', 'ko', 'tr'] as const
export type Language = (typeof LANGUAGES)[number]

export const LANGUAGE_NAMES: Record<Language, { name: string; flag: string }> = {
  uz: { name: 'O‘zbekcha', flag: '🇺🇿' },
  en: { name: 'English', flag: '🇬🇧' },
  ru: { name: 'Русский', flag: '🇷🇺' },
  ko: { name: '한국어', flag: '🇰🇷' },
  tr: { name: 'Türkçe', flag: '🇹🇷' },
}

export function isLanguage(value: string | null | undefined): value is Language {
  return !!value && (LANGUAGES as readonly string[]).includes(value)
}

function initialLanguage(): Language {
  try {
    const saved = localStorage.getItem('lang')
    if (isLanguage(saved)) return saved
  } catch {
    /* storage may be unavailable inside some webviews */
  }
  const tg = window.Telegram?.WebApp.initDataUnsafe.user?.language_code?.slice(0, 2)
  return isLanguage(tg) ? tg : 'uz'
}

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    uz: { translation: uz },
    ru: { translation: ru },
    ko: { translation: ko },
    tr: { translation: tr },
  },
  lng: initialLanguage(),
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
})

export function setLanguage(language: Language): void {
  void i18n.changeLanguage(language)
  document.documentElement.lang = language
  try {
    localStorage.setItem('lang', language)
  } catch {
    /* ignore */
  }
}

export default i18n
