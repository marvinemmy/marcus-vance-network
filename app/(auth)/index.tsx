import { useEffect, useState } from 'react'
import { Redirect } from 'expo-router'
import * as SecureStore from 'expo-secure-store'

// Premier lancement → onboarding (les 6 slides). Une fois vu, on va direct au
// login. Sans ce flag, un nouvel utilisateur tombait sur l'écran de CONNEXION
// (email/mdp qu'il n'a pas), l'onboarding étant caché derrière un petit lien.
export const ONBOARDING_SEEN_KEY = 'mv_onboarding_seen'

export default function AuthIndex() {
  const [seen, setSeen] = useState<boolean | null>(null)

  useEffect(() => {
    SecureStore.getItemAsync(ONBOARDING_SEEN_KEY)
      .then(v => setSeen(v === '1'))
      .catch(() => setSeen(true)) // en cas d'erreur, ne pas ré-imposer l'onboarding
  }, [])

  // Court instant de résolution — le splash de _layout couvre déjà l'écran.
  if (seen === null) return null
  return <Redirect href={seen ? '/(auth)/login' : '/(auth)/onboarding'} />
}
