import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import * as SecureStore from 'expo-secure-store'
import { type Lang, type T, TRANSLATIONS, SUPPORTED_LANGS } from './i18n'
import { api } from './supabase'

const STORAGE_KEY = 'mv_lang'

type LanguageContextType = {
  lang: Lang
  setLang: (l: Lang) => void
  t: T
}

const LanguageContext = createContext<LanguageContextType>({
  lang: 'en',
  setLang: () => {},
  t: TRANSLATIONS['en'],
})

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>('en')

  useEffect(() => {
    SecureStore.getItemAsync(STORAGE_KEY).then((stored) => {
      if (stored && SUPPORTED_LANGS.includes(stored as Lang)) {
        setLangState(stored as Lang)
      } else {
        // First launch: default to English and persist it
        setLangState('en')
        SecureStore.setItemAsync(STORAGE_KEY, 'en').catch(() => {})
      }
    })
  }, [])

  function setLang(l: Lang) {
    setLangState(l)
    SecureStore.setItemAsync(STORAGE_KEY, l)
    // Sync language to server so notifications are sent in correct language
    api('/api/profile', { method: 'PATCH', body: JSON.stringify({ language: l }) }).catch(() => {})
  }

  return (
    <LanguageContext.Provider value={{ lang, setLang, t: TRANSLATIONS[lang] }}>
      {children}
    </LanguageContext.Provider>
  )
}

export function useLang() {
  return useContext(LanguageContext)
}
