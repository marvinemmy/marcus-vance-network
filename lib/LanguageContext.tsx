import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import * as SecureStore from 'expo-secure-store'
import { type Lang, type T, TRANSLATIONS, SUPPORTED_LANGS } from './i18n'
import { api, db } from './api-client'

const STORAGE_KEY = 'mv_lang'

function detectDeviceLang(): Lang {
  try {
    const locale = Intl.DateTimeFormat().resolvedOptions().locale ?? 'en'
    const code = locale.split('-')[0].toLowerCase() as Lang
    return SUPPORTED_LANGS.includes(code) ? code : 'en'
  } catch {
    return 'en'
  }
}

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
      const stored = await SecureStore.getItemAsync(STORAGE_KEY).catch(() => null)
      if (stored && SUPPORTED_LANGS.includes(stored as Lang)) {
        setLangState(stored as Lang)
      } else {
        // Première ouverture : utilise la langue du téléphone
        const detected = detectDeviceLang()
        setLangState(detected)
        SecureStore.setItemAsync(STORAGE_KEY, detected).catch(() => {})
      }
    }
    loadLang()
  }, [])

  // Hydratation depuis la langue du COMPTE après connexion. profiles.language est la
  // source autoritaire (cf. backend : l'IA/serveur répondent dans la langue du compte).
  // Sans ceci, l'app restait figée sur la langue de l'appareil/SecureStore même quand
  // le compte connecté a une autre langue (ex. re-login sur un autre téléphone).
  useEffect(() => {
    const { data } = db.auth.onAuthStateChange((event) => {
      if (event !== 'SIGNED_IN') return
      api('/api/profile')
        .then(p => {
          const l = String(p?.language ?? '').toLowerCase()
          if (l && SUPPORTED_LANGS.includes(l as Lang)) {
            setLangState(l as Lang)
            SecureStore.setItemAsync(STORAGE_KEY, l).catch(() => {})
          }
        })
        .catch(() => {})
    })
    return () => { try { data.subscription.unsubscribe() } catch {} }
  }, [])

  function setLang(l: Lang) {
    setLangState(l)
    SecureStore.setItemAsync(STORAGE_KEY, l).catch(() => {})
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
