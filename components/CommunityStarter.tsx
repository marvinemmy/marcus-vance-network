import { View, Text, StyleSheet, TouchableOpacity, ScrollView, type ScrollViewProps } from 'react-native'
import { palette, fontFamily, fontSize } from '../lib/design'
import { useLang } from '../lib/LanguageContext'
import type { CommunityStarter as Starter } from '../lib/api-client'

/**
 * Amorce d'un salon vide.
 *
 * Un salon sans message affichait une liste vide : un cul-de-sac. On le remplace par
 * quatre choses qui donnent envie d'écrire, dans l'ordre où on les lit :
 *
 *   0. l'ACCUEIL — à quoi sert CE salon, et l'invitation explicite à poster le premier
 *      message. Texte servi par le serveur (paramétrable, traduit) : on peut le corriger
 *      sans republier l'APK. Absent d'un vieux backend → la carte disparaît, rien ne casse ;
 *   1. la QUESTION DU JOUR — un sujet concret, identique pour tous ce jour-là ;
 *   2. les MEMBRES PRÉSENTS — la preuve qu'on n'écrit pas dans le vide ; quand on est
 *      seul, on le dit franchement (« tu es le premier ici ») au lieu de gonfler un
 *      compteur : mentir sur la présence se paie au premier message sans réponse ;
 *   3. le PREMIER MESSAGE SUGGÉRÉ — un tap remplit le composer, il reste à envoyer.
 *
 * Le composant n'envoie rien lui-même : il pré-remplit la zone de saisie via
 * `onPickMessage`. L'utilisateur garde la main sur ce qu'il publie.
 */

type Props = {
  starter: Starter
  /**
   * Pré-remplit le composer avec ce texte et lui donne le focus.
   * Appelé avec `''` par le bouton « Répondre » : le composer s'ouvre vide, l'utilisateur
   * répond à la question du jour avec ses propres mots.
   */
  onPickMessage: (text: string) => void
  /** Permet à l'écran de garder le pull-to-refresh sur l'amorce. */
  refreshControl?: ScrollViewProps['refreshControl']
}

const AVATAR_MAX = 5

