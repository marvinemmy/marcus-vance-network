// Le commit que ce bundle JS porte REELLEMENT.
//
// `EXPO_PUBLIC_BUILD_SHA` est inline par Metro a l'endroit ou on le lit : la chaine finit
// donc litteralement dans le bundle empaquete. C'est le seul temoin qu'un APK ne peut pas
// heriter d'un autre build — et c'est ce qui manquait quand un `index.android.bundle` commite
// (fige a la v1.8.0) partait dans des APK « de test » qui ne testaient rien.
//
// Ne PAS verifier la fraicheur d'un bundle en y cherchant des chaines de traduction : Hermes
// stocke toute chaine contenant du non-ASCII en UTF-16, et Metro echappe le non-ASCII en
// \uXXXX. Une recherche UTF-8 ne les trouve donc pas, meme dans un bundle parfaitement a jour
// — le garde-fou condamnait alors ce qu'il protege. Un SHA est ASCII : il se cherche a l'octet.
export const BUILD_SHA: string = process.env.EXPO_PUBLIC_BUILD_SHA ?? 'dev'

// Ce qu'on montre a un humain (ecran Profil) : de quoi dire « le telephone teste bien CE code ».
export const BUILD_SHORT: string = BUILD_SHA.slice(0, 7)
