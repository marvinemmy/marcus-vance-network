/**
 * Langage haptique premium — une seule source pour toute l'app.
 *
 * Wrappers minces autour d'expo-haptics, avec import PARESSEUX et repli no-op :
 * si le module natif est indisponible (web, dev sans build natif, plateforme
 * sans moteur haptique), chaque appel devient silencieusement inoffensif.
 *
 * Vocabulaire (à utiliser partout au lieu d'appeler expo-haptics directement) :
 *   light()   — tap léger / défilement / micro-feedback
 *   select()  — sélection (onglet, item, toggle)
 *   success() — réussite / récompense / déblocage validé
 *   unlock()  — déblocage marquant (séquence montante)
 *   error()   — échec / action refusée
 *   impact()  — impact franc (validation d'action forte)
 */

// Type minimal du module natif — évite d'importer les types au build.
type HapticsModule = {
  selectionAsync: () => Promise<void>
  impactAsync: (style: any) => Promise<void>
  notificationAsync: (type: any) => Promise<void>
  ImpactFeedbackStyle: { Light: any; Medium: any; Heavy: any }
  NotificationFeedbackType: { Success: any; Warning: any; Error: any }
}

let _mod: HapticsModule | null | undefined // undefined = pas encore tenté, null = indispo

function mod(): HapticsModule | null {
  if (_mod !== undefined) return _mod
  try {
    // Import paresseux : n'est chargé qu'au premier feedback réel.
    _mod = require('expo-haptics') as HapticsModule
  } catch {
    _mod = null
  }
  return _mod
}

// N'importe quelle erreur (module absent, plateforme muette) est avalée :
// une vibration ne doit JAMAIS casser un flux produit.
function safe(fn: (m: HapticsModule) => Promise<void> | void) {
  try {
    const m = mod()
    if (m) Promise.resolve(fn(m)).catch(() => {})
  } catch {}
}

export const haptics = {
  /** Tap léger — défilement, micro-interaction. */
  light() {
    safe(m => m.impactAsync(m.ImpactFeedbackStyle.Light))
  },
  /** Sélection — onglet, item de liste, toggle. */
  select() {
    safe(m => m.selectionAsync())
  },
  /** Réussite — récompense, fin de leçon, validation. */
  success() {
    safe(m => m.notificationAsync(m.NotificationFeedbackType.Success))
  },
  /**
   * Déblocage marquant — succès + léger rebond, pour les moments « waouh »
   * (nouveau palier, certificat, badge). Séquence courte non bloquante.
   */
  unlock() {
    safe(m => {
      m.notificationAsync(m.NotificationFeedbackType.Success)
      setTimeout(() => {
        try { m.impactAsync(m.ImpactFeedbackStyle.Light) } catch {}
      }, 90)
    })
  },
  /** Échec / action refusée. */
  error() {
    safe(m => m.notificationAsync(m.NotificationFeedbackType.Error))
  },
  /** Impact franc — validation d'une action forte (envoi, achat confirmé). */
  impact() {
    safe(m => m.impactAsync(m.ImpactFeedbackStyle.Medium))
  },
}

export default haptics
