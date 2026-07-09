import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import * as SecureStore from 'expo-secure-store'
import { type Lang, type T, TRANSLATIONS } from './i18n'
import { api, db } from './api-client'
import { deviceLocaleCandidates } from './deviceLocale'
import { DEFAULT_LANG, resolveBootLang, resolveLoginLang, type LangSource } from './langResolve'

const STORAGE_KEY = 'mv_lang'
// Provenance de `mv_lang` : `'user'` (choix explicite) ou `'auto'` (langue de l'appareil).
// Sans cette distinction, une langue simplement DÉDUITE était persistée comme un choix,
// et le compte finissait par imposer la sienne juste après la connexion.
const SOURCE_KEY = 'mv_lang_source'
// Un choix explicite fait hors ligne (ou avant connexion) reste à écrire sur le compte.
const PENDING_KEY = 'mv_lang_pending'

type LanguageContextType = {
  lang: Lang
  setLang: (l: Lang) => void
  t: T
}

const LanguageContext = createContext<LanguageContextType>({
  lang: DEFAULT_LANG,
  setLang: () => {},
  t: TRANSLATIONS[DEFAULT_LANG],
})

/**
 * Langue de l'appareil, lue de façon SYNCHRONE dès le premier rendu. L'onboarding et
 * l'écran de connexion s'affichent donc directement dans la bonne langue, sans passer
 * par un rendu intermédiaire dans une autre.
 */
function initialLang(): Lang {
  try {
    return resolveBootLang({ deviceCandidates: deviceLocaleCandidates() }).lang
  } catch {
    return DEFAULT_LANG
  }
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initialLang)
  // Suivis en ref : le listener d'auth est enregistré une seule fois et doit lire
  // l'état COURANT, pas celui capturé à sa création.
  const langRef = useRef<Lang>(lang)
  const pendingRef = useRef(false)
  langRef.current = lang

  function persist(next: Lang, source: LangSource) {
    langRef.current = next
    setLangState(next)
    SecureStore.setItemAsync(STORAGE_KEY, next).catch(() => {})
    SecureStore.setItemAsync(SOURCE_KEY, source).catch(() => {})
  }

  function setPending(pending: boolean) {
    pendingRef.current = pending
    SecureStore.setItemAsync(PENDING_KEY, pending ? '1' : '0').catch(() => {})
  }

  /** Écrit la langue sur le compte. Le drapeau « à pousser » ne tombe qu'en cas de succès. */
  function pushToAccount(next: Lang) {
    api('/api/profile', { method: 'PATCH', body: JSON.stringify({ language: next }) })
      .then(() => setPending(false))
      .catch(() => setPending(true))
  }

  // Démarrage : un choix explicite antérieur prime sur la langue de l'appareil.
  useEffect(() => {
    let cancelled = false
    async function loadLang() {
      const [storedLang, storedSource, pending] = await Promise.all([
        SecureStore.getItemAsync(STORAGE_KEY).catch(() => null),
        SecureStore.getItemAsync(SOURCE_KEY).catch(() => null),
        SecureStore.getItemAsync(PENDING_KEY).catch(() => null),
      ])
      if (cancelled) return
      pendingRef.current = pending === '1'
      const { lang: resolved, source } = resolveBootLang({
        storedLang,
        storedSource: storedSource === 'user' ? 'user' : 'auto',
        deviceCandidates: deviceLocaleCandidates(),
      })
      persist(resolved, source)
    }
    loadLang()
    return () => { cancelled = true }
  }, [])

  // Connexion : la langue du compte fait autorité UNIQUEMENT si elle a été définie.
  // Un compte neuf hérite de la langue affichée avant connexion — c'est ce qui évite
  // à un nouvel utilisateur de voir l'anglais puis le français.
  useEffect(() => {
    const { data } = db.auth.onAuthStateChange((event) => {
      if (event !== 'SIGNED_IN') return
      api('/api/profile')
        .then(profile => {
          const decision = resolveLoginLang({
            currentLang: langRef.current,
            pendingPush: pendingRef.current,
            accountLang: profile?.language ?? null,
          })
          if (decision.lang !== langRef.current) {
            persist(decision.lang, 'user')
          }
          if (decision.clearPending && !decision.pushToAccount) setPending(false)
          if (decision.pushToAccount) pushToAccount(decision.pushToAccount)
        })
        .catch(() => {})
    })
    return () => { try { data.subscription.unsubscribe() } catch {} }
  }, [])

  function setLang(next: Lang) {
    persist(next, 'user')
    setPending(true)
    pushToAccount(next)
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
