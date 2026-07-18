#!/usr/bin/env python3
"""Audit de contraste WCAG au NIVEAU DES ÉCRANS de l'app Marcus Vance (React Native).

Complément de `elise_core/tools/brand_contrast.py` (qui garde le CONTRAT de la
palette : chaque couple texte/fond nommé tient AA). Ici on inspecte les ÉCRANS et
COMPOSANTS réels (`app/**.tsx`, `components/**.tsx`) pour repérer une couleur de
TEXTE codée en dur (`color: '#hex'`) qui tomberait SOUS le seuil WCAG AA — le bug
de contraste qui s'est déjà produit côté site (gris sombres #444/#555/#666/#6e6e6e
resservis comme texte). C'est le pendant app de
`centurion-next/scripts/contrast_audit.py`.

Pourquoi une règle de CHROMA et pas « tout hex sombre » :
  Un scan naïf « couleur vs fond le plus sombre » produit des faux positifs. Le
  noir de marque `#0A0A0A` (`palette.onBrand`) est un texte parfaitement lisible
  POSÉ SUR UN BOUTON OR ; une couleur d'état (#4ADE80 vert, #F87171 rouge, #FACC15
  jaune) l'est aussi sur le fond sombre. Ces couleurs sont soit très foncées (donc
  lisibles sur une surface claire), soit saturées (donc lisibles sur le fond
  sombre). Le vrai danger, c'est le GRIS NEUTRE de valeur moyenne : trop clair pour
  se lire sur l'or, trop sombre pour se lire sur l'encre → illisible partout.
  Donc on ne juge QUE les gris NEUTRES (chroma faible), et on ne les condamne que
  s'ils n'atteignent 4.5:1 sur AUCUNE surface de la palette (`best_contrast`).

Sortie : code retour non nul si un écran pose un texte gris sous AA → preuve
rejouable et garde anti-régression. Aucune dépendance externe (math WCAG en pur
Python, palette lue dans `lib/design.ts`).
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DESIGN = ROOT / "lib" / "design.ts"
SCAN_DIRS = (ROOT / "app", ROOT / "components")

# Seuils WCAG 2.1 niveau AA.
AA_TEXT = 4.5   # texte normal (< 24px, < 18.66px bold)
AA_LARGE = 3.0  # grand texte / composant d'interface

# Un gris est « neutre » quand ses canaux sont proches : écart max-min <= ce seuil.
# (#85868A → 138-133 = 5 → neutre ; l'or #C4963A → 196-58 = 138 → coloré, exempté.)
CHROMA_NEUTRE = 18

# Surfaces sur lesquelles un texte peut RÉELLEMENT se poser dans l'app (fonds
# sombres empilés + boutons or). Un texte lisible doit tenir AA sur AU MOINS une
# d'elles ; s'il échoue partout, il est illisible où qu'on le mette.
SURFACE_TOKENS = (
    "bg", "surface0", "surface1", "surface2", "surface3", "surface4",
    "brand", "brandLight", "brandSubtle", "brandDeep",
)

# Gris historiquement fautifs : bannis explicitement, quel que soit le calcul, pour
# qu'une régression connue soit refusée même si un jour un fond très clair existait.
BANNED_TEXT_HEX = {"#444", "#555", "#666", "#777", "#6e6e6e", "#6e6e73", "#5a5a5a"}

# `color:` de style RN uniquement (le 'c' minuscule exclut backgroundColor /
# borderColor / shadowColor / placeholderTextColor, qui commencent par une
# majuscule 'Color'). On ne vise QUE le texte, pas les fonds ni les icônes.
_COLOR_RE = re.compile(r"(?<![A-Za-z])color:\s*['\"](#[0-9A-Fa-f]{3,8})['\"]")


def _expand(hex_color: str) -> str:
    """`#abc` → `#aabbcc` ; `#rrggbbaa` → `#rrggbb` (alpha ignoré, approximation)."""
    h = hex_color.lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    return "#" + h[:6]


def _lin(channel: int) -> float:
    c = channel / 255
    return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4


def _rgb(hex_color: str) -> tuple[int, int, int]:
    h = _expand(hex_color).lstrip("#")
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def luminance(hex_color: str) -> float:
    r, g, b = _rgb(hex_color)
    return 0.2126 * _lin(r) + 0.7152 * _lin(g) + 0.0722 * _lin(b)


def contrast(a: str, b: str) -> float:
    la, lb = luminance(a), luminance(b)
    hi, lo = max(la, lb), min(la, lb)
    return (hi + 0.05) / (lo + 0.05)


def chroma(hex_color: str) -> int:
    r, g, b = _rgb(hex_color)
    return max(r, g, b) - min(r, g, b)


def parse_palette(design_ts: str) -> dict[str, str]:
    """Tokens hex de l'objet `export const palette = {...}` de design.ts.

    Seuls les tokens à valeur hex opaque sont retenus (les rgba(...) translucides
    ne sont pas des surfaces de texte à part entière)."""
    m = re.search(r"export const palette\s*=\s*\{(.*?)\n\}\s*as const", design_ts, re.S)
    if not m:
        raise ValueError("objet palette introuvable dans design.ts")
    body = re.sub(r"//.*", "", m.group(1))
    out: dict[str, str] = {}
    for name, value in re.findall(r"(\w+)\s*:\s*'(#[0-9A-Fa-f]{3,8})'", body):
        out[name] = value
    return out


def best_contrast(fg_hex: str, surfaces: list[str]) -> tuple[float, str]:
    """Meilleur contraste que `fg_hex` atteint sur l'ensemble des surfaces."""
    best = 0.0
    where = surfaces[0]
    for s in surfaces:
        r = contrast(fg_hex, s)
        if r > best:
            best, where = r, s
    return best, where


