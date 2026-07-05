// alert.tsx — dialogue thématisé, remplaçant drop-in de `Alert.alert` de react-native.
// Objectif : plus de pop-up « écran gris » natif → un modal sombre, arrondi, avec un
// emoji contextuel et des boutons stylés (or / rouge / discret), cohérent avec l'app.
//
// Usage : dans un écran, remplacer
//     import { Alert } from 'react-native'
//   par
//     import { AppAlert as Alert } from '../lib/alert'   // (ajuster la profondeur)
// puis `Alert.alert(titre, message?, boutons?, options?)` — MÊME signature qu'avant.
//
// <AlertHost /> est monté une seule fois à la racine (_layout.tsx). Tant qu'il n'est pas
// monté, on retombe sur l'Alert natif (jamais de perte de dialogue).
import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Alert as RNAlert, Modal, View, Text, TouchableOpacity,
  StyleSheet, Animated, Pressable, Easing,
} from 'react-native';
import { palette } from './design';

type Btn = { text: string; onPress?: () => void; style?: 'default' | 'cancel' | 'destructive' };
type Cfg = { title?: string; message?: string; buttons?: Btn[]; cancelable?: boolean; emoji?: string };

// Emoji contextuel d'après les mots-clés du titre/message (FR + EN).
function pickEmoji(title?: string, message?: string): string {
  const t = `${title ?? ''} ${message ?? ''}`.toLowerCase();
  if (/(erreur|échec|echec|failed|invalide|invalid|impossible|oups)/.test(t)) return '⚠️';
  if (/(réussi|reussi|succès|succes|success|validé|valide|enregistr|bravo|félicit|felicit)/.test(t)) return '✅';
  if (/(supprim|effac|delete|retir|remove)/.test(t)) return '🗑️';
  if (/(paiement|payer|acheter|achat|purchase|payment|crédit|credit)/.test(t)) return '💳';
  if (/(envoyer|envoi|send|message)/.test(t)) return '✉️';
  if (/(déconnex|deconnex|sign out|logout|quitter)/.test(t)) return '👋';
  if (/(confirm|sûr|sur\b|es-tu|are you)/.test(t)) return '❓';
  if (/(attention|warning|alerte|prudence)/.test(t)) return '⚠️';
  if (/(bienvenue|welcome|profil|profile)/.test(t)) return '👤';
  return '💬';
}

let _show: ((c: Cfg) => void) | null = null;

/** Remplaçant drop-in de RN Alert.alert (même signature). */
export const AppAlert = {
  alert(title?: string, message?: string, buttons?: Btn[], options?: { cancelable?: boolean }) {
    const cfg: Cfg = { title, message, buttons, cancelable: options?.cancelable !== false };
    if (_show) _show(cfg);
    else RNAlert.alert(title ?? '', message, buttons as any, options); // filet avant montage
  },
};

/** Hôte du dialogue — à monter UNE fois à la racine. */
export function AlertHost() {
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const opacity = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(0.92)).current;

  useEffect(() => {
    _show = (c) => setCfg(c);
    return () => { _show = null; };
  }, []);

  useEffect(() => {
    if (cfg) {
      opacity.setValue(0); scale.setValue(0.92);
      Animated.parallel([
        Animated.timing(opacity, { toValue: 1, duration: 160, useNativeDriver: true }),
        Animated.spring(scale, { toValue: 1, friction: 7, tension: 90, useNativeDriver: true }),
      ]).start();
    }
  }, [cfg, opacity, scale]);

  const close = useCallback(() => setCfg(null), []);

  const onButton = (b: Btn) => {
    close();
    // laisser le modal se fermer avant l'action (évite un flash si l'action ouvre un écran)
    setTimeout(() => { try { b.onPress?.(); } catch {} }, 10);
  };

  const onBackdrop = () => {
    if (cfg?.cancelable === false) return;
    const cancelBtn = cfg?.buttons?.find(b => b.style === 'cancel');
    close();
    if (cancelBtn?.onPress) setTimeout(() => { try { cancelBtn.onPress?.(); } catch {} }, 10);
  };

  if (!cfg) return null;
  const emoji = cfg.emoji ?? pickEmoji(cfg.title, cfg.message);
  const buttons: Btn[] = cfg.buttons?.length ? cfg.buttons : [{ text: 'OK', style: 'default' }];
  const sideBySide = buttons.length === 2 && buttons.every(b => (b.text?.length ?? 0) <= 12);

  return (
    <Modal transparent visible animationType="none" onRequestClose={onBackdrop} statusBarTranslucent>
      <Pressable style={s.backdrop} onPress={onBackdrop}>
        <Animated.View style={{ opacity }}>
          <Pressable onPress={() => {}}>
            <Animated.View style={[s.card, { transform: [{ scale }] }]}>
              <Text style={s.emoji}>{emoji}</Text>
              {cfg.title ? <Text style={s.title}>{cfg.title}</Text> : null}
              {cfg.message ? <Text style={s.message}>{cfg.message}</Text> : null}
              <View style={[s.btnRow, sideBySide ? s.btnRowH : s.btnRowV]}>
                {buttons.map((b, i) => {
                  const kind = b.style === 'destructive' ? s.btnDestructive
                    : b.style === 'cancel' ? s.btnCancel : s.btnDefault;
                  const txtKind = b.style === 'destructive' ? s.btnTxtDestructive
                    : b.style === 'cancel' ? s.btnTxtCancel : s.btnTxtDefault;
                  return (
                    <TouchableOpacity
                      key={i} activeOpacity={0.85} onPress={() => onButton(b)}
                      style={[s.btn, kind, sideBySide && s.btnFlex]}
                    >
                      <Text style={[s.btnTxt, txtKind]}>{b.text}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </Animated.View>
          </Pressable>
        </Animated.View>
      </Pressable>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.72)', alignItems: 'center', justifyContent: 'center', padding: 28 },
  card: {
    width: '100%', maxWidth: 360, backgroundColor: palette.surface1, borderRadius: 22,
    paddingTop: 26, paddingBottom: 18, paddingHorizontal: 22, alignItems: 'center',
    borderWidth: 1, borderColor: 'rgba(196,150,58,0.28)',
    shadowColor: palette.brand, shadowOpacity: 0.35, shadowRadius: 24, shadowOffset: { width: 0, height: 10 }, elevation: 16,
  },
  emoji: { fontSize: 44, marginBottom: 10 },
  title: { color: palette.fg, fontSize: 19, fontWeight: '800', textAlign: 'center', letterSpacing: -0.3 },
  message: { color: palette.fg2, fontSize: 14.5, lineHeight: 21, textAlign: 'center', marginTop: 8 },
  btnRow: { width: '100%', marginTop: 22, gap: 9 },
  btnRowV: { flexDirection: 'column' },
  btnRowH: { flexDirection: 'row-reverse' },
  btn: { borderRadius: 100, paddingVertical: 13, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
  btnFlex: { flex: 1 },
  btnDefault: { backgroundColor: palette.brand },
  btnDestructive: { backgroundColor: 'rgba(240,82,82,0.14)', borderWidth: 1, borderColor: palette.negative },
  btnCancel: { backgroundColor: 'transparent', borderWidth: 1, borderColor: palette.border },
  btnTxt: { fontSize: 15, fontWeight: '700' },
  btnTxtDefault: { color: '#0A0A0A' },
  btnTxtDestructive: { color: palette.negative },
  btnTxtCancel: { color: palette.muted },
});
