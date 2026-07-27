/**
 * api-client.ts — Client de l'API maison (api.marcusvance.com).
 *
 * Ce fichier N'UTILISE PAS Supabase. Il expose une façade `db` dont l'API
 * fluente (`.from().select().eq()...`) IMITE l'ancienne interface
 * @supabase/supabase-js, uniquement pour limiter les changements aux call sites
 * historiques. Toutes les requêtes partent en REST vers le backend FastAPI maison.
 */

import * as SecureStore from 'expo-secure-store'
import * as FileSystem from 'expo-file-system/legacy'
import { resolveUploadUrl } from './uploadUrl'

const API_BASE = (process.env.EXPO_PUBLIC_API_URL ?? '').trim() || 'https://api.marcusvance.com'

// ── Token storage (résilient) ───────────────────────────────────────────────────
//
// Sur certains Android bas de gamme (ex. Oukitel), l'Android Keystore de
// SecureStore échoue à PERSISTER en silence (l'écriture est avalée) → au
// relancement le token a disparu et l'utilisateur doit se reconnecter à CHAQUE
// ouverture. Pour garantir la persistance de session, on écrit AUSSI le token
// dans un fichier privé de l'app (sandbox) et on lit ce repli si SecureStore est
// vide. Le JWT expire de toute façon ; la persistance prime sur le chiffrement
// keystore pour un token de session.

const TOKEN_KEY = 'elise_access_token'
const TOKEN_FILE = (FileSystem.documentDirectory ?? '') + '.mv_session'

async function _fileGet(): Promise<string | null> {
  try {
    if (!TOKEN_FILE) return null
    const info = await FileSystem.getInfoAsync(TOKEN_FILE)
    if (!info.exists) return null
    const v = (await FileSystem.readAsStringAsync(TOKEN_FILE)).trim()
    return v || null
  } catch { return null }
}
async function _fileSet(t: string) {
  try { if (TOKEN_FILE) await FileSystem.writeAsStringAsync(TOKEN_FILE, t) } catch {}
}
async function _fileDel() {
  try { if (TOKEN_FILE) await FileSystem.deleteAsync(TOKEN_FILE, { idempotent: true }) } catch {}
}

async function getToken(): Promise<string | null> {
  let t: string | null = null
  try { t = await SecureStore.getItemAsync(TOKEN_KEY) } catch {}
  if (t) return t
  // Repli fichier — SecureStore n'a rien persisté sur cet appareil.
  const f = await _fileGet()
  if (f) { try { await SecureStore.setItemAsync(TOKEN_KEY, f) } catch {} }  // re-seed best-effort
  return f
}
async function setToken(t: string) {
  try { await SecureStore.setItemAsync(TOKEN_KEY, t) } catch {}
  await _fileSet(t)  // toujours mirrorer sur fichier (persistance garantie)
}
async function clearToken() {
  try { await SecureStore.deleteItemAsync(TOKEN_KEY) } catch {}
  await _fileDel()
}

// ── HTTP helper ────────────────────────────────────────────────────────────────

function _friendlyError(status: number, detail?: string): string {
  if (status === 0)   return 'Connexion impossible. Vérifiez votre connexion internet et réessayez.'
  if (status === 401) return detail || 'Email ou mot de passe incorrect.'
  if (status === 402) return detail || 'Crédits insuffisants pour effectuer cette action.'
  if (status === 403) return 'Vous n\'avez pas accès à cette ressource.'
  if (status === 404) return 'Contenu introuvable.'
  if (status === 429) return 'Trop de tentatives. Veuillez patienter avant de réessayer.'
  if (status >= 500)  return 'Le service est momentanément indisponible. Réessayez dans quelques instants.'
  // Use server detail only if it looks user-friendly (no technical jargon)
  if (detail && detail.length < 120 && !/Exception|Error|stack|fetch|connect|socket|null|undefined|\d{3}\.\d/i.test(detail)) {
    return detail
  }
  return 'Une erreur est survenue. Veuillez réessayer.'
}

export async function api(path: string, options: RequestInit = {}): Promise<any> {
  const token = await getToken()
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> || {}),
  }
  if (token) headers['Authorization'] = `Bearer ${token}`
  let res: Response
  try {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 20000)
    res = await fetch(`${API_BASE}${path}`, { ...options, headers, signal: controller.signal })
    clearTimeout(timeout)
  } catch {
    throw { status: 0, message: _friendlyError(0) }
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    // 401 sur un appel AUTHENTIFIÉ (hors endpoints /auth/*, qui portent le vrai
    // « email/mdp incorrect ») = session expirée/invalide. On nettoie le token et
    // on émet SIGNED_OUT pour renvoyer proprement vers l'écran de connexion, au lieu
    // d'afficher « email ou mot de passe incorrect » sur un écran quelconque.
    if (res.status === 401 && !path.startsWith('/auth/')) {
      await clearToken()
      _session = null
      try { await SecureStore.deleteItemAsync('mv_cached_user') } catch {}
      try { await SecureStore.deleteItemAsync('last_auth_state') } catch {}
      _notify('SIGNED_OUT', null)
      throw { status: 401, message: 'Session expirée. Veuillez vous reconnecter.' }
    }
    throw { status: res.status, message: _friendlyError(res.status, data.detail) }
  }
  return data
}

async function apiForm(path: string, formData: FormData): Promise<any> {
  const token = await getToken()
  const headers: Record<string, string> = {}
  if (token) headers['Authorization'] = `Bearer ${token}`
  let res: Response
  try {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 20000)
    res = await fetch(`${API_BASE}${path}`, { method: 'POST', headers, body: formData, signal: controller.signal })
    clearTimeout(timeout)
  } catch {
    throw { status: 0, message: _friendlyError(0) }
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    // Même traitement du 401 que api() : une session expirée sur un upload
    // authentifié doit nettoyer le token + émettre SIGNED_OUT (retour login propre),
    // au lieu de laisser l'utilisateur bloqué sur un « échec » opaque. apiForm ne
    // sert que des endpoints authentifiés (uploads) → pas d'exception /auth/*.
    if (res.status === 401) {
      await clearToken()
      _session = null
      try { await SecureStore.deleteItemAsync('mv_cached_user') } catch {}
      try { await SecureStore.deleteItemAsync('last_auth_state') } catch {}
      _notify('SIGNED_OUT', null)
      throw { status: 401, message: 'Session expirée. Veuillez vous reconnecter.' }
    }
    throw { status: res.status, message: _friendlyError(res.status, data.detail) }
  }
  return data
}

// ── Auth ───────────────────────────────────────────────────────────────────────

let _session: any = null
const _listeners: Array<(e: string, s: any) => void> = []
function _notify(event: string, session: any) { _listeners.forEach(fn => fn(event, session)) }