export default function CommunityStarter({ starter, onPickMessage, refreshControl }: Props) {
  const { t } = useLang()
  const tt = t as any

  const { welcome, question, suggestions, presence } = starter
  const shown = presence.members.slice(0, AVATAR_MAX)
  const overflow = Math.max(0, presence.online_count - shown.length)

  const count = (tpl: string, n: number) => (tpl || '{{n}}').replace('{{n}}', String(n))

  return (
    <ScrollView
      style={s.flex}
      contentContainerStyle={s.content}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      refreshControl={refreshControl}
    >
      {/* 0. Accueil du salon — ce qu'on fait ici, et l'invitation à ouvrir le bal. */}
      {welcome?.body ? (
        <View style={s.welcomeCard}>
          <Text style={s.welcomeTitle}>{welcome.title}</Text>
          <Text style={s.welcomeBody}>{welcome.body}</Text>
        </View>
      ) : null}

      {/* 1. Question du jour — la carte la plus visible, elle porte l'or de la marque. */}
      <View style={s.questionCard}>
        <View style={s.eyebrowRow}>
          <View style={s.eyebrowDot} />
          <Text style={s.eyebrow}>{tt.communityStarterQuestion}</Text>
        </View>
        <Text style={s.questionText}>{question.text}</Text>
        <TouchableOpacity
          style={s.answerBtn}
          activeOpacity={0.85}
          onPress={() => onPickMessage('')}
          accessibilityRole="button"
          accessibilityLabel={tt.communityStarterAnswer}
        >
          <Text style={s.answerBtnText}>{tt.communityStarterAnswer}</Text>
        </TouchableOpacity>
      </View>

      {/* 2. Membres présents — vraie présence, ou aveu honnête de solitude. */}
      <View style={s.block}>
        <Text style={s.blockLabel}>{tt.communityStarterPresence}</Text>

        {presence.alone ? (
          <View style={s.aloneCard}>
            <Text style={s.aloneTitle}>{tt.communityStarterAlone}</Text>
            <Text style={s.aloneSub}>{tt.communityStarterAloneSub}</Text>
          </View>
        ) : (
          <View style={s.presenceRow}>
            <View style={s.avatars}>
              {shown.map((m, i) => (
                <View
                  key={m.user_id}
                  style={[s.avatar, i > 0 && s.avatarOverlap, m.is_you && s.avatarYou]}
                >
                  <Text style={s.avatarText}>{m.initials || '?'}</Text>
                </View>
              ))}
              {overflow > 0 && (
                <View style={[s.avatar, s.avatarOverlap, s.avatarMore]}>
                  <Text style={s.avatarMoreText}>+{overflow}</Text>
                </View>
              )}
            </View>
            <View style={s.presenceCounts}>
              <View style={s.onlineRow}>
                <View style={s.onlineDot} />
                <Text style={s.onlineText}>
                  {count(tt.communityStarterOnline, presence.online_count)}
                </Text>
              </View>
              {presence.active_today > presence.online_count && (
                <Text style={s.todayText}>
                  {count(tt.communityStarterActiveToday, presence.active_today)}
                </Text>
              )}
            </View>
          </View>
        )}
      </View>

      {/* 3. Premier message suggéré — un tap et le composer est rempli. */}
      <View style={s.block}>
        <Text style={s.blockLabel}>{tt.communityStarterSuggest}</Text>
        {suggestions.map((text, i) => (
          <TouchableOpacity
            key={i}
            style={s.suggestion}
            activeOpacity={0.8}
            onPress={() => onPickMessage(text)}
            accessibilityRole="button"
            accessibilityLabel={`${tt.communityStarterUse} : ${text}`}
          >
            <Text style={s.suggestionText} numberOfLines={3}>{text}</Text>
            <Text style={s.suggestionUse}>{tt.communityStarterUse}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </ScrollView>
  )
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 16, paddingBottom: 24, gap: 20 },

  // Accueil du salon — sobre (surface neutre) : c'est la question du jour qui doit
  // attirer l'œil et l'or de la marque, l'accueil se lit puis s'efface.
  welcomeCard: {
    borderRadius: 16, padding: 16,
    backgroundColor: palette.surface1,
    borderWidth: 1, borderColor: palette.border,
  },
  welcomeTitle: { fontFamily: fontFamily.sansXBold, fontSize: 16, color: palette.fg, letterSpacing: -0.2 },
  welcomeBody: { fontFamily: fontFamily.sans, fontSize: 13, lineHeight: 20, color: palette.muted, marginTop: 8 },

  // Question du jour
  questionCard: {
    borderRadius: 18, padding: 18,
    backgroundColor: palette.brandGlow,
    borderWidth: 1, borderColor: palette.brandFaint,
  },
  eyebrowRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  eyebrowDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: palette.brand },
  eyebrow: {
    fontFamily: fontFamily.mono, fontSize: 10, color: palette.brand,
    letterSpacing: 1.4, textTransform: 'uppercase',
  },
  questionText: {
    fontFamily: fontFamily.sansXBold, fontSize: 19, lineHeight: 27,
    color: palette.fg, marginTop: 12, letterSpacing: -0.3,
  },
  answerBtn: {
    alignSelf: 'flex-start', marginTop: 16,
    borderRadius: 100, paddingHorizontal: 20, paddingVertical: 10,
    backgroundColor: palette.brand,
  },
  answerBtnText: { fontFamily: fontFamily.sansXBold, fontSize: 13, color: palette.onBrand, letterSpacing: 0.2 },

  // Blocs secondaires
  block: { gap: 10 },
  blockLabel: {
    fontFamily: fontFamily.mono, fontSize: 10, color: palette.muted,
    letterSpacing: 1.2, textTransform: 'uppercase',
  },

  // Présence
  presenceRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  avatars: { flexDirection: 'row', alignItems: 'center' },
  avatar: {
    width: 36, height: 36, borderRadius: 18,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: palette.surface2,
    borderWidth: 1.5, borderColor: palette.surface0,
  },
  avatarOverlap: { marginLeft: -10 },
  avatarYou: { borderColor: palette.brand, backgroundColor: palette.brandFaint },
  avatarText: { fontFamily: fontFamily.sansXBold, fontSize: 12, color: palette.brandLight },
  avatarMore: { backgroundColor: palette.surface3 },
  avatarMoreText: { fontFamily: fontFamily.sansBold, fontSize: 11, color: palette.muted },
  presenceCounts: { flex: 1, gap: 3 },
  onlineRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  onlineDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: palette.positive },
  onlineText: { fontFamily: fontFamily.sansSemibold, fontSize: 13, color: palette.fg2 },
  todayText: { fontFamily: fontFamily.sans, fontSize: 11, color: palette.muted },

  // Seul dans le salon
  aloneCard: {
    borderRadius: 14, padding: 14,
    backgroundColor: palette.surface1,
    borderWidth: 1, borderColor: palette.border,
  },
  aloneTitle: { fontFamily: fontFamily.sansBold, fontSize: 14, color: palette.fg },
  aloneSub: { fontFamily: fontFamily.sans, fontSize: 12, lineHeight: 18, color: palette.muted, marginTop: 5 },

  // Suggestions
  suggestion: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    borderRadius: 14, paddingHorizontal: 14, paddingVertical: 13,
    backgroundColor: palette.surface1,
    borderWidth: 1, borderColor: palette.border,
  },
  suggestionText: { flex: 1, fontFamily: fontFamily.sans, fontSize: 13, lineHeight: 19, color: palette.fg2 },
  suggestionUse: {
    fontFamily: fontFamily.sansXBold, fontSize: fontSize.caption,
    color: palette.brandLight, letterSpacing: 0.5, textTransform: 'uppercase',
  },
})
