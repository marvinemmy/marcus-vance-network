import { useEffect, useState, useCallback, useMemo } from 'react'
import {
  View, Text, FlatList, TouchableOpacity, TextInput,
  StyleSheet, RefreshControl, ActivityIndicator, Image, Linking, Alert,
} from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { api } from '../../lib/api-client'
import Screen from '../../components/ui/Screen'
import ScreenHeader from '../../components/ui/ScreenHeader'
import { palette, sp, radius, fontSize, fontFamily } from '../../lib/design'
const colors = {
  bg: palette.bg, bg1: palette.surface1, bg2: palette.surface2,
  border: palette.border, fg: palette.fg, muted: palette.muted, dim: palette.dim,
  gold: palette.brand, gold2: palette.brandLight,
  error: palette.negative, success: palette.positive, info: palette.info,
}
import { useLang } from '../../lib/LanguageContext'
import EmptyState from '../../components/EmptyState'
import Icon, { type IconName } from '../../lib/Icon'
import BrandThumb from '../../components/BrandThumb'
import { useStripePurchase } from '../../lib/stripe'
import { useProfile } from '../../lib/useProfile'
import { AppAlert } from '../../lib/alert'

// Familles de ressources — miroir EXACT de `content_rules.DISPLAY_KINDS` côté serveur.
// L'ordre est celui des filtres à l'écran ; `other` ferme la marche (c'est le repli).
type ResourceKind =
  | 'prompts' | 'checklist' | 'toolstack' | 'template'
  | 'workbook' | 'guide' | 'bundle' | 'ebook' | 'other'

const KIND_ICON: Record<ResourceKind, IconName> = {
  prompts: 'sparkle', checklist: 'check', toolstack: 'gear', template: 'doc',
  workbook: 'pen', guide: 'compass', bundle: 'books', ebook: 'book', other: 'doc',
}

type Resource = {
  id: string
  slug: string
  title: string
  excerpt: string | null
  category: string | null
  // Pas de champ `thumbnail_*` ici : le backend en renvoie (icône emoji mojibake, couleurs
  // indigo héritées, artwork realbizcourses.com expiré) mais aucun n'est de marque. La carte
  // rend une vignette or/noir dérivée du titre (`BrandThumb`).
  tags: string[]
  // Famille servie par le backend (`content_rules.resource_kind`). Optionnelle : une réponse
  // en cache d'avant cette version n'en a pas → repli `resourceIcon` sur le titre.
  resource_type?: ResourceKind
  // URL du fichier téléchargeable (feature-detect : on n'affiche le bouton que si présent).
  // Le serveur ne la renvoie QUE si la ressource est débloquée (paywall) — et c'est une URL
  // signée, à durée limitée.
  file_url?: string | null
  drive_url?: string | null
  download_url?: string | null
  pdf_url?: string | null
  url?: string | null
  // Paywall. Optionnels : une réponse en cache d'avant cette version ne les a pas — on
  // considère alors la ressource comme accessible plutôt que d'afficher un faux cadenas.
  is_accessible?: boolean
  price_cents?: number
}

// Panier : 1 $ la ressource, 5 minimum (Stripe prend 0,30 $ + 2,9 % par transaction — sur
// une vente à 1 $ c'est un tiers qui part en frais, sur 5 $ c'est 6,6 %). Le serveur
// applique le même minimum : ces constantes ne font qu'éviter un aller-retour perdu.
const PANIER_MIN = 5

function estVerrouillee(item: Resource): boolean {
  return item.is_accessible === false && (item.price_cents ?? 0) > 0
}

/** « $1 » — le prix vient du serveur, on ne le recalcule pas ici. */
function prixLabel(item: Resource): string {
  const c = item.price_cents ?? 0
  return c % 100 === 0 ? `$${c / 100}` : `$${(c / 100).toFixed(2)}`
}

// ⚠️ PAS DE FILTRE PAR TYPE (checklist / template / prompts…) — décision de Marvin
// (2026-07-13) : « on ne veut pas trier les ressources par type ». Le serveur renvoie bien
// `types` (les comptes par famille) et accepte un paramètre `type`, mais l'app ne s'en sert
// PAS : le `resource_type` ne sert qu'à choisir l'icône de la carte. Ne pas réintroduire de
// chips de familles ici.

