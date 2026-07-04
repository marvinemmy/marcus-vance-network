/**
 * VoiceChat.tsx — Composant conversation vocale push-to-talk avec Marcus.
 *
 * Usage :
 *   <VoiceChat jwtToken={token} />
 */

import React, { useCallback } from 'react'
import {
  View, Text, StyleSheet, TouchableOpacity,
  ActivityIndicator, Animated, Easing,
} from 'react-native'
import { useVoiceChat, VoiceState } from '@/lib/useVoiceChat'
import { useLang } from '../lib/LanguageContext'
import { palette, radius, sp, fontSize, fontFamily } from '../lib/design'

interface Props {
  jwtToken?: string | null
  lang?: string
  onTranscript?: (text: string) => void
  onResponse?:   (text: string) => void
}

const STATE_COLORS: Record<VoiceState, string> = {
  idle:       palette.brand,
  recording:  palette.negative,
  sending:    palette.warning,
  processing: palette.info,
  playing:    palette.positive,
  error:      palette.negative,
}

export default function VoiceChat({ jwtToken, lang = 'fr', onTranscript, onResponse }: Props) {
  const { t } = useLang()
  const { state, transcript, response, streamTokens, error, startRecording, stopAndSend, cancel } =
    useVoiceChat(jwtToken)

  const STATE_LABELS: Record<VoiceState, string> = {
    idle:       t.vcStateIdle,
    recording:  t.vcStateRecording,
    sending:    t.vcStateSending,
    processing: t.vcStateProcessing,
    playing:    t.vcStatePlaying,
    error:      t.vcStateError,
  }

  const isRecording  = state === 'recording'
  const isBusy       = state === 'sending' || state === 'processing'
  const isPlaying    = state === 'playing'
  const isIdle       = state === 'idle'

  // Animation de pulsation du bouton pendant l'enregistrement
  const pulseAnim = React.useRef(new Animated.Value(1)).current

  React.useEffect(() => {
    if (isRecording) {
      Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, { toValue: 1.15, duration: 600, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
          Animated.timing(pulseAnim, { toValue: 1.00, duration: 600, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        ])
      ).start()
    } else {
      pulseAnim.stopAnimation()
      Animated.timing(pulseAnim, { toValue: 1, duration: 150, useNativeDriver: true }).start()
    }
  }, [isRecording, pulseAnim])

  // Callbacks transmis vers le parent
  React.useEffect(() => { if (transcript) onTranscript?.(transcript) }, [transcript, onTranscript])
  React.useEffect(() => { if (response)   onResponse?.(response) },   [response,   onResponse])

  const handlePressIn = useCallback(async () => {
    if (!isIdle) return
    await startRecording()
  }, [isIdle, startRecording])

  const handlePressOut = useCallback(async () => {
    if (!isRecording) return
    await stopAndSend(lang)
  }, [isRecording, stopAndSend, lang])

  const btnColor = STATE_COLORS[state]

  return (
    <View style={styles.container}>
      {/* Affichage de la transcription */}
      {transcript ? (
        <View style={styles.bubble}>
          <Text style={styles.bubbleLabel}>{t.vcYou}</Text>
          <Text style={styles.bubbleText}>{transcript}</Text>
        </View>
      ) : null}

      {/* Tokens LLM en streaming */}
      {streamTokens ? (
        <View style={[styles.bubble, styles.bubbleAssistant]}>
          <Text style={styles.bubbleLabel}>{t.vcMarcus}</Text>
          <Text style={styles.bubbleText}>{streamTokens}</Text>
        </View>
      ) : null}

      {/* Réponse finale */}
      {!streamTokens && response ? (
        <View style={[styles.bubble, styles.bubbleAssistant]}>
          <Text style={styles.bubbleLabel}>{t.vcMarcus}</Text>
          <Text style={styles.bubbleText}>{response}</Text>
        </View>
      ) : null}

      {/* Erreur */}
      {error ? <Text style={styles.errorText}>{error}</Text> : null}

      {/* Bouton push-to-talk */}
      <View style={styles.btnRow}>
        <Animated.View style={{ transform: [{ scale: pulseAnim }] }}>
          <TouchableOpacity
            style={[styles.micBtn, { backgroundColor: btnColor }]}
            onPressIn={handlePressIn}
            onPressOut={handlePressOut}
            onLongPress={() => {}}        // évite le menu contextuel sur Android
            delayLongPress={60000}
            activeOpacity={0.85}
            disabled={isBusy}
          >
            {isBusy ? (
              <ActivityIndicator color="#fff" size="large" />
            ) : (
              <MicIcon active={isRecording || isPlaying} />
            )}
          </TouchableOpacity>
        </Animated.View>
      </View>

      {/* Label d'état */}
      <Text style={[styles.stateLabel, { color: btnColor }]}>
        {STATE_LABELS[state]}
      </Text>

      {/* Bouton annuler (visible si occupé ou en lecture) */}
      {(isBusy || isPlaying) ? (
        <TouchableOpacity onPress={cancel} style={styles.cancelBtn}>
          <Text style={styles.cancelText}>{t.cancel}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  )
}

// Icône micro simple (pas de dépendance externe)
function MicIcon({ active }: { active: boolean }) {
  return (
    <View style={[micStyles.wrap, active && micStyles.wrapActive]}>
      <View style={[micStyles.body, active && micStyles.bodyActive]} />
      <View style={micStyles.stand} />
      <View style={micStyles.base} />
    </View>
  )
}

const micStyles = StyleSheet.create({
  wrap:       { alignItems: 'center', justifyContent: 'center', width: 32, height: 44 },
  wrapActive: {},
  body:       { width: 18, height: 26, borderRadius: 9, backgroundColor: palette.fg, marginBottom: 2 },
  bodyActive: { backgroundColor: palette.brandLight },
  stand:      { width: 1.5, height: 8, backgroundColor: palette.fg },
  base:       { width: 22, height: 2, borderRadius: 1, backgroundColor: palette.fg },
})

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    paddingVertical: sp[6],
    paddingHorizontal: sp[4],
  },
  bubble: {
    backgroundColor: palette.surface2,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radius.md,
    padding: sp[3],
    marginBottom: sp[3],
    alignSelf: 'stretch',
    maxWidth: 460,
  },
  bubbleAssistant: {
    backgroundColor: palette.brandFaint,
    borderColor: palette.brandDim,
  },
  bubbleLabel: {
    fontSize: fontSize.mini,
    fontFamily: fontFamily.sansBold,
    color: palette.muted,
    marginBottom: sp[1],
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  bubbleText: {
    fontSize: fontSize.md,
    fontFamily: fontFamily.sans,
    color: palette.fg,
    lineHeight: 22,
  },
  errorText: {
    color: palette.negative,
    fontSize: fontSize.xs,
    marginBottom: sp[3],
    textAlign: 'center',
  },
  btnRow: {
    marginVertical: sp[5],
  },
  micBtn: {
    width: 80,
    height: 80,
    borderRadius: 40,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
  },
  stateLabel: {
    fontSize: fontSize.xs,
    fontFamily: fontFamily.sansSemibold,
    marginTop: sp[1],
  },
  cancelBtn: {
    marginTop: sp[4],
    paddingHorizontal: sp[6],
    paddingVertical: sp[2],
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: palette.borderMid,
  },
  cancelText: {
    color: palette.muted,
    fontSize: fontSize.sm,
  },
})
