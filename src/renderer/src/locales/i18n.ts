import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import type { AppLanguage } from '../../../shared/ipc'
import en from './en.json'
import tr from './tr.json'

const STORAGE_KEY = 'kobipdf.language'

/** The language picked in the app; until then the phone's or computer's own language (Turkish or else English). */
function initialLanguage(): AppLanguage {
  const saved = localStorage.getItem(STORAGE_KEY)
  if (saved === 'en' || saved === 'tr') return saved
  const system = navigator.languages?.[0] ?? navigator.language ?? ''
  return system.toLowerCase().startsWith('tr') ? 'tr' : 'en'
}

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, tr: { translation: tr } },
  lng: initialLanguage(),
  fallbackLng: 'en',
  interpolation: { escapeValue: false }
})

document.documentElement.lang = i18n.language

export function setLanguage(lang: AppLanguage): void {
  localStorage.setItem(STORAGE_KEY, lang)
  document.documentElement.lang = lang
  void i18n.changeLanguage(lang)
}

export default i18n
