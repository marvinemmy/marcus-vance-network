#!/usr/bin/env bash
# smoke-device.sh — LANCE VRAIMENT L'APP, sur un vrai Android (emulateur CI ou telephone).
#
# Pourquoi ce fichier existe. Les 22 « suites de tests » de l'app faisaient toutes du
# readFileSync : elles RELISENT le code source. Aucune ne demarrait l'app. Elles ne peuvent
# donc attraper que ce que quelqu'un a pense a chercher — et elles ont laisse passer, coup sur
# coup : une app qui CRASHAIT au lancement, un APK dont le JavaScript datait de juin, et un
# APK sans cle Stripe donc INCAPABLE d'ouvrir une feuille de paiement. Trois pannes qu'un
# simple demarrage aurait vues en dix secondes.
#
# Ce script est cet etage-la : il installe, il ouvre, il navigue, et il ECHOUE si l'app tombe.
# Usage :  ./scripts/smoke-device.sh <chemin/vers.apk> [dossier_captures]
set -uo pipefail

APK="${1:?usage: smoke-device.sh <apk> [captures]}"
SHOTS="${2:-smoke-shots}"
PKG="com.marcusvance.app"
ACT="$PKG/.MainActivity"
SCHEME="marcusvance"
mkdir -p "$SHOTS"

ROUGES=0
ko() { echo "  ✗ $1"; ROUGES=$((ROUGES + 1)); }
ok() { echo "  ✓ $1"; }

echo "== Installation =="
adb install -r -d "$APK" >/dev/null 2>&1 && ok "APK installe" || { ko "installation impossible"; exit 1; }

# Le journal ne doit contenir QUE cette session : sinon on juge l'app sur les crashes d'une autre.
adb logcat -c

echo
echo "== Demarrage =="
adb shell am start -n "$ACT" -a android.intent.action.MAIN >/dev/null 2>&1
sleep 12
adb exec-out screencap -p > "$SHOTS/01-demarrage.png" 2>/dev/null

vivant() { adb shell pidof "$PKG" >/dev/null 2>&1; }
vivant && ok "l'app tourne apres demarrage" || ko "L'APP EST MORTE apres le demarrage (crash)"

echo
echo "== Navigation (deep links expo-router) =="
# On visite les ecrans qui portent l'ARGENT et le contenu. Un ecran qui tue le process est un
# defaut bloquant, meme si le code « compile ».
i=2
for route in "(tabs)/courses" "(tabs)/resources" "(tabs)/podcasts" "(tabs)/coaching" "shop" "(tabs)/profile"; do
  adb shell am start -a android.intent.action.VIEW -d "$SCHEME://$route" >/dev/null 2>&1
  sleep 5
  nom=$(printf "%02d-%s" "$i" "$(echo "$route" | tr -d '()/' )")
  adb exec-out screencap -p > "$SHOTS/$nom.png" 2>/dev/null
  if vivant; then ok "$route"; else ko "$route — L'APP EST MORTE en ouvrant cet ecran"; fi
  i=$((i + 1))
done

echo
echo "== Journal (ce que l'app a crie pendant qu'on la regardait) =="
adb logcat -d > "$SHOTS/logcat.txt" 2>/dev/null

# Cette panne-la n'est PAS un bug du produit, et elle doit se dire elle-meme : l'APK de
# distribution est compile pour arm64-v8a seul, donc `libreactnative.so` n'existe pas sur un
# emulateur x86_64 et Android tue le process avant la premiere ligne de JavaScript. Sans ce
# message, on part chercher un bug applicatif qui n'existe pas (ce qui est arrive).
if grep -q "SoLoaderDSONotFoundError" "$SHOTS/logcat.txt"; then
  ko "ABI INCOMPATIBLE : l'APK n'embarque pas les bibliotheques natives de cet appareil"
  echo "     -> construire l'APK avec -PreactNativeArchitectures=\$(adb shell getprop ro.product.cpu.abi)"
  echo "     -> ce n'est pas un defaut de l'app : sur un telephone arm64, ce meme APK demarre."
fi

grep -q "FATAL EXCEPTION" "$SHOTS/logcat.txt" \
  && { ko "FATAL EXCEPTION dans le journal"; grep -A 6 "FATAL EXCEPTION" "$SHOTS/logcat.txt" | head -12; } \
  || ok "aucune FATAL EXCEPTION"

# L'erreur JS qui a deja tue cette app (un nom supprime encore appele) ne laisse PAS de trace
# native : elle passe par ReactNativeJS. Sans cette ligne, un ecran blanc passerait pour vert.
if grep -Eq "ReactNativeJS.*(TypeError|ReferenceError|is not a function|undefined is not)" "$SHOTS/logcat.txt"; then
  ko "erreur JavaScript fatale (ecran blanc garanti)"
  grep -E "ReactNativeJS.*(TypeError|ReferenceError|is not)" "$SHOTS/logcat.txt" | head -4
else
  ok "aucune erreur JavaScript fatale"
fi

# La panne de paiement se DIT maintenant (lib/stripe.ts). On l'ecoute.
if grep -q "EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY absente" "$SHOTS/logcat.txt"; then
  ko "PAIEMENT IMPOSSIBLE : l'app demarre sans cle Stripe (aucune feuille de paiement ne s'ouvrira)"
else
  ok "l'app ne se plaint pas d'une cle Stripe manquante"
fi

echo
if [ "$ROUGES" -gt 0 ]; then
  echo "✗ $ROUGES defaut(s) sur APPAREIL REEL — cet APK ne doit pas etre livre."
  exit 1
fi
echo "✓ l'app demarre, survit a tous les ecrans, et peut encaisser. Captures : $SHOTS/"
