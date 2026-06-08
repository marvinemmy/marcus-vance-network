/**
 * supabase.ts — Client API interne (remplace Supabase)
 * Pointe vers le serveur Élise (FastAPI + SQLite).
 * Interface compatible avec @supabase/supabase-js pour minimiser les changements.
 */

import * as SecureStore from 'expo-secure-store'

// URL du serveur Élise — à mettre à jour quand déployé en cloud
const API_BASE = (process.env.EXPO_PUBLIC_API_URL ?? '').trim()
  || 'http://34.9.153.144'  // serveur Élise GCP — nginx port 80

// ── Token storage ──────────────────────────────────────────────────────────────

const TOKEN_KEY = 'elise_access_token'
const USER_KEY  = 'elise_user'

async function getToken(): Promise<string | null> {
  try { return await SecureStore.getItemAsync(TOKEN_KEY) } catch { return null }
}
async function setToken(token: string): Promise<void> {
  try { await SecureStore.setItemAsync(TOKEN_KEY, token) } catch {}
}
async function clearToken(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(TOKEN_KEY)
    await SecureStore.deleteItemAsync(USER_KEY)
  } catch {}
}

// ── HTTP helper ────────────────────────────────────────────────────────────────

async function api(path: string, options: RequestInit = {}): Promise<any> {
  const token = await getToken()
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> || {}),
  }
  if (token) headers['Authorization'] = `Bearer ${token}`

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw { status: res.status, message: data.detail || 'Erreur serveur' }
  return data
}

// ── Auth compatible Supabase ───────────────────────────────────────────────────

let _session: any = null
const _authListeners: Array<(event: string, session: any) => void> = []

function _notifyListeners(event: string, session: any) {
  _authListeners.forEach(fn => fn(event, session))
}

const auth = {
  async signUp({ email, password }: { email: string; password: string }) {
    try {
      const data = await api('/auth/register', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      })
      await setToken(data.access_token)
      _session = { access_token: data.access_token, user: data.user }
      _notifyListeners('SIGNED_IN', _session)
      return { data: { user: data.user, session: _session }, error: null }
    } catch (e: any) {
      return { data: null, error: { message: e.message || 'Erreur inscription' } }
    }
  },

  async signInWithPassword({ email, password }: { email: string; password: string }) {
    try {
      const data = await api('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      })
      await setToken(data.access_token)
      _session = { access_token: data.access_token, user: data.user }
      _notifyListeners('SIGNED_IN', _session)
      return { data: { user: data.user, session: _session }, error: null }
    } catch (e: any) {
      return { data: null, error: { message: e.message || 'Email ou mot de passe incorrect' } }
    }
  },

  async signOut() {
    await clearToken()
    _session = null
    _notifyListeners('SIGNED_OUT', null)
    return { error: null }
  },

  async getSession() {
    if (_session) return { data: { session: _session }, error: null }
    const token = await getToken()
    if (!token) return { data: { session: null }, error: null }
    try {
      const user = await api('/auth/me')
      _session = { access_token: token, user }
      return { data: { session: _session }, error: null }
    } catch {
      await clearToken()
      return { data: { session: null }, error: null }
    }
  },

  async getUser() {
    const { data } = await auth.getSession()
    if (!data.session) return { data: { user: null }, error: null }
    return { data: { user: data.session.user }, error: null }
  },

  onAuthStateChange(callback: (event: string, session: any) => void) {
    _authListeners.push(callback)
    // Notifie immédiatement l'état actuel
    auth.getSession().then(({ data }) => {
      callback(data.session ? 'SIGNED_IN' : 'SIGNED_OUT', data.session)
    })
    return {
      data: {
        subscription: {
          unsubscribe: () => {
            const idx = _authListeners.indexOf(callback)
            if (idx > -1) _authListeners.splice(idx, 1)
          }
        }
      }
    }
  },

  // Stubs pour les features non utilisées
  async resetPasswordForEmail() { return { error: null } },
  async updateUser() { return { error: null } },
}

// ── from() — compatible Supabase query builder ────────────────────────────────

function from(table: string) {
  let _filters: Record<string, any> = {}
  let _select = '*'
  let _single = false
  let _limit: number | null = null
  let _order: string | null = null

  const builder = {
    select(cols = '*') { _select = cols; return builder },
    eq(col: string, val: any) { _filters[col] = val; return builder },
    single() { _single = true; return builder },
    limit(n: number) { _limit = n; return builder },
    order(col: string, opts?: { ascending?: boolean }) { _order = col; return builder },
    maybeSingle() { _single = true; return builder },

    async then(resolve: (r: any) => any) {
      return resolve(await builder._exec())
    },

    async _exec(): Promise<{ data: any; error: any }> {
      try {
        // Map table → endpoint
        const endpointMap: Record<string, string> = {
          profiles:        '/api/profile',
          courses:         '/api/courses',
          course_sections: '/api/courses',
          lessons:         '/api/lessons',
          lesson_progress: '/api/progress',
          podcasts:        '/api/podcasts',
          favorites:       '/api/favorites',
        }
        const endpoint = endpointMap[table]
        if (!endpoint) return { data: null, error: { message: `Table ${table} non supportée` } }

        let url = endpoint
        // Si filtre par slug → /api/courses/{slug}
        if (_filters['slug']) url = `/api/courses/${_filters['slug']}`
        // Si filtre par id → ajoute query param
        else if (_filters['id']) url = `${endpoint}/${_filters['id']}`

        const data = await api(url)
        return { data: _single ? (Array.isArray(data) ? data[0] || null : data) : data, error: null }
      } catch (e: any) {
        return { data: null, error: { message: e.message || 'Erreur API' } }
      }
    },

    // Méthodes de mutation
    async insert(payload: any) {
      try {
        const ep = table === 'lesson_progress' ? '/api/progress'
                 : table === 'favorites'       ? '/api/favorites/toggle'
                 : `/api/${table}`
        const data = await api(ep, { method: 'POST', body: JSON.stringify(payload) })
        return { data, error: null }
      } catch (e: any) {
        return { data: null, error: { message: e.message } }
      }
    },

    async upsert(payload: any) {
      return builder.insert(payload)
    },

    async update(payload: any) {
      try {
        const ep = table === 'profiles' ? '/api/profile' : `/api/${table}`
        const data = await api(ep, { method: 'PATCH', body: JSON.stringify(payload) })
        return { data, error: null }
      } catch (e: any) {
        return { data: null, error: { message: e.message } }
      }
    },

    async delete() {
      // Pour les favoris : toggle = suppression si existe
      if (table === 'favorites' && _filters['item_id']) {
        try {
          const data = await api('/api/favorites/toggle', {
            method: 'POST',
            body: JSON.stringify({ item_id: _filters['item_id'], item_type: _filters['item_type'] || 'course' })
          })
          return { data, error: null }
        } catch (e: any) {
          return { data: null, error: { message: e.message } }
        }
      }
      return { data: null, error: null }
    },
  }

  return builder
}

// ── Export compatible avec l'existant ─────────────────────────────────────────

export const supabase = { auth, from, storage: { from: () => ({ upload: async () => ({}) }) } }
export default supabase
