"""Contrôle « or/noir » d'une tuile de fond — source unique, partagée.

Utilisé par `_verify_tiles_hue.py` (audit du banc) et `gen_category_art.py` (porte de
génération : une tuile au fond froid est rejetée et le seed suivant est tenté).

Ce qui définit une tuile de marque :
  * fond SOMBRE (l'or n'est qu'un accent) ;
  * accent AMBRE (teinte 20-60°), jamais bleu (190-260°).

Piège mesuré : sur une tuile quasi noire, les pixels « les plus lumineux » restent du bruit
JPEG à (1,2,3) — saturation forte, teinte bleutée, invisible à l'œil. D'où le plancher de
LUMINOSITÉ `v > 0.15` : sans lui, une tuile parfaitement dorée est signalée bleue.
"""
from __future__ import annotations

import colorsys
from pathlib import Path

from PIL import Image

GOLD_MIN, GOLD_MAX = 20.0, 60.0  # teinte ambre / or, en degrés
BLUE_MIN, BLUE_MAX = 190.0, 260.0
MAX_LUM = 120.0     # au-delà, ce n'est plus un fond noir
MAX_BLUE_PCT = 5.0  # tolérance de pixels bleus dans l'accent
MIN_SAT, MIN_VAL = 0.15, 0.15


def _lum(p: tuple[int, int, int]) -> float:
    return 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2]


def tile_stats(path: Path) -> dict:
    """Luminance moyenne, teinte moyenne de l'accent, % de pixels bleus dans l'accent."""
    img = Image.open(path).convert("RGB").resize((64, 64))
    px = list(img.getdata())
    mean_lum = sum(_lum(p) for p in px) / len(px)

    accents = sorted(px, key=_lum, reverse=True)[: max(1, len(px) // 10)]
    hues = []
    for r, g, b in accents:
        h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
        if s > MIN_SAT and v > MIN_VAL:
            hues.append(h * 360)

    mean_hue = sum(hues) / len(hues) if hues else -1.0
    blue_pct = (100 * sum(BLUE_MIN <= h <= BLUE_MAX for h in hues) / len(hues)) if hues else 0.0
    return {"lum": mean_lum, "hue": mean_hue, "blue_pct": blue_pct, "accent_px": len(hues)}


def tile_is_brand(path: Path) -> tuple[bool, str, dict]:
    """(conforme, raison du rejet, stats). `raison` est vide si conforme."""
    st = tile_stats(path)
    if st["lum"] >= MAX_LUM:
        return False, f"fond trop clair (lum {st['lum']:.0f})", st
    if not st["accent_px"]:
        return False, "aucun accent doré visible", st
    if st["blue_pct"] >= MAX_BLUE_PCT:
        return False, f"{st['blue_pct']:.0f}% de pixels bleus dans l'accent", st
    if not (GOLD_MIN <= st["hue"] <= GOLD_MAX):
        return False, f"accent non doré (teinte {st['hue']:.0f} deg)", st
    return True, "", st
