import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import * as SecureStore from 'expo-secure-store'
import { type Lang, type T, TRANSLATIONS, SUPPORTED_LANGS } from './i18n'

const STORAGE_KEY = 'mv_lang'

type LanguageContextType = {
  lang: Lang
  setLang: (l: Lang) => void
  t: T
}

const LanguageContext = createContext<LanguageContextType>({
  lang: 'fr',
  setLang: () => {},
  t: TRANSLATIONS['fr'],
})

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>('fr')

  useEffect(() => {
    SecureStore.getItemAsync(STORAGE_KEY).then((stored) => {
      if (stored && SUPPORTED_LANGS.includes(stored as Lang)) {
        setLangState(stored as Lang)
      }
    })
  }, [])

  function setLang(l: Lang) {
    setLangState(l)
    SecureStore.setItemAsync(STORAGE_KEY, l)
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