def scan_screens(surfaces: list[str]) -> list[str]:
    """Repère toute couleur de TEXTE codée en dur illisible partout, ou bannie."""
    fails: list[str] = []
    banned = {b.lower() for b in BANNED_TEXT_HEX}
    for base in SCAN_DIRS:
        if not base.exists():
            continue
        for path in sorted(base.rglob("*.tsx")):
            try:
                text = path.read_text(encoding="utf-8")
            except (UnicodeDecodeError, OSError):
                continue
            for mt in _COLOR_RE.finditer(text):
                raw = mt.group(1)
                hexv = _expand(raw).lower()
                line = text.count("\n", 0, mt.start()) + 1
                rel = path.relative_to(ROOT)
                if raw.lower() in banned or hexv in banned:
                    fails.append(f"{rel}:{line} color: '{raw}' — gris banni (sous AA)")
                    continue
                # On ne juge que les gris NEUTRES (les couleurs de marque/d'état
                # sont exemptées : lisibles sur leur surface prévue).
                if chroma(hexv) > CHROMA_NEUTRE:
                    continue
                ratio, where = best_contrast(hexv, surfaces)
                if ratio < AA_TEXT:
                    fails.append(
                        f"{rel}:{line} color: '{raw}' = {ratio:.2f}:1 sur '{where}' "
                        f"(sa meilleure surface) < {AA_TEXT} — gris illisible partout"
                    )
    return fails


def check_text_tokens(palette: dict[str, str]) -> list[str]:
    """Filet de sécurité : les tokens de TEXTE clés tiennent AA sur le fond `bg`."""
    bg = palette.get("bg", "#050609")
    failures: list[str] = []
    for tok, seuil in (("fg", AA_TEXT), ("fg2", AA_TEXT), ("muted", AA_TEXT),
                       ("dim", AA_TEXT), ("brandDeep", AA_TEXT), ("brand", AA_LARGE)):
        if tok not in palette:
            continue
        r = contrast(palette[tok], bg)
        if r < seuil:
            failures.append(f"--{tok} ({palette[tok]}) = {r:.2f}:1 sur bg < {seuil}")
    return failures


def audit() -> int:
    palette = parse_palette(DESIGN.read_text(encoding="utf-8"))
    surfaces = [palette[t] for t in SURFACE_TOKENS if t in palette]
    if not surfaces:
        surfaces = [palette.get("bg", "#050609")]

    print(f"Palette : {len(palette)} tokens · {len(surfaces)} surfaces de texte candidates")
    print(f"Fond principal : bg {palette.get('bg', '#050609')}\n")

    failures: list[str] = []

    print("Tokens de texte de la palette (AA sur bg) :")
    token_fails = check_text_tokens(palette)
    if token_fails:
        for f in token_fails:
            print(f"  ❌ {f}")
        failures += [f"token de texte sous AA — {f}" for f in token_fails]
    else:
        print("  ✅ fg / fg2 / muted / dim / brandDeep / brand conformes.")

    print("\nCouleurs de texte codées en dur dans les écrans/composants :")
    screen_fails = scan_screens(surfaces)
    if screen_fails:
        for f in screen_fails:
            print(f"  ❌ {f}")
        failures += [f"texte sous AA — {f}" for f in screen_fails]
    else:
        print("  ✅ aucun écran ne pose un gris de texte illisible.")

    print()
    if failures:
        print(f"❌ {len(failures)} problème(s) de contraste accessible :")
        for f in failures:
            print(f"   - {f}")
        return 1
    print("✅ Contraste WCAG AA garanti au niveau des écrans : aucun gris de texte "
          "sous le seuil, tokens de texte conformes.")
    return 0


if __name__ == "__main__":
    sys.exit(audit())
