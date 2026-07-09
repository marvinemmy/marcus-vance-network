#!/usr/bin/env bash
# Génère les tuiles de fond or/noir des vignettes (assets/cats/) via Pollinations.
#
# Pourquoi build-time et pas runtime : une génération à froid coûte ~45 s. Avec 1456 cours,
# appeler Pollinations depuis l'app rendrait la liste inutilisable. On fige donc un banc de
# tuiles déterministes (seed constante → même image à chaque run), embarqué dans l'APK.
# L'unicité par item vient ensuite du sigil SVG (lib/thumbnail.ts), pas de la tuile.
#
# Usage : bash scripts/gen-category-art.sh [--force]
# Idempotent : une tuile déjà présente et valide n'est pas régénérée.
set -uo pipefail

OUT="$(cd "$(dirname "$0")/.." && pwd)/assets/cats"
FORCE="${1:-}"
mkdir -p "$OUT"

BASE="luxury abstract emblem, %s, metallic gold foil on deep black background, minimal geometric, premium luxury branding, centered symmetrical composition, dark matte backdrop, no text, no letters, no words, no people, no faces"

# cat|variant|seed|theme
SPECS=(
  "marketing|b|101|radiating signal waves and a rising growth arrow"
  "marketing|c|102|a stylised megaphone silhouette made of faceted planes"
  "business|b|201|a skyline of angular monoliths"
  "business|c|202|interlocking geometric pillars and arches"
  "finance|b|301|a stack of coins and an ascending bar chart"
  "finance|c|302|a faceted ingot and concentric value rings"
  "mindset|b|401|a labyrinth of concentric maze rings"
  "mindset|c|402|a geometric lotus of overlapping petals"
  "sales|b|501|a target with concentric rings and an arrow"
  "sales|c|502|two interlocking rings forming a deal seal"
  "content|b|601|layered overlapping pages fanned out"
  "content|c|602|a faceted quill nib over parallel rules"
  "leadership|b|701|a geometric crown of sharp facets"
  "leadership|c|702|a summit peak with ascending terraces"
  # seed 811 : 801 rend l'emblème sur un fond bleu-ardoise. gen_category_art.py (qui contrôle
  # la teinte et change de seed automatiquement) reste la voie recommandée.
  "branding|b|811|a hexagonal monogram frame and prism"
  "branding|c|802|a wax seal stamp with radiating facets"
  "default|b|901|an octagonal seal inside a laurel wreath"
  "default|c|902|a compass rose of thin gold rays"
)

is_valid_jpeg() {  # magic bytes FF D8 FF + taille plausible
  [ -f "$1" ] || return 1
  [ "$(wc -c <"$1")" -gt 3000 ] || return 1
  [ "$(head -c 3 "$1" | od -An -tx1 | tr -d ' \n')" = "ffd8ff" ]
}

urlencode() { python -c "import urllib.parse,sys;print(urllib.parse.quote(sys.argv[1],safe=''))" "$1"; }

fail=0; made=0; kept=0
for spec in "${SPECS[@]}"; do
  IFS='|' read -r cat var seed theme <<<"$spec"
  dest="$OUT/cat_${cat}_${var}.jpg"

  if [ "$FORCE" != "--force" ] && is_valid_jpeg "$dest"; then
    echo "keep  cat_${cat}_${var}.jpg"; kept=$((kept+1)); continue
  fi

  prompt=$(printf "$BASE" "$theme")
  url="https://image.pollinations.ai/prompt/$(urlencode "$prompt")?width=512&height=288&seed=${seed}&nologo=true&model=flux"

  ok=0
  for attempt in 1 2 3; do
    curl -sS -o "$dest.tmp" --max-time 180 "$url" && is_valid_jpeg "$dest.tmp" && { ok=1; break; }
    echo "  retry $attempt cat_${cat}_${var}"; sleep 5
  done

  if [ "$ok" = 1 ]; then
    mv -f "$dest.tmp" "$dest"
    echo "ok    cat_${cat}_${var}.jpg ($(wc -c <"$dest") o)"; made=$((made+1))
  else
    rm -f "$dest.tmp"
    echo "FAIL  cat_${cat}_${var}.jpg"; fail=$((fail+1))
  fi
done

echo "--- généré=$made conservé=$kept échec=$fail"
# Un échec n'est pas fatal : categoryArt retombe sur la variante 'a' si une tuile manque.
exit 0