// Retourne la première URL de fichier disponible sur la ressource, sinon null.
function resourceFileUrl(item: Resource): string | null {
  const candidate = item.file_url ?? item.drive_url ?? item.download_url ?? item.pdf_url ?? item.url
  return typeof candidate === 'string' && /^https?:\/\//i.test(candidate) ? candidate : null
}

type CategoryMeta = { category: string; count: number }

// Icône de la famille. Le backend tranche (`resource_type`) : lui seul voit le suffixe de
// titre (« … - Prompts ») et le content_type. Le repli ci-dessous ne sert qu'aux réponses
// mises en cache avant que le champ n'existe — il regardait des mots français sur des titres
// anglais, donc rendait 'doc' pour à peu près tout.
function resourceIcon(item: Resource): IconName {
  if (item.resource_type && KIND_ICON[item.resource_type]) return KIND_ICON[item.resource_type]
  const txt = (item.title + ' ' + (item.tags?.join(' ') ?? '')).toLowerCase()
  if (txt.includes('template') || txt.includes('modèle'))                       return 'doc'
  if (txt.includes('ebook') || txt.includes('e-book') || txt.includes('livre')) return 'book'
  if (txt.includes('guide') || txt.includes('manuel'))                          return 'book'
  if (txt.includes('checklist') || txt.includes('liste'))                       return 'check'
  if (txt.includes('top') || /\d+\s+(façons|astuces|conseils|erreurs|étapes)/.test(txt)) return 'list'
  const c = (item.category ?? '').toLowerCase()
  if (c.includes('market'))                          return 'chart'
  if (c.includes('financ') || c.includes('argent'))  return 'credits'
  if (c.includes('business') || c.includes('sales')) return 'target'
  if (c.includes('mind'))                            return 'bulb'
  if (c.includes('content') || c.includes('brand'))  return 'blog'
  return 'doc'
}

