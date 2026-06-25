// Mini-bus pour déclencher la visite guidée depuis n'importe où (ex. bouton Profil).
// Le modal vit dans le layout des onglets et s'enregistre ici.
let _open: (() => void) | null = null

export function registerWalkthrough(fn: (() => void) | null) {
  _open = fn
}

export function openWalkthrough() {
  _open?.()
}

export const WALKTHROUGH_SEEN_KEY = 'mvn_walkthrough_seen_v1'
