/**
 * Résolution de l'URL publique d'un fichier téléversé.
 *
 * `POST /api/upload` (server/app_routers/profiles_router.py) renvoie un chemin DÉJÀ
 * préfixé : `/uploads/profiles/<user_id>.jpg`. L'ancien `getPublicUrl` collait un
 * second `uploads/` devant → `https://api.marcusvance.com/uploads//uploads/profiles/x.jpg`,
 * donc un 404 : aucun avatar ne s'est jamais affiché, même le jour où l'envoi marchait.
 */
export function resolveUploadUrl(apiBase: string, path: string): string {
  if (/^https?:\/\//i.test(path)) return path
  const base = apiBase.replace(/\/+$/, '')
  const rel = path.replace(/^\/+/, '')
  return `${base}/${rel.startsWith('uploads/') ? rel : `uploads/${rel}`}`
}

/**
 * Le backend écrit toujours le fichier sous `{user_id}.{ext}` : à extension égale,
 * un nouvel envoi réutilise la MÊME URL. `<Image source={{uri}}>` (React Native) sert
 * alors sa copie en cache et la nouvelle photo n'apparaît jamais. On horodate
 * l'affichage sans polluer l'URL stockée en base.
 */
export function cacheBusted(url: string, version: number): string {
  if (!version) return url
  return `${url}${url.includes('?') ? '&' : '?'}v=${version}`
}
