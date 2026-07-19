// dmKeyStore.js — POLITIQUE de persistance de la clé privée d'identité.
//
// POURQUOI CE MODULE EXISTE.
// La règle « le fichier en clair ne doit exister QUE si SecureStore est réellement
// indisponible » vivait dans `dm-crypto.ts`, qui importe `expo-secure-store` et
// `expo-file-system` : INIMPORTABLE par Node. Faute de pouvoir l'exécuter, la preuve se
// réduisait à une expression régulière sur le texte source —
// `!/writeAsStringAsync\(\s*SK_FILE\s*,\s*b64\s*\)/` — qui ne dit RIEN du comportement :
// elle passe au vert si l'écriture en clair est écrite autrement (variable renommée,
// concaténation, helper). C'est exactement le défaut « le test valide par RegExp » qu'on
// condamne par ailleurs ; il n'y avait aucune raison de le tolérer ici.
//
// La politique est donc isolée ICI, en CommonJS pur, dépendances INJECTÉES (`secure`,
// `file`, `crypto`). `dm-crypto.ts` n'est plus qu'un câblage vers les modules expo, et le
// test exécute la vraie décision : quel support, dans quel cas, avec quel contenu.
//
// LA POLITIQUE, en une phrase : SecureStore d'abord et PROUVÉ par relecture ; le fichier
// seulement s'il a échoué, et alors CHIFFRÉ ; jamais les deux ; jamais en clair ; et si
// rien ne peut être chiffré, on n'écrit RIEN (fail-closed) plutôt que « faire marcher ».

'use strict'

/** Support effectivement utilisé pour la clé privée. Exposé à l'UI : un repli doit SE VOIR. */
const MODE = {
  UNKNOWN: 'unknown',            // rien n'a encore été tenté
  SECURE: 'secure_store',        // nominal — trousseau matériel (Android Keystore)
  FILE: 'encrypted_file',        // DÉGRADÉ — fichier chiffré, keystore défaillant
  NONE: 'none',                  // rien n'a pu être persisté
}

/**
 * @param deps.secure { get(key), set(key, value) } — trousseau ; peut lever.
 * @param deps.file   { read(path), write(path, data), exists(path) } — peut lever.
 * @param deps.crypto { seal(plain, key), open(wire, key), fallbackKey() } — `fallbackKey()`
 *                    rend la clé de chiffrement du repli, ou null si impossible.
 * @param deps.paths  { secretKey, file }
 */
function createKeyPersistence(deps) {
  const { secure, file, crypto } = deps
  const paths = deps.paths || {}
  const SK_KEY = paths.secretKey || 'mv_dm_identity_sk'
  const SK_FILE = paths.file || ''
  const log = deps.log || console

  let _mode = MODE.UNKNOWN

  /** Support réellement utilisé. `encrypted_file` = mode dégradé, à SIGNALER dans l'UI. */
  function mode() { return _mode }

  /**
   * Persiste la clé. Renvoie true seulement si la persistance est PROUVÉE par relecture.
   *
   * L'ancien code écrivait le trousseau ET le fichier dans TOUS les cas : sur 100 % des
   * appareils la clé X25519 traînait en base64 lisible dans `documentDirectory`, récupérable
   * par une simple sauvegarde ADB. Le commentaire vendait un « repli » ; le code en faisait
   * un doublon systématique. Ici le fichier n'est touché QUE si le trousseau a échoué.
   */
  async function write(b64) {
    // 1. Trousseau, puis RELECTURE. Sans elle, une écriture avalée en silence (le cas réel
    //    des Android bas de gamme) passerait pour un succès et l'identité serait perdue au
    //    redémarrage — donc tous les messages reçus deviendraient illisibles.
    try {
      await secure.set(SK_KEY, b64)
      const relu = await secure.get(SK_KEY)
      if (relu === b64) {
        _mode = MODE.SECURE
        return true
      }
    } catch { /* on tombe dans le repli */ }

    // 2. Repli fichier — CHIFFRÉ, et seulement maintenant.
    log.warn('[dm-crypto] SecureStore ne persiste pas sur cet appareil — repli fichier chiffré')
    if (!SK_FILE) { _mode = MODE.NONE; return false }
    try {
      const key = await crypto.fallbackKey()
      // Fail-closed : sans chiffrement possible on n'écrit RIEN. Écrire la clé en clair
      // « pour que ça marche quand même » serait précisément le défaut qu'on corrige.
      if (!key) { _mode = MODE.NONE; return false }
      const scelle = crypto.seal(b64, key)
      if (!scelle || scelle === b64) { _mode = MODE.NONE; return false }
      await file.write(SK_FILE, scelle)
      const relu = String((await file.read(SK_FILE)) || '').trim()
      if (relu !== scelle) { _mode = MODE.NONE; return false }
      _mode = MODE.FILE
      return true
    } catch {
      _mode = MODE.NONE
      return false
    }
  }

  /**
   * Relit la clé. `{ b64, corrupt }` — `corrupt:true` signifie « quelque chose EXISTE mais ne
   * se relit pas ». La distinction est vitale : confondre « illisible » et « absent » ferait
   * régénérer une identité, et tous les messages chiffrés pour l'ancienne clé seraient perdus
   * à jamais.
   */
  async function read() {
    try {
      const v = await secure.get(SK_KEY)
      if (v) { _mode = MODE.SECURE; return { b64: v, corrupt: false } }
    } catch { /* on tente le repli */ }

    if (!SK_FILE) return { b64: null, corrupt: false }
    try {
      if (!(await file.exists(SK_FILE))) return { b64: null, corrupt: false }
      const raw = String((await file.read(SK_FILE)) || '').trim()
      if (!raw) return { b64: null, corrupt: false }
      const key = await crypto.fallbackKey()
      if (!key) return { b64: null, corrupt: true }
      const plain = crypto.open(raw, key)
      if (plain === null || plain === undefined) return { b64: null, corrupt: true }
      _mode = MODE.FILE
      return { b64: plain, corrupt: false }
    } catch {
      return { b64: null, corrupt: true }
    }
  }

  return { read, write, mode, MODE }
}

module.exports = { createKeyPersistence, MODE }