const auth = {
  /**
   * Ce que l'app doit savoir avant d'afficher son formulaire d'inscription : longueur
   * minimale du mot de passe, cadeau de bienvenue à annoncer, et surtout si le serveur
   * exige un captcha (que l'app native ne sait pas résoudre → repli signup web).
   *
   * Ne lève jamais : sans réseau, on renvoie null et l'appelant décide. Un écran
   * d'inscription ne doit pas mourir parce qu'une config d'affichage n'a pas répondu.
   */
  async signupConfig(): Promise<{
    captcha_required: boolean
    min_password_length: number
    welcome_gems: number
    course_gem_cost: number
  } | null> {
    try {
      return await api('/auth/signup-config')
    } catch {
      return null
    }
  },

  async signUp({ email, password, ...profileData }: { email: string; password: string; [k: string]: any }) {
    try {
      const data = await api('/auth/register', { method: 'POST', body: JSON.stringify({ email, password, ...profileData }) })
      await setToken(data.access_token)
      _session = { access_token: data.access_token, user: data.user }
      _notify('SIGNED_IN', _session)
      // `welcome_gems` / `referral_applied` étaient calculés par le serveur puis JETÉS
      // ici : l'app ne pouvait pas annoncer le cadeau qui rend le 1er cours gratuit —
      // le nouvel inscrit atterrissait devant un catalogue verrouillé sans savoir qu'il
      // avait déjà de quoi l'ouvrir.
      return {
        data: {
          user: data.user,
          session: _session,
          welcome_gems: Number(data.welcome_gems ?? 0),
          course_gem_cost: Number(data.course_gem_cost ?? 0),
          referral_applied: Boolean(data.referral_applied),
        },
        error: null,
      }
    } catch (e: any) {
      return { data: null, error: { message: e.message || 'Erreur inscription' } }
    }
  },

  async signInWithPassword({ email, password }: { email: string; password: string }) {
    try {
      const data = await api('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) })
      await setToken(data.access_token)
      _session = { access_token: data.access_token, user: data.user }
      _notify('SIGNED_IN', _session)
      return { data: { user: data.user, session: _session }, error: null }
    } catch (e: any) {
      return { data: null, error: { message: e.message || 'Email ou mot de passe incorrect' } }
    }
  },

  async signOut() {
    await clearToken()
    _session = null
    // Réinitialise le streak (stocké au niveau appareil) pour qu'il ne fuite pas
    // vers le prochain compte connecté sur ce téléphone. Import paresseux : évite
    // le cycle d'import analytics <-> api-client.
    try { const { resetStreak } = require('./analytics'); await resetStreak() } catch {}
    // Purge l'état de gating persisté + user caché (sinon un autre compte hérite
    // du dernier état 'authed' résolu, cf. resolveAuthState dans _layout).
    try { await SecureStore.deleteItemAsync('last_auth_state') } catch {}
    try { await SecureStore.deleteItemAsync('mv_cached_user') } catch {}
    // Purge les repères « nouveau contenu » (mv_last_*_visit) : sinon le prochain
    // compte connecté sur ce téléphone hérite des badges/repères de visite du
    // compte précédent (fuite inter-comptes, cf. NewContentContext).
    try { await SecureStore.deleteItemAsync('mv_last_courses_visit') } catch {}
    try { await SecureStore.deleteItemAsync('mv_last_podcasts_visit') } catch {}
    _notify('SIGNED_OUT', null)
    return { error: null }
  },

  async getSession() {
    if (_session) return { data: { session: _session }, error: null }
    const token = await getToken()
    if (!token) return { data: { session: null }, error: null }
    try {
      const user = await api('/auth/me')
      try { await SecureStore.setItemAsync('mv_cached_user', JSON.stringify(user)) } catch {}
      _session = { access_token: token, user }
      return { data: { session: _session }, error: null }
    } catch (e: any) {
      if (e?.status === 401 || e?.status === 403) {
        await clearToken()
        try { await SecureStore.deleteItemAsync('mv_cached_user') } catch {}
        return { data: { session: null }, error: null }
      }
      // Network/server error — restore from cache to keep user logged in
      try {
        const cached = await SecureStore.getItemAsync('mv_cached_user')
        if (cached) {
          _session = { access_token: token, user: JSON.parse(cached) }
          return { data: { session: _session }, error: null }
        }
      } catch {}
      // No cache yet but token valid — return minimal session
      _session = { access_token: token, user: { id: 'pending', email: '' } }
      return { data: { session: _session }, error: null }
    }
  },

  async getUser() {
    const { data } = await auth.getSession()
    return { data: { user: data.session?.user ?? null }, error: null }
  },

  async refreshSession() {
    const result = await auth.getSession()
    if (result.data.session) _notify('SIGNED_IN', result.data.session)
    return result
  },

  onAuthStateChange(callback: (e: string, s: any) => void) {
    _listeners.push(callback)
    auth.getSession().then(({ data }) => {
      callback(data.session ? 'SIGNED_IN' : 'SIGNED_OUT', data.session)
    })
    return {
      data: {
        subscription: {
          unsubscribe: () => {
            const i = _listeners.indexOf(callback)
            if (i > -1) _listeners.splice(i, 1)
          },
        },
      },
    }
  },

  // Étape 1 du reset par question de sécurité : renvoie la question liée au compte
  // (ou null si aucune question définie). AUCUN email n'est envoyé.
  async forgotPassword(email: string): Promise<{ ok: boolean; question: string | null; error: { message: string } | null }> {
    try {
      const data = await api('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) })
      return { ok: !!data.ok, question: data.question ?? null, error: null }
    } catch (e: any) {
      return { ok: false, question: null, error: { message: e.message || 'Erreur' } }
    }
  },

  // Étape 2 : valide la réponse de sécurité et définit le nouveau mot de passe.
  async resetPasswordWithSecurityAnswer(email: string, securityAnswer: string, newPassword: string) {
    try {
      await api('/auth/reset-password', { method: 'POST', body: JSON.stringify({ email, security_answer: securityAnswer, new_password: newPassword }) })
      return { error: null }
    } catch (e: any) {
      return { error: { message: e.message || 'Réponse incorrecte ou requête invalide' } }
    }
  },

  // Définit/met à jour la question de sécurité du compte connecté.
  async setSecurityQuestion(question: string, answer: string) {
    try {
      await api('/auth/security-question', { method: 'POST', body: JSON.stringify({ question, answer }) })
      return { error: null }
    } catch (e: any) {
      return { error: { message: e.message || 'Erreur' } }
    }
  },

  async updateUser(data?: { data?: Record<string, any>; email?: string; password?: string }) {
    try {
      if (data?.data && Object.keys(data.data).length > 0) {
        await api('/api/profile', { method: 'PATCH', body: JSON.stringify(data.data) })
      }
      return { error: null }
    } catch (e: any) {
      return { error: { message: e.message || 'Erreur mise à jour profil' } }
    }
  },
}

// ── Query builder — compatible Supabase fluent API ────────────────────────────

// Endpoint map: table → REST path
const ENDPOINT_MAP: Record<string, string> = {
  profiles:           '/api/profile',
  courses:            '/api/courses',
  course_sections:    '/api/courses',
  lessons:            '/api/lessons',
  lesson_progress:    '/api/progress',
  podcasts:           '/api/podcasts',
  favorites:          '/api/favorites',
  unlocks:            '/api/unlocks',
  license_keys:       '/api/license/keys',
  license_activations:'/api/license/activations',
}

// Tables where mutations silently succeed (analytics/device — no endpoint yet)
const SILENT_TABLES = new Set(['device_tokens', 'app_sessions', 'user_locations', 'content_views'])

function from(table: string) {
  let _filters: Record<string, any> = {}
  let _select = '*'
  let _single = false
  let _limit: number | null = null
  let _order: string | null = null
  let _orderAsc = true
  let _countMode = false
  let _ilike: { col: string; pattern: string } | null = null
  let _or: string | null = null
  let _in: { col: string; vals: any[] } | null = null
  let _gt:  { col: string; val: any } | null = null
  let _gte: { col: string; val: any } | null = null
  let _lte: { col: string; val: any } | null = null
  let _mutation: null | { type: 'insert' | 'upsert' | 'update' | 'delete'; payload?: any } = null
  let _neqFilters: Array<{ col: string; val: any }> = []

  // Client-side filtering applied after fetch
  function _applyFilters(rows: any[]): any[] {
    let r = rows
    if (_ilike) {
      const term = _ilike.pattern.replace(/%/g, '').toLowerCase()
      r = r.filter(row => typeof row[_ilike!.col] === 'string' && row[_ilike!.col].toLowerCase().includes(term))
    }
    if (_or) {
      // Parse Supabase .or() syntax: "col1.ilike.%val%,col2.ilike.%val%"
      const parts = _or.split(',')
      r = r.filter(row =>
        parts.some(part => {
          const m = part.match(/^(.+?)\.(ilike|eq|neq|gt|gte|lt|lte)\.(.*)$/)
          if (!m) return false
          const [, col, op, rawVal] = m
          const cellVal = row[col]
          if (op === 'ilike') {
            const term = rawVal.replace(/%/g, '').toLowerCase()
            return typeof cellVal === 'string' && cellVal.toLowerCase().includes(term)
          }
          if (op === 'eq')  return cellVal == rawVal
          if (op === 'neq') return cellVal != rawVal
          if (op === 'gt')  return cellVal > rawVal
          if (op === 'gte') return cellVal >= rawVal
          if (op === 'lt')  return cellVal < rawVal
          if (op === 'lte') return cellVal <= rawVal
          return false
        })
      )
    }
    if (_in) {
      r = r.filter(row => _in!.vals.includes(row[_in!.col]))
    }
    if (_gt)  r = r.filter(row => row[_gt!.col]  >  _gt!.val)
    if (_gte) r = r.filter(row => row[_gte!.col] >= _gte!.val)
    if (_lte) r = r.filter(row => row[_lte!.col] <= _lte!.val)
    if (_neqFilters.length > 0) {
      for (const f of _neqFilters) r = r.filter(row => row[f.col] != f.val)
    }
    Object.entries(_filters).forEach(([k, v]) => {
      if (k === 'user_id') return // server already filters by JWT — skip client-side
      r = r.filter(row => row[k] == v)
    })
    if (_order) {
      r = [...r].sort((a, b) => {
        const av = a[_order!], bv = b[_order!]
        if (av == null && bv == null) return 0
        if (av == null) return _orderAsc ? 1 : -1
        if (bv == null) return _orderAsc ? -1 : 1
        const cmp = av < bv ? -1 : av > bv ? 1 : 0
        return _orderAsc ? cmp : -cmp
      })
    }
    if (_limit != null) r = r.slice(0, _limit)
    return r
  }

  const builder: any = {
    // ── Filters ──
    select(cols: any = '*', opts?: any) {
      _select = typeof cols === 'string' ? cols : '*'
      if (opts?.count) _countMode = true
      return builder
    },
    eq(col: string, val: any)     { _filters[col] = val; return builder },
    neq(col: string, val: any)    { _neqFilters.push({ col, val }); return builder },
    single()                       { _single = true; return builder },
    maybeSingle()                  { _single = true; return builder },
    limit(n: number)               { _limit = n; return builder },
    order(col: string, opts?: { ascending?: boolean }) {
      _order = col; _orderAsc = opts?.ascending !== false; return builder
    },
    ilike(col: string, pattern: string) { _ilike = { col, pattern }; return builder },
    or(conditions: string)         { _or = conditions; return builder },
    in(col: string, vals: any[])   { _in = { col, vals }; return builder },
    gt(col: string, val: any)      { _gt = { col, val }; return builder },
    gte(col: string, val: any)     { _gte = { col, val }; return builder },
    lte(col: string, val: any)     { _lte = { col, val }; return builder },
    not(col: string, op: string, val: any) { if (op === 'eq') _neqFilters.push({ col, val }); return builder },

    // ── Mutations (lazy — executed on await) ──
    insert(payload: any)  { _mutation = { type: 'insert', payload }; return builder },
    upsert(payload: any)  { _mutation = { type: 'upsert', payload }; return builder },
    update(payload: any)  { _mutation = { type: 'update', payload }; return builder },
    delete()              { _mutation = { type: 'delete' }; return builder },

    // ── Execution ──
    then(resolve: (r: any) => any, reject?: (e: any) => any) {
      return builder._exec().then(resolve, reject)
    },

    async _exec(): Promise<{ data: any; error: any; count?: number | null }> {
      try {
        if (SILENT_TABLES.has(table)) return { data: null, error: null, count: null }
        if (_mutation) return await builder._execMutation()
        return await builder._execQuery()
      } catch (e: any) {
        return { data: null, error: { message: e.message || 'Erreur API' }, count: null }
      }
    },

    async _execQuery(): Promise<{ data: any; error: any; count?: number | null }> {
      const endpoint = ENDPOINT_MAP[table]
      if (!endpoint) return { data: null, error: { message: `Table ${table} non supportée` }, count: null }

      let url = endpoint
      if (_filters['slug'])    url = `/api/courses/${encodeURIComponent(_filters['slug'])}`
      // profiles uses JWT auth — server already knows user from token, no id in URL
      else if (_filters['id'] && table !== 'profiles') url = `${endpoint}/${encodeURIComponent(String(_filters['id']))}`
      else if (table === 'license_keys' && _filters['key']) url = `/api/license/key/${encodeURIComponent(_filters['key'])}`

      let data = await api(url)

      // Apply client-side filters when we get an array back
      if (Array.isArray(data)) data = _applyFilters(data)

      const count = _countMode ? (Array.isArray(data) ? data.length : 0) : null
      const result = _single ? (Array.isArray(data) ? data[0] ?? null : data) : data
      return { data: result, error: null, count }
    },

    async _execMutation(): Promise<{ data: any; error: any }> {
      if (!_mutation) return { data: null, error: null }
      const { type, payload } = _mutation

      // profiles upsert/update → PATCH /api/profile
      if ((table === 'profiles') && (type === 'upsert' || type === 'update')) {
        const d = await api('/api/profile', { method: 'PATCH', body: JSON.stringify(payload) })
        return { data: d, error: null }
      }

      // lesson_progress delete → single or batch
      if (table === 'lesson_progress' && type === 'delete') {
        if (_in?.col === 'lesson_id' && Array.isArray(_in.vals) && _in.vals.length > 0) {
          const d = await api('/api/progress/delete-batch', { method: 'POST', body: JSON.stringify({ lesson_ids: _in.vals }) })
          return { data: d, error: null }
        }
        const lessonId = _filters['lesson_id']
        if (lessonId) {
          const d = await api('/api/progress/delete', { method: 'POST', body: JSON.stringify({ lesson_id: lessonId }) })
          return { data: d, error: null }
        }
        return { data: null, error: null }
      }

      // license_activations insert → POST /api/license/activate
      if (table === 'license_activations' && type === 'insert') {
        await api('/api/license/activate', { method: 'POST', body: JSON.stringify({ key: payload?.license_key_id ?? '', node_id: payload?.node_id ?? '' }) })
        return { data: null, error: null }
      }

      const ep =
        table === 'lesson_progress' ? '/api/progress' :
        table === 'favorites'       ? '/api/favorites/toggle' :
        ENDPOINT_MAP[table]         ? ENDPOINT_MAP[table] :
        null

      if (!ep) return { data: null, error: null } // silent success for unmapped tables

      if (type === 'insert' || type === 'upsert') {
        const d = await api(ep, { method: 'POST', body: JSON.stringify(payload) })
        return { data: d, error: null }
      }
      if (type === 'update') {
        const d = await api(ep, { method: 'PATCH', body: JSON.stringify(payload) })
        return { data: d, error: null }
      }
      if (type === 'delete') {
        if (table === 'favorites' && _filters['item_id']) {
          const d = await api('/api/favorites/toggle', { method: 'POST', body: JSON.stringify({ item_id: _filters['item_id'], item_type: _filters['item_type'] || 'course' }) })
          return { data: d, error: null }
        }
        return { data: null, error: null }
      }
      return { data: null, error: null }
    },
  }

  return builder
}

// ── Storage ────────────────────────────────────────────────────────────────────

/**
 * Seule forme de fichier que `FormData` de React Native encode en pièce jointe
 * multipart. Tout autre valeur (Blob — absent de Hermes —, ArrayBuffer,
 * Uint8Array…) traverse `String(value)` et part en **champ texte** : un
 * Uint8Array devient littéralement `"255,216,255,224,…"`.
 */
export type UploadFile = { uri: string; name: string; type: string }

function storageFrom(bucket: string) {
  return {
    /**
     * `POST /api/upload` attend `file: UploadFile = File(...)` (FastAPI) : un
     * champ texte lui vaut un 422, pas un fichier. D'où le type `UploadFile`
     * ci-dessus — on ne peut plus lui passer autre chose sans que `tsc` râle.
     *
     * Le backend nomme le fichier lui-même (`{user_id}.{ext}`), ignore `path`,
     * et renvoie `{path, url}` : `url` est l'URL publique FAISANT AUTORITÉ.
     * La recalculer côté client donnait `…/uploads//uploads/profiles/x.jpg`.
     */
    async upload(
      path: string,
      file: UploadFile,
      _opts?: any,
    ): Promise<{ data: { path: string; url?: string } | null; error: any }> {
      try {
        const formData = new FormData()
        formData.append('file', file as any)
        formData.append('path', path)
        formData.append('bucket', bucket)
        const data = await apiForm('/api/upload', formData)
        return { data: { path: data.path ?? path, url: data.url }, error: null }
      } catch (e: any) {
        return { data: null, error: { message: e?.message ?? String(e) } }
      }
    },

    /** Cf. `lib/uploadUrl.ts` — le double `/uploads/` valait un 404 sur chaque avatar. */
    getPublicUrl(path: string): { data: { publicUrl: string } } {
      return { data: { publicUrl: resolveUploadUrl(API_BASE, path) } }
    },
  }
}

// ── Credits & Unlocks ─────────────────────────────────────────────────────────

export const creditsApi = {
  async getBalance(): Promise<{ balance: number; recent: any[] }> {
    try { return await api('/api/credits') } catch { return { balance: 0, recent: [] } }
  },

  async earn(seconds: number): Promise<{ ok: boolean; balance: number }> {
    try { return await api('/api/credits/earn', { method: 'POST', body: JSON.stringify({ seconds }) }) }
    catch { return { ok: false, balance: 0 } }
  },

  async unlock(item_id: string, item_type: 'podcast' | 'course', credit_cost: number): Promise<{ ok: boolean; balance?: number; message?: string }> {
    try { return await api('/api/credits/unlock', { method: 'POST', body: JSON.stringify({ item_id, item_type, credit_cost }) }) }
    catch (e: any) { return { ok: false, message: e.message || 'Impossible de débloquer ce contenu.' } }
  },

  async getUnlocks(): Promise<Array<{ item_id: string; item_type: string }>> {
    try { return await api('/api/unlocks') } catch { return [] }
  },
}

// ── Quizzes ────────────────────────────────────────────────────────────────────

export const quizzesApi = {
  async getForLesson(lesson_id: string): Promise<{ quizzes: any[]; best_score: number | null }> {
    try { return await api(`/api/quizzes/${lesson_id}`) }
    catch { return { quizzes: [], best_score: null } }
  },

  async submitAttempt(lesson_id: string, answers: number[]): Promise<any> {
    try { return await api('/api/quiz/attempt', { method: 'POST', body: JSON.stringify({ lesson_id, answers }) }) }
    catch (e: any) { return { ok: false, message: e.message || 'Impossible de soumettre le quiz.' } }
  },
}

// ── All Podcasts (with unlock status) ─────────────────────────────────────────

export const podcastsApi = {
  async getAll(): Promise<any[]> {
    try { return await api('/api/podcasts/all') } catch { return [] }
  },
}

// ── Gems 💎 ────────────────────────────────────────────────────────────────────

export const GEM_LOTS = [
  { gems: 5,  price_usd: 25 },
  { gems: 10, price_usd: 45 },
  { gems: 20, price_usd: 85 },
  { gems: 50, price_usd: 200 },
]

export const GEMS_COST = { course: 2, podcast: 1 }
export const UNLIMITED_PRICE_USD = 299

export const gemsApi = {
  async getBalance(): Promise<{ balance: number; recent: any[]; lots: typeof GEM_LOTS; costs: typeof GEMS_COST }> {
    try { return await api('/api/gems') }
    catch { return { balance: 0, recent: [], lots: GEM_LOTS, costs: GEMS_COST } }
  },

  async purchase(lot_index: number): Promise<{ ok: boolean; gems_added: number; balance: number; price_usd: number }> {
    return await api('/api/gems/purchase', { method: 'POST', body: JSON.stringify({ lot_index }) })
  },

  async unlock(item_id: string, item_type: 'course' | 'podcast'): Promise<{ ok: boolean; gems_spent: number; balance: number }> {
    return await api('/api/gems/unlock', { method: 'POST', body: JSON.stringify({ item_id, item_type }) })
  },
}

// ── Coffre / récompense quotidienne 🎁 ─────────────────────────────────────────
// Boucle d'investissement variable : un coffre réclamable 1×/jour, gems TIRÉES au sort
// (mini-jackpot tous les 7 jours de série). Backend : profiles_router /daily-reward/*.
export type DailyRewardStatus = {
  can_claim: boolean
  claimed_today: boolean
  amount?: number
  claim_streak: number
  next_jackpot_in: number
}
export type DailyRewardClaim = {
  ok: boolean
  amount: number
  gems: number
  balance: number
  claim_streak: number
  is_jackpot: boolean
  message: string
}
export const dailyRewardApi = {
  // Ne lève jamais : si l'état est indisponible, la carte ne s'affiche simplement pas.
  async status(): Promise<DailyRewardStatus | null> {
    try { return await api('/api/daily-reward/status') } catch { return null }
  },
  // Réclame le coffre. Laisse remonter l'erreur (409 déjà réclamé, réseau) pour que
  // l'appelant réaligne l'état plutôt que d'afficher une fausse récompense.
  async claim(): Promise<DailyRewardClaim> {
    return await api('/api/daily-reward/claim', { method: 'POST' })
  },
}

export const unlimitedApi = {
  async getStatus(): Promise<{ is_unlimited: boolean; price_usd: number }> {
    try { return await api('/api/unlimited') }
    catch { return { is_unlimited: false, price_usd: UNLIMITED_PRICE_USD } }
  },

  async purchase(): Promise<{ ok: boolean; plan: string }> {
    return await api('/api/unlimited/purchase', { method: 'POST', body: JSON.stringify({}) })
  },
}

// ── Inbox (notifications internes) ──────────────────────────────────────────────

export type InboxMessage = {
  id: string
  type: string
  title: string
  body: string
  data: any
  read_at: string | null
  created_at: string
}

export const inboxApi = {
  async list(): Promise<{ messages: InboxMessage[]; unread: number }> {
    try {
      const d = await api('/api/inbox')
      return { messages: d.messages ?? [], unread: d.unread ?? 0 }
    } catch { return { messages: [], unread: 0 } }
  },

  async unreadCount(): Promise<number> {
    try { const d = await api('/api/inbox/unread-count'); return d.unread ?? 0 }
    catch { return 0 }
  },

  // id absent → marque tous les messages comme lus
  async markRead(id?: string): Promise<{ ok: boolean }> {
    try { return await api('/api/inbox/read', { method: 'POST', body: JSON.stringify(id ? { id } : {}) }) }
    catch { return { ok: false } }
  },
}

// ── Community (salons de discussion) ────────────────────────────────────────────

export type CommunityMessage = {
  id: string
  salon: string
  author: string
  initials: string
  accent: string
  content: string
  likes: number
  is_pinned: number | boolean
  created_at: string
  liked: boolean
  // Identité stable de l'auteur (renvoyée par le backend) : permet de repérer MES
  // messages par ID plutôt que par nom d'affichage (collision « Membre » anonymes).
  user_id?: string
  mine?: boolean
  // Palier de l'auteur (1..5), calculé côté serveur → badge à côté du nom.
  author_level?: number
}

export const COMMUNITY_SALONS = [
  'general', 'marketing', 'business', 'victoires', 'outils', 'annonces',
] as const

export type CommunitySalon = (typeof COMMUNITY_SALONS)[number]

// ── Salons par PAYS ──────────────────────────────────────────────────────────
// Le backend stocke la valeur salon sous la forme `country:<code>`. `intl` =
// International (repli par défaut). Chaque entrée porte sa clé i18n de nom.
export const COMMUNITY_COUNTRIES = [
  { code: 'intl', name: 'International', flag: '🌍' },
  { code: 'af', name: 'Afghanistan', flag: '🇦🇫' },
  { code: 'al', name: 'Albania', flag: '🇦🇱' },
  { code: 'dz', name: 'Algeria', flag: '🇩🇿' },
  { code: 'ad', name: 'Andorra', flag: '🇦🇩' },
  { code: 'ao', name: 'Angola', flag: '🇦🇴' },
  { code: 'ag', name: 'Antigua & Barbuda', flag: '🇦🇬' },
  { code: 'ar', name: 'Argentina', flag: '🇦🇷' },
  { code: 'am', name: 'Armenia', flag: '🇦🇲' },
  { code: 'au', name: 'Australia', flag: '🇦🇺' },
  { code: 'at', name: 'Austria', flag: '🇦🇹' },
  { code: 'az', name: 'Azerbaijan', flag: '🇦🇿' },
  { code: 'bs', name: 'Bahamas', flag: '🇧🇸' },
  { code: 'bh', name: 'Bahrain', flag: '🇧🇭' },
  { code: 'bd', name: 'Bangladesh', flag: '🇧🇩' },
  { code: 'bb', name: 'Barbados', flag: '🇧🇧' },
  { code: 'by', name: 'Belarus', flag: '🇧🇾' },
  { code: 'be', name: 'Belgium', flag: '🇧🇪' },
  { code: 'bz', name: 'Belize', flag: '🇧🇿' },
  { code: 'bj', name: 'Benin', flag: '🇧🇯' },
  { code: 'bt', name: 'Bhutan', flag: '🇧🇹' },
  { code: 'bo', name: 'Bolivia', flag: '🇧🇴' },
  { code: 'ba', name: 'Bosnia & Herzegovina', flag: '🇧🇦' },
  { code: 'bw', name: 'Botswana', flag: '🇧🇼' },
  { code: 'br', name: 'Brazil', flag: '🇧🇷' },
  { code: 'bn', name: 'Brunei', flag: '🇧🇳' },
  { code: 'bg', name: 'Bulgaria', flag: '🇧🇬' },
  { code: 'bf', name: 'Burkina Faso', flag: '🇧🇫' },
  { code: 'bi', name: 'Burundi', flag: '🇧🇮' },
  { code: 'kh', name: 'Cambodia', flag: '🇰🇭' },
  { code: 'cm', name: 'Cameroon', flag: '🇨🇲' },
  { code: 'ca', name: 'Canada', flag: '🇨🇦' },
  { code: 'cv', name: 'Cape Verde', flag: '🇨🇻' },
  { code: 'cf', name: 'Central African Rep.', flag: '🇨🇫' },
  { code: 'td', name: 'Chad', flag: '🇹🇩' },
  { code: 'cl', name: 'Chile', flag: '🇨🇱' },
  { code: 'cn', name: 'China', flag: '🇨🇳' },
  { code: 'co', name: 'Colombia', flag: '🇨🇴' },
  { code: 'km', name: 'Comoros', flag: '🇰🇲' },
  { code: 'cg', name: 'Congo', flag: '🇨🇬' },
  { code: 'cd', name: 'Congo (DRC)', flag: '🇨🇩' },
  { code: 'cr', name: 'Costa Rica', flag: '🇨🇷' },
  { code: 'hr', name: 'Croatia', flag: '🇭🇷' },
  { code: 'cu', name: 'Cuba', flag: '🇨🇺' },
  { code: 'cy', name: 'Cyprus', flag: '🇨🇾' },
  { code: 'cz', name: 'Czechia', flag: '🇨🇿' },
  { code: 'ci', name: 'Côte d’Ivoire', flag: '🇨🇮' },
  { code: 'dk', name: 'Denmark', flag: '🇩🇰' },
  { code: 'dj', name: 'Djibouti', flag: '🇩🇯' },
  { code: 'dm', name: 'Dominica', flag: '🇩🇲' },
  { code: 'do', name: 'Dominican Rep.', flag: '🇩🇴' },
  { code: 'ec', name: 'Ecuador', flag: '🇪🇨' },
  { code: 'eg', name: 'Egypt', flag: '🇪🇬' },
  { code: 'sv', name: 'El Salvador', flag: '🇸🇻' },
  { code: 'gq', name: 'Equatorial Guinea', flag: '🇬🇶' },
  { code: 'er', name: 'Eritrea', flag: '🇪🇷' },
  { code: 'ee', name: 'Estonia', flag: '🇪🇪' },
  { code: 'sz', name: 'Eswatini', flag: '🇸🇿' },
  { code: 'et', name: 'Ethiopia', flag: '🇪🇹' },
  { code: 'fj', name: 'Fiji', flag: '🇫🇯' },
  { code: 'fi', name: 'Finland', flag: '🇫🇮' },
  { code: 'fr', name: 'France', flag: '🇫🇷' },
  { code: 'ga', name: 'Gabon', flag: '🇬🇦' },
  { code: 'gm', name: 'Gambia', flag: '🇬🇲' },
  { code: 'ge', name: 'Georgia', flag: '🇬🇪' },
  { code: 'de', name: 'Germany', flag: '🇩🇪' },
  { code: 'gh', name: 'Ghana', flag: '🇬🇭' },
  { code: 'gr', name: 'Greece', flag: '🇬🇷' },
  { code: 'gd', name: 'Grenada', flag: '🇬🇩' },
  { code: 'gt', name: 'Guatemala', flag: '🇬🇹' },
  { code: 'gn', name: 'Guinea', flag: '🇬🇳' },
  { code: 'gw', name: 'Guinea-Bissau', flag: '🇬🇼' },
  { code: 'gy', name: 'Guyana', flag: '🇬🇾' },
  { code: 'ht', name: 'Haiti', flag: '🇭🇹' },
  { code: 'hn', name: 'Honduras', flag: '🇭🇳' },
  { code: 'hu', name: 'Hungary', flag: '🇭🇺' },
  { code: 'is', name: 'Iceland', flag: '🇮🇸' },
  { code: 'in', name: 'India', flag: '🇮🇳' },
  { code: 'id', name: 'Indonesia', flag: '🇮🇩' },
  { code: 'ir', name: 'Iran', flag: '🇮🇷' },
  { code: 'iq', name: 'Iraq', flag: '🇮🇶' },
  { code: 'ie', name: 'Ireland', flag: '🇮🇪' },
  { code: 'il', name: 'Israel', flag: '🇮🇱' },
  { code: 'it', name: 'Italy', flag: '🇮🇹' },
  { code: 'jm', name: 'Jamaica', flag: '🇯🇲' },
  { code: 'jp', name: 'Japan', flag: '🇯🇵' },
  { code: 'jo', name: 'Jordan', flag: '🇯🇴' },
  { code: 'kz', name: 'Kazakhstan', flag: '🇰🇿' },
  { code: 'ke', name: 'Kenya', flag: '🇰🇪' },
  { code: 'ki', name: 'Kiribati', flag: '🇰🇮' },
  { code: 'kw', name: 'Kuwait', flag: '🇰🇼' },
  { code: 'kg', name: 'Kyrgyzstan', flag: '🇰🇬' },
  { code: 'la', name: 'Laos', flag: '🇱🇦' },
  { code: 'lv', name: 'Latvia', flag: '🇱🇻' },
  { code: 'lb', name: 'Lebanon', flag: '🇱🇧' },
  { code: 'ls', name: 'Lesotho', flag: '🇱🇸' },
  { code: 'lr', name: 'Liberia', flag: '🇱🇷' },
  { code: 'ly', name: 'Libya', flag: '🇱🇾' },
  { code: 'li', name: 'Liechtenstein', flag: '🇱🇮' },
  { code: 'lt', name: 'Lithuania', flag: '🇱🇹' },
  { code: 'lu', name: 'Luxembourg', flag: '🇱🇺' },
  { code: 'mg', name: 'Madagascar', flag: '🇲🇬' },
  { code: 'mw', name: 'Malawi', flag: '🇲🇼' },
  { code: 'my', name: 'Malaysia', flag: '🇲🇾' },
  { code: 'mv', name: 'Maldives', flag: '🇲🇻' },
  { code: 'ml', name: 'Mali', flag: '🇲🇱' },
  { code: 'mt', name: 'Malta', flag: '🇲🇹' },
  { code: 'mh', name: 'Marshall Islands', flag: '🇲🇭' },
  { code: 'mr', name: 'Mauritania', flag: '🇲🇷' },
  { code: 'mu', name: 'Mauritius', flag: '🇲🇺' },
  { code: 'mx', name: 'Mexico', flag: '🇲🇽' },
  { code: 'fm', name: 'Micronesia', flag: '🇫🇲' },
  { code: 'md', name: 'Moldova', flag: '🇲🇩' },
  { code: 'mc', name: 'Monaco', flag: '🇲🇨' },
  { code: 'mn', name: 'Mongolia', flag: '🇲🇳' },
  { code: 'me', name: 'Montenegro', flag: '🇲🇪' },
  { code: 'ma', name: 'Morocco', flag: '🇲🇦' },
  { code: 'mz', name: 'Mozambique', flag: '🇲🇿' },
  { code: 'mm', name: 'Myanmar', flag: '🇲🇲' },
  { code: 'na', name: 'Namibia', flag: '🇳🇦' },
  { code: 'nr', name: 'Nauru', flag: '🇳🇷' },
  { code: 'np', name: 'Nepal', flag: '🇳🇵' },
  { code: 'nl', name: 'Netherlands', flag: '🇳🇱' },
  { code: 'nz', name: 'New Zealand', flag: '🇳🇿' },
  { code: 'ni', name: 'Nicaragua', flag: '🇳🇮' },
  { code: 'ne', name: 'Niger', flag: '🇳🇪' },
  { code: 'ng', name: 'Nigeria', flag: '🇳🇬' },
  { code: 'mk', name: 'North Macedonia', flag: '🇲🇰' },
  { code: 'no', name: 'Norway', flag: '🇳🇴' },
  { code: 'om', name: 'Oman', flag: '🇴🇲' },
  { code: 'pk', name: 'Pakistan', flag: '🇵🇰' },
  { code: 'pw', name: 'Palau', flag: '🇵🇼' },
  { code: 'ps', name: 'Palestine', flag: '🇵🇸' },
  { code: 'pa', name: 'Panama', flag: '🇵🇦' },
  { code: 'pg', name: 'Papua New Guinea', flag: '🇵🇬' },
  { code: 'py', name: 'Paraguay', flag: '🇵🇾' },
  { code: 'pe', name: 'Peru', flag: '🇵🇪' },
  { code: 'ph', name: 'Philippines', flag: '🇵🇭' },
  { code: 'pl', name: 'Poland', flag: '🇵🇱' },
  { code: 'pt', name: 'Portugal', flag: '🇵🇹' },
  { code: 'qa', name: 'Qatar', flag: '🇶🇦' },
  { code: 'ro', name: 'Romania', flag: '🇷🇴' },
  { code: 'ru', name: 'Russia', flag: '🇷🇺' },
  { code: 'rw', name: 'Rwanda', flag: '🇷🇼' },
  { code: 'ws', name: 'Samoa', flag: '🇼🇸' },
  { code: 'sm', name: 'San Marino', flag: '🇸🇲' },
  { code: 'sa', name: 'Saudi Arabia', flag: '🇸🇦' },
  { code: 'sn', name: 'Senegal', flag: '🇸🇳' },
  { code: 'rs', name: 'Serbia', flag: '🇷🇸' },
  { code: 'sc', name: 'Seychelles', flag: '🇸🇨' },
  { code: 'sl', name: 'Sierra Leone', flag: '🇸🇱' },
  { code: 'sg', name: 'Singapore', flag: '🇸🇬' },
  { code: 'sk', name: 'Slovakia', flag: '🇸🇰' },
  { code: 'si', name: 'Slovenia', flag: '🇸🇮' },
  { code: 'sb', name: 'Solomon Islands', flag: '🇸🇧' },
  { code: 'so', name: 'Somalia', flag: '🇸🇴' },
  { code: 'za', name: 'South Africa', flag: '🇿🇦' },
  { code: 'kr', name: 'South Korea', flag: '🇰🇷' },
  { code: 'ss', name: 'South Sudan', flag: '🇸🇸' },
  { code: 'es', name: 'Spain', flag: '🇪🇸' },
  { code: 'lk', name: 'Sri Lanka', flag: '🇱🇰' },
  { code: 'kn', name: 'St Kitts & Nevis', flag: '🇰🇳' },
  { code: 'lc', name: 'St Lucia', flag: '🇱🇨' },
  { code: 'vc', name: 'St Vincent', flag: '🇻🇨' },
  { code: 'sd', name: 'Sudan', flag: '🇸🇩' },
  { code: 'sr', name: 'Suriname', flag: '🇸🇷' },
  { code: 'se', name: 'Sweden', flag: '🇸🇪' },
  { code: 'ch', name: 'Switzerland', flag: '🇨🇭' },
  { code: 'sy', name: 'Syria', flag: '🇸🇾' },
  { code: 'st', name: 'São Tomé & Príncipe', flag: '🇸🇹' },
  { code: 'tw', name: 'Taiwan', flag: '🇹🇼' },
  { code: 'tj', name: 'Tajikistan', flag: '🇹🇯' },
  { code: 'tz', name: 'Tanzania', flag: '🇹🇿' },
  { code: 'th', name: 'Thailand', flag: '🇹🇭' },
  { code: 'tl', name: 'Timor-Leste', flag: '🇹🇱' },
  { code: 'tg', name: 'Togo', flag: '🇹🇬' },
  { code: 'to', name: 'Tonga', flag: '🇹🇴' },
  { code: 'tt', name: 'Trinidad & Tobago', flag: '🇹🇹' },
  { code: 'tn', name: 'Tunisia', flag: '🇹🇳' },
  { code: 'tm', name: 'Turkmenistan', flag: '🇹🇲' },
  { code: 'tv', name: 'Tuvalu', flag: '🇹🇻' },
  { code: 'tr', name: 'Türkiye', flag: '🇹🇷' },
  { code: 'ae', name: 'UAE', flag: '🇦🇪' },
  { code: 'ug', name: 'Uganda', flag: '🇺🇬' },
  { code: 'ua', name: 'Ukraine', flag: '🇺🇦' },
  { code: 'gb', name: 'United Kingdom', flag: '🇬🇧' },
  { code: 'us', name: 'United States', flag: '🇺🇸' },
  { code: 'uy', name: 'Uruguay', flag: '🇺🇾' },
  { code: 'uz', name: 'Uzbekistan', flag: '🇺🇿' },
  { code: 'vu', name: 'Vanuatu', flag: '🇻🇺' },
  { code: 'va', name: 'Vatican City', flag: '🇻🇦' },
  { code: 've', name: 'Venezuela', flag: '🇻🇪' },
  { code: 'vn', name: 'Vietnam', flag: '🇻🇳' },
  { code: 'ye', name: 'Yemen', flag: '🇾🇪' },
  { code: 'zm', name: 'Zambia', flag: '🇿🇲' },
  { code: 'zw', name: 'Zimbabwe', flag: '🇿🇼' },
] as const

export type CommunityCountryCode = (typeof COMMUNITY_COUNTRIES)[number]['code']

// Identifiant salon d'un pays (ce que le backend attend/stocke).
export function countrySalonId(code: string): string {
  return `country:${code}`
}

// Déduit le code pays du salon depuis le champ `country` du profil (texte libre :
// nom ou code ISO). Repli 'intl' si non reconnu. Best-effort, sans invention.
const _COUNTRY_ALIASES: Record<string, CommunityCountryCode> = {
  fr: 'fr', france: 'fr',
  be: 'be', belgique: 'be', belgium: 'be', belgien: 'be',
  ch: 'ch', suisse: 'ch', switzerland: 'ch', schweiz: 'ch', svizzera: 'ch',
  ca: 'ca', canada: 'ca',
  sn: 'sn', senegal: 'sn', 'sénégal': 'sn',
  ci: 'ci', 'côte d\'ivoire': 'ci', 'cote d\'ivoire': 'ci', 'ivory coast': 'ci',
  ma: 'ma', maroc: 'ma', morocco: 'ma', marokko: 'ma',
  uk: 'uk', gb: 'uk', 'royaume-uni': 'uk', 'united kingdom': 'uk', angleterre: 'uk', england: 'uk',
  us: 'us', usa: 'us', 'états-unis': 'us', 'etats-unis': 'us', 'united states': 'us', america: 'us',
}
export function countryCodeFromProfile(country?: string | null): CommunityCountryCode {
  if (!country) return 'intl'
  const key = country.trim().toLowerCase()
  return _COUNTRY_ALIASES[key] ?? 'intl'
}

// Palier de progression (renvoyé par /api/community/rank).
export type CommunityRank = {
  level: number
  level_key: string
  level_name: string
  progress_to_next_pct: number
  next_requirements: {
    messages: number; likes: number; profile_pct: number; days: number
    target_level: number; target_level_key: string; target_level_name: string
  } | null
  counts: {
    messages: number; likes_received: number
    profile_completion_pct: number; account_age_days: number
  }
}

// Amorce d'un salon (renvoyée par /api/community/starter) : de quoi ne jamais afficher
// une liste vide. `question` et `suggestions` sont du contenu SERVEUR (enrichissable
// sans republier l'APK) ; `presence` est une donnée RÉELLE, dérivée des ouvertures de
// salon — aucun membre fictif n'est inventé.
export type CommunityPresenceMember = {
  user_id: string
  author: string
  initials: string
  seen_at: string
  is_you: boolean
}

export type CommunityStarter = {
  salon: string
  lang: string
  message_count: number
  // Accueil du salon : à quoi il sert + invitation à poster le premier message. Texte
  // SERVEUR (paramétrable, traduit selon `lang`) → optionnel pour rester compatible d'un
  // backend qui ne le sert pas encore : l'amorce s'affiche alors sans la carte d'accueil.
  welcome?: { title: string; body: string }
  question: { id: string; text: string; index: number; total: number }
  suggestions: string[]
  presence: {
    online_count: number
    active_today: number
    alone: boolean
    members: CommunityPresenceMember[]
  }
}

export const communityApi = {
  // Liste des messages d'un salon. Renvoie [] en cas d'erreur réseau — l'écran
  // distingue « vide » de « erreur » via le flag levé plus haut si besoin ; ici on
  // laisse remonter l'exception pour que l'UI affiche l'état d'erreur + retry.
  async getMessages(salon: CommunitySalon | string = 'general'): Promise<CommunityMessage[]> {
    const data = await api(`/api/community/messages?salon=${encodeURIComponent(salon)}`)
    return Array.isArray(data) ? data : []
  },

  // Poste un message (max 500 car., +2 XP ligue côté serveur). Renvoie { id, ok }.
  async postMessage(salon: CommunitySalon | string, content: string): Promise<{ id: string; ok: boolean }> {
    return await api('/api/community/messages', {
      method: 'POST',
      body: JSON.stringify({ salon, content: content.slice(0, 500) }),
    })
  },

  // Toggle like. Renvoie { ok, liked, likes } (compteur recalculé serveur).
  async likeMessage(id: string): Promise<{ ok: boolean; liked: boolean; likes: number }> {
    return await api(`/api/community/messages/${encodeURIComponent(id)}/like`, { method: 'POST' })
  },

  // Signale un message (modération / T&C). On joint le CONTENU au signalement, pas
  // seulement l'id : le stockage des messages passe côté appareil/P2P, le serveur ne
  // conserve donc pas forcément une copie lisible du message incriminé.
  async reportMessage(id: string, reason: string, content?: string): Promise<{ ok: boolean }> {
    return await api('/api/report_message', {
      method: 'POST',
      body: JSON.stringify({ message_id: id, reason: reason.slice(0, 300), content: (content || '').slice(0, 500) }),
    })
  },

  // Édite SON message (403 sinon, géré par l'appelant).
  async editMessage(id: string, content: string): Promise<{ ok: boolean }> {
    return await api(`/api/community/messages/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ content: content.slice(0, 500) }),
    })
  },

  // Supprime SON message (403 sinon, géré par l'appelant).
  async deleteMessage(id: string): Promise<{ ok: boolean }> {
    return await api(`/api/community/messages/${encodeURIComponent(id)}`, { method: 'DELETE' })
  },

  // Palier de progression de l'utilisateur (calculé serveur, vraies métriques).
  // NE PAS avaler l'erreur ici : la carte de rang est une fonctionnalité principale,
  // l'appelant doit pouvoir journaliser la panne et afficher un état dégradé plutôt
  // que de masquer la carte sans le moindre signal. La route répond 200 en régime
  // normal (au pire palier 1), donc un throw ici est un vrai incident réseau/serveur.
  async getRank(): Promise<CommunityRank> {
    return await api('/api/community/rank')
  },

  // Amorce du salon : question du jour, membres présents, premiers messages suggérés.
  // Renvoie null si indisponible (vieux backend, réseau) → l'écran retombe alors sur
  // l'état vide générique plutôt que d'échouer.
  async getStarter(salon: CommunitySalon | string, lang: string): Promise<CommunityStarter | null> {
    try {
      return await api(
        `/api/community/starter?salon=${encodeURIComponent(salon)}&lang=${encodeURIComponent(lang)}`
      )
    } catch { return null }
  },
}

// ── Export ─────────────────────────────────────────────────────────────────────

export const db = {
  auth,
  from,
  storage: { from: storageFrom },
}
export default db
