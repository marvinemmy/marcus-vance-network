/**
 * VoiceChat.tsx — Composant conversation vocale push-to-talk avec Élise.
 *
 * Usage :
 *   <VoiceChat jwtToken={token} />
 */

import React, { useCallback } from 'react'
import {
  View, Text, StyleSheet, TouchableOpacity,
  ActivityIndicator, Animated, Easing, Platform,
} from 'react-native'
import { useVoiceChat, VoiceState } from '@/lib/useVoiceChat'
import { useLang } from '../lib/LanguageContext'

interface Props {
  jwtToken?: string | null
  lang?: string
  onTranscript?: (text: string) => void
  onResponse?:   (text: string) => void
}

const STATE_COLORS: Record<VoiceState, string> = {
  idle:       '#6C63FF',
  recording:  '#E53E3E',
  sending:    '#ED8936',
  processing: '#3182CE',
  playing:    '#38A169',
  error:      '#E53E3E',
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
        <View style={[styles.bubble, styles.bubbleElise]}>
          <Text style={styles.bubbleLabel}>{t.vcElise}</Text>
          <Text style={styles.bubbleText}>{streamTokens}</Text>
        </View>
      ) : null}

      {/* Réponse finale */}
      {!streamTokens && response ? (
        <View style={[styles.bubble, styles.bubbleElise]}>
          <Text style={styles.bubbleLabel}>{t.vcElise}</Text>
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
  body:       { width: 18, height: 26, borderRadius: 9, backgroundColor: '#fff', marginBottom: 2 },
  bodyActive: { backgroundColor: '#FFE066' },
  stand:      { width: 1.5, height: 8, backgroundColor: '#fff' },
  base:       { width: 22, height: 2, borderRadius: 1, backgroundColor: '#fff' },
})

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    paddingVertical: 24,
    paddingHorizontal: 16,
  },
  bubble: {
    backgroundColor: '#F3F0FF',
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
    alignSelf: 'stretch',
    maxWidth: 460,
  },
  bubbleElise: {
    backgroundColor: '#EBF8F0',
  },
  bubbleLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#888',
    marginBottom: 4,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  bubbleText: {
    fontSize: 15,
    color: '#1A1A2E',
    lineHeight: 22,
  },
  errorText: {
    color: '#E53E3E',
    fontSize: 13,
    marginBottom: 12,
    textAlign: 'center',
  },
  btnRow: {
    marginVertical: 20,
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
    fontSize: 13,
    fontWeight: '600',
    marginTop: 4,
  },
  cancelBtn: {
    marginTop: 16,
    paddingHorizontal: 24,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#CBD5E0',
  },
  cancelText: {
    color: '#718096',
    fontSize: 14,
  },
})