export default function ResourcesScreen() {
  const { t } = useLang()
  const [items, setItems] = useState<Resource[]>([])
  const [categories, setCategories] = useState<CategoryMeta[]>([])
  const [activeCat, setActiveCat] = useState('all')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(true)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [activeTag, setActiveTag] = useState<string | null>(null)
  // Panier : les ressources sélectionnées, par id. Un Set, pas un tableau : on teste
  // l'appartenance à chaque rendu de carte.
  const [panier, setPanier] = useState<Set<string>>(new Set())
  const [achatEnCours, setAchatEnCours] = useState(false)
  const { buyWithStripe } = useStripePurchase()
  const { profile, userId, email } = useProfile()

  // Amorçage du panier depuis la page ressource dédiée : `router.push('/(tabs)/resources',
  // { cartAdd: <id> })` pré-sélectionne cette ressource ici (le panier vit dans cet écran, la
  // page détail ne peut pas encaisser un item seul sous le minimum de 5). On consomme le
  // paramètre une seule fois par valeur pour ne pas re-ajouter à chaque rendu.
  const { cartAdd } = useLocalSearchParams<{ cartAdd?: string }>()
  useEffect(() => {
    if (!cartAdd) return
    setPanier(prev => (prev.has(cartAdd) ? prev : new Set(prev).add(cartAdd)))
  }, [cartAdd])

  const basculer = useCallback((id: string) => {
    Haptics.selectionAsync()
    setPanier(prev => {
      const suivant = new Set(prev)
      if (suivant.has(id)) suivant.delete(id); else suivant.add(id)
      return suivant
    })
  }, [])

  const acheter = useCallback(async () => {
    const ids = [...panier]
    if (ids.length < PANIER_MIN || achatEnCours) return
    setAchatEnCours(true)
    try {
      // On n'envoie QUE les identifiants : le serveur relit chaque prix en base et calcule
      // le montant. Un prix envoyé d'ici serait un prix choisi par l'acheteur.
      const res = await buyWithStripe(
        { type: 'basket', item_ids: ids, price_usd: ids.length },
        { id: userId, first_name: profile?.first_name, last_name: profile?.last_name,
          email: email || undefined },
      )
      if (res.ok) {
        setPanier(new Set())
        // Recharge : le serveur renvoie maintenant `is_accessible` et l'URL signée du PDF.
        await load(1, activeCat, query, false)
      } else if (res.error && res.error !== 'cancelled') {
        AppAlert.alert(t.resPaymentTitle, res.error)
      }
    } finally {
      setAchatEnCours(false)
    }
  }, [panier, achatEnCours, buyWithStripe, profile, userId, email, activeCat, query, t])

  const load = useCallback(async (p = 1, cat = activeCat, q = query, append = false) => {
    try {
      const params = new URLSearchParams({ page: String(p), per_page: '40' })
      if (cat !== 'all') params.set('category', cat)
      if (q.trim()) params.set('q', q.trim())
      const res = await api(`/api/resources?${params}`)
      const newItems: Resource[] = (res.items ?? []).map((r: any) => ({
        ...r,
        tags: Array.isArray(r.tags) ? r.tags : [],
      }))
      setItems(prev => append ? [...prev, ...newItems] : newItems)
      setHasMore(p < (res.pages ?? 1))
      if (res.categories?.length > 0) setCategories(res.categories)
      setError(false)
    } catch {
      if (!append) setError(true)
    }
  }, [activeCat, query])

  useEffect(() => {
    setLoading(true)
    setPage(1)
    load(1, activeCat, query, false).finally(() => setLoading(false))
  }, [activeCat, query])

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    setPage(1)
    await load(1, activeCat, query, false)
    setRefreshing(false)
  }, [load, activeCat, query])

  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore) return
    setLoadingMore(true)
    const next = page + 1
    setPage(next)
    await load(next, activeCat, query, true)
    setLoadingMore(false)
  }, [loadingMore, hasMore, page, load, activeCat, query])

  const allCats = useMemo(() => ['all', ...categories.map(c => c.category)], [categories])
  const allTags = useMemo(() => [...new Set(items.flatMap(r => r.tags))].slice(0, 24), [items])
  const filteredItems = useMemo(() =>
    activeTag ? items.filter(r => r.tags.includes(activeTag)) : items,
    [items, activeTag]
  )

  function getDifficulty(item: Resource): { label: string; color: string } | null {
    const txt = [...(item.tags ?? []), item.category ?? ''].join(' ').toLowerCase()
    if (txt.includes('débutant') || txt.includes('beginner') || txt.includes('starter'))
      return { label: t.resDiffBeginner, color: '#4ADE80' }
    if (txt.includes('avancé') || txt.includes('advanced') || txt.includes('expert'))
      return { label: t.resDiffAdvanced, color: colors.error }
    if (txt.includes('intermédiaire') || txt.includes('intermediate'))
      return { label: t.resDiffInter, color: colors.gold2 }
    return null
  }

  const renderItem = ({ item }: { item: Resource }) => {
    // Identité or/noir : on IGNORE thumbnail_color/thumbnail_bg (indigo aléatoire hors-marque).
    const accent = colors.gold2
    const bg = 'rgba(196,150,58,0.08)'
    const difficulty = getDifficulty(item)
    const visibleTags = item.tags.slice(0, 3)
    const fileUrl = resourceFileUrl(item)
    const verrouillee = estVerrouillee(item)
    const choisie = panier.has(item.id)

    return (
      <TouchableOpacity
        style={s.card}
        onPress={() => {
          Haptics.selectionAsync()
          // PAGE RESSOURCE DÉDIÉE : description + panier + « Commencer le parcours ». Avant, on
          // ouvrait le détail COURS (`/course/[slug]`), qui affichait « contenu à venir » sur une
          // ressource sans leçon (coquille) et n'offrait ni panier ni téléchargement en tête. Les
          // ressources restent des lignes de la table `courses` : `/resource/[slug]` (GET
          // /api/resources/{slug}) les sert avec leur fichier gaté par le paywall.
          router.push({ pathname: '/resource/[slug]', params: { slug: item.slug } } as any)
        }}
        activeOpacity={0.85}
      >
        <View style={[s.cardAccent, { backgroundColor: accent }]} />
        <View style={[s.iconBox, { backgroundColor: bg }]}>
          <Icon name={resourceIcon(item)} size={22} />
        </View>
        <View style={s.cardBody}>
          <View style={s.cardTitleRow}>
            <Text style={[s.cardTitle, { flex: 1 }]} numberOfLines={2}>{item.title}</Text>
            {difficulty && (
              <View style={[s.diffBadge, { borderColor: difficulty.color + '50', backgroundColor: difficulty.color + '15' }]}>
                <Text style={[s.diffText, { color: difficulty.color }]}>{difficulty.label}</Text>
              </View>
            )}
          </View>
          {item.excerpt ? (
            <Text style={s.cardExcerpt} numberOfLines={2}>{item.excerpt}</Text>
          ) : null}
          <View style={s.tagsRow}>
            {item.category ? (
              <Text style={[s.catText, { color: accent }]}>{item.category.toUpperCase()}</Text>
            ) : null}
            {visibleTags.map(tag => (
              <TouchableOpacity
                key={tag}
                style={[s.tagChip, activeTag === tag && s.tagChipActive]}
                onPress={e => { e.stopPropagation?.(); Haptics.selectionAsync(); setActiveTag(activeTag === tag ? null : tag) }}
                hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
              >
                <Text style={[s.tagChipText, activeTag === tag && s.tagChipTextActive]}>{tag}</Text>
              </TouchableOpacity>
            ))}
          </View>
          {/* VERROUILLÉE : prix + sélection. Avant, une ressource payante n'affichait NI
              cadenas, NI prix, NI bouton — juste une carte sans téléchargement. Le paywall
              était muet : l'utilisateur ne pouvait pas deviner qu'il y avait à acheter. */}
          {verrouillee ? (
            <TouchableOpacity
              style={[
                s.buyBtn,
                { borderColor: accent + '55', backgroundColor: accent + '12' },
                choisie && { borderColor: accent, backgroundColor: accent + '26' },
              ]}
              onPress={e => { e.stopPropagation?.(); basculer(item.id) }}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              activeOpacity={0.8}
            >
              <Text style={[s.buyBtnText, { color: accent }]}>
                {choisie ? `✓  ${t.resInCart}` : `🔒  ${prixLabel(item)}  ·  ${t.resAdd}`}
              </Text>
            </TouchableOpacity>
          ) : fileUrl ? (
            <TouchableOpacity
              style={[s.downloadBtn, { borderColor: accent + '55', backgroundColor: accent + '12' }]}
              onPress={e => {
                e.stopPropagation?.()
                Haptics.selectionAsync()
                Linking.openURL(fileUrl).catch(() => {})
              }}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              activeOpacity={0.8}
            >
              <Text style={[s.downloadBtnText, { color: accent }]}>📄  {t.resDownload}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
        <Text style={s.arrow}>→</Text>
      </TouchableOpacity>
    )
  }

  return (
    <Screen>
      {/* Header */}
      <ScreenHeader
        eyebrow="MARCUS VANCE"
        title={t.navResources}
        subtitle="Listicles · Templates · Guides · Ebooks"
        border={false}
      />

      {/* Barre de recherche */}
      <View style={s.searchWrap}>
        <Text style={s.searchIcon}>🔍</Text>
        <TextInput
          style={s.search}
          placeholder={`${t.search}…`}
          placeholderTextColor={colors.dim}
          value={query}
          onChangeText={txt => { setQuery(txt); setPage(1) }}
          returnKeyType="search"
        />
        {query.length > 0 && (
          <TouchableOpacity onPress={() => setQuery('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Text style={s.searchClear}>✕</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Filtre catégories */}
      {allCats.length > 1 && (
        <View style={s.cats}>
          <FlatList
            horizontal showsHorizontalScrollIndicator={false}
            data={allCats} keyExtractor={c => c}
            contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}
            renderItem={({ item: cat }) => {
              const isActive = activeCat === cat
              const cnt = categories.find(c => c.category === cat)?.count
              return (
                <TouchableOpacity
                  style={[s.catBtn, isActive && s.catBtnActive]}
                  onPress={() => { Haptics.selectionAsync(); setActiveCat(cat); setPage(1) }}
                >
                  <Text style={[s.catBtnText, isActive && s.catBtnTextActive]}>
                    {cat === 'all' ? t.filterAll.toUpperCase() : cat.toUpperCase()}
                    {cnt != null ? ` ${cnt}` : ''}
                  </Text>
                </TouchableOpacity>
              )
            }}
          />
        </View>
      )}

      {/* Filtre tags */}
      {allTags.length > 0 && (
        <View style={s.tagFilterRow}>
          <FlatList
            horizontal showsHorizontalScrollIndicator={false}
            data={activeTag ? [activeTag, ...allTags.filter(t => t !== activeTag)] : allTags}
            keyExtractor={t => t}
            contentContainerStyle={{ paddingHorizontal: 20, gap: 6 }}
            renderItem={({ item: tag }) => (
              <TouchableOpacity
                style={[s.tagFilterChip, activeTag === tag && s.tagFilterChipActive]}
                onPress={() => { Haptics.selectionAsync(); setActiveTag(activeTag === tag ? null : tag) }}
              >
                <Text style={[s.tagFilterText, activeTag === tag && s.tagFilterTextActive]}>
                  {activeTag === tag ? '✕ ' : ''}{tag}
                </Text>
              </TouchableOpacity>
            )}
          />
          {activeTag && (
            <Text style={s.filterCount}>
              {t.resResultsCount.replace('{{n}}', String(filteredItems.length))}
            </Text>
          )}
        </View>
      )}

      {/* Liste */}
      {loading ? (
        <ActivityIndicator color={colors.gold2} style={{ marginTop: 60 }} />
      ) : error ? (
        <EmptyState
          icon="⚠️"
          title={t.loadErrorTitle}
          subtitle={t.loadErrorSub}
          actionLabel={t.retry}
          onAction={() => { setLoading(true); load(1, activeCat, query, false).finally(() => setLoading(false)) }}
          variant="empty"
        />
      ) : (
        <FlatList
          data={filteredItems}
          keyExtractor={r => r.id}
          renderItem={renderItem}
          contentContainerStyle={s.list}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.gold} />}
          onEndReached={loadMore}
          onEndReachedThreshold={0.3}
          ListFooterComponent={loadingMore ? <ActivityIndicator color={colors.gold2} style={{ marginVertical: 16 }} /> : null}
          ListEmptyComponent={
            <EmptyState
              icon="📭"
              title={t.resEmpty}
              subtitle={t.resEmptySub}
              variant="empty"
            />
          }
        />
      )}

      {/* PANIER — n'apparaît que quand quelque chose est sélectionné. Il dit ce qu'il
          manque pour atteindre le minimum, au lieu de présenter un bouton mort : le
          serveur refuse en dessous de 5, autant l'annoncer ici. */}
      {panier.size > 0 && (
        <View style={s.panierBar}>
          <View style={{ flex: 1 }}>
            <Text style={s.panierCount}>
              {panier.size} {panier.size > 1 ? t.resCartItems : t.resCartItem} · ${panier.size}
            </Text>
            <Text style={s.panierHint}>
              {panier.size < PANIER_MIN
                ? t.resCartNeedMore
                    .replace('{{n}}', String(PANIER_MIN - panier.size))
                    .replace('{{min}}', String(PANIER_MIN))
                : t.resCartLifetime}
            </Text>
          </View>
          <TouchableOpacity
            style={[s.panierBtn, panier.size < PANIER_MIN && s.panierBtnOff]}
            onPress={acheter}
            disabled={panier.size < PANIER_MIN || achatEnCours}
            activeOpacity={0.85}
          >
            {achatEnCours
              ? <ActivityIndicator color={colors.bg} size="small" />
              : <Text style={s.panierBtnText}>{t.resBuy.replace('{{amount}}', `$${panier.size}`)}</Text>}
          </TouchableOpacity>
        </View>
      )}
    </Screen>
  )
}

const s = StyleSheet.create({
  searchWrap: { flexDirection: 'row', alignItems: 'center', marginHorizontal: sp[5], marginBottom: sp[3], paddingHorizontal: sp[3] + 2, height: 42, borderWidth: 1, borderColor: palette.border, borderRadius: radius.sm + 2, backgroundColor: palette.surface1, gap: sp[2] },
  searchIcon: { fontSize: fontSize.xs, color: palette.dim },
  search: { flex: 1, fontSize: fontSize.sm, color: palette.fg, fontFamily: fontFamily.sans },
  searchClear: { fontSize: fontSize.sm, color: palette.dim, padding: sp[1] },

  cats: { marginBottom: sp[2] },
  catBtn: { paddingHorizontal: sp[3], paddingVertical: sp[1] + 2, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)', borderRadius: radius.full },
  catBtnActive: { borderColor: palette.brand + '80', backgroundColor: palette.brandFaint },
  catBtnText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 1, color: palette.muted },
  catBtnTextActive: { color: palette.brandLight },

  list: { paddingHorizontal: sp[5], paddingBottom: sp[5], gap: sp[2] + 2 },

  tagFilterRow: { marginBottom: sp[1] },
  tagFilterChip: { paddingHorizontal: sp[2] + 2, paddingVertical: sp[1] + 1, borderWidth: 1, borderColor: palette.border, borderRadius: radius.full, backgroundColor: 'transparent' },
  tagFilterChipActive: { borderColor: palette.brandLight, backgroundColor: palette.brandFaint },
  tagFilterText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 0.5, color: palette.dim },
  tagFilterTextActive: { color: palette.brandLight },
  filterCount: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, color: palette.muted, paddingHorizontal: sp[5], marginTop: sp[1] },

  buyBtn: { alignSelf: 'flex-start', marginTop: sp[1] + 2, paddingHorizontal: sp[3], paddingVertical: sp[1] + 3, borderWidth: 1, borderRadius: radius.full },
  buyBtnText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 0.5, fontWeight: '600' },

  panierBar: { position: 'absolute', left: sp[4], right: sp[4], bottom: sp[4], flexDirection: 'row', alignItems: 'center', gap: sp[3], paddingHorizontal: sp[4], paddingVertical: sp[3], backgroundColor: palette.surface2, borderWidth: 1, borderColor: palette.brand + '55', borderRadius: radius.md },
  panierCount: { fontFamily: fontFamily.sans, fontSize: fontSize.sm, color: palette.fg, fontWeight: '700' },
  panierHint: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, color: palette.muted, marginTop: 2 },
  panierBtn: { paddingHorizontal: sp[4], paddingVertical: sp[2] + 2, borderRadius: radius.full, backgroundColor: palette.brand, minWidth: 104, alignItems: 'center' },
  panierBtnOff: { opacity: 0.35 },
  panierBtnText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 0.5, color: palette.bg, fontWeight: '700' },

  card: { flexDirection: 'row', alignItems: 'flex-start', gap: sp[3], backgroundColor: palette.surface1, borderWidth: 1, borderColor: palette.border, borderRadius: radius.md, padding: sp[3] + 2, overflow: 'hidden' },
  cardAccent: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, borderTopLeftRadius: radius.md, borderBottomLeftRadius: radius.md },
  iconBox: { width: 44, height: 44, borderRadius: radius.sm + 2, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  iconText: { fontSize: 22 },
  cardBody: { flex: 1, gap: sp[1] + 1 },
  cardTitleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: sp[1] + 2 },
  cardTitle: { fontSize: fontSize.sm, fontFamily: fontFamily.sansBold, color: palette.fg, lineHeight: 19 },
  cardExcerpt: { fontSize: fontSize.caption, color: palette.muted, lineHeight: 17, fontFamily: fontFamily.sans },
  catRow: { flexDirection: 'row', marginTop: 2 },
  catText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 1 },
  arrow: { fontSize: fontSize.sm, color: palette.dim, flexShrink: 0, paddingTop: 2 },
  diffBadge: { borderWidth: 1, borderRadius: radius.full, paddingHorizontal: sp[1] + 2, paddingVertical: 2, flexShrink: 0 },
  diffText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 0.5 },
  tagsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: sp[1], marginTop: 2 },
  tagChip: { paddingHorizontal: 7, paddingVertical: 3, borderWidth: 1, borderColor: palette.border, borderRadius: radius.full, backgroundColor: 'transparent' },
  tagChipActive: { borderColor: palette.brandLight, backgroundColor: palette.brandFaint },
  tagChipText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 0.3, color: palette.dim },
  tagChipTextActive: { color: palette.brandLight },
  downloadBtn: { alignSelf: 'flex-start', marginTop: sp[2], paddingHorizontal: sp[3], paddingVertical: sp[1] + 3, borderWidth: 1, borderRadius: radius.full },
  downloadBtnText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 0.5 },

  empty: { alignItems: 'center', paddingTop: sp[15] ?? 60, gap: sp[3] },
  emptyIcon: { fontSize: 36 },
  emptyText: { fontSize: fontSize.sm, color: palette.muted, fontFamily: fontFamily.sans },
})
