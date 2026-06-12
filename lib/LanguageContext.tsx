import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import * as SecureStore from 'expo-secure-store'
import { type Lang, type T, TRANSLATIONS, SUPPORTED_LANGS } from './i18n'
import { api } from './supabase'

const STORAGE_KEY = 'mv_lang'
const VERSION_KEY = 'mv_lang_v'
const LANG_VERSION = '2'  // bump to force-reset legacy users to 'en'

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
    async function loadLang() {
      const version = await SecureStore.getItemAsync(VERSION_KEY).catch(() => null)
      if (version !== LANG_VERSION) {
        // First launch after update — reset to English regardless of old stored value
        await SecureStore.setItemAsync(STORAGE_KEY, 'en').catch(() => {})
        await SecureStore.setItemAsync(VERSION_KEY, LANG_VERSION).catch(() => {})
        setLangState('en')
        return
      }
      const stored = await SecureStore.getItemAsync(STORAGE_KEY).catch(() => null)
      if (stored && SUPPORTED_LANGS.includes(stored as Lang)) {
        setLangState(stored as Lang)
      } else {
        setLangState('en')
        SecureStore.setItemAsync(STORAGE_KEY, 'en').catch(() => {})
      }
    }
    loadLang()
  }, [])

  function setLang(l: Lang) {
    setLangState(l)
    SecureStore.setItemAsync(STORAGE_KEY, l)
    SecureStore.setItemAsync(VERSION_KEY, LANG_VERSION).catch(() => {})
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
