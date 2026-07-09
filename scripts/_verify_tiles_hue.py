"""Audit du banc de tuiles : toutes doivent être OR/NOIR — et surtout pas bleues.

Marvin a signalé des vignettes « bleues génériques » (les couvertures d'ebook héritées).
Ce script vérifie que le banc embarqué dans l'APK n'en réintroduit pas.
Critères et pièges : voir `tile_check.py`.
"""
import sys
from pathlib import Path

from tile_check import tile_is_brand

TILES = Path(__file__).resolve().parent.parent / "assets" / "cats"

paths = sorted(TILES.glob("*.jpg"))
bad = 0
for path in paths:
    ok, why, st = tile_is_brand(path)
    bad += 0 if ok else 1
    print(f"{'ok ' if ok else 'BAD'} {path.name:26} lum{st['lum']:5.1f} "
          f"accent {st['hue']:5.1f}deg  bleu {st['blue_pct']:4.1f}%"
          f"{'' if ok else '  <- ' + why}")

print(f"\n--- {len(paths) - bad}/{len(paths)} tuiles or/noir")
sys.exit(1 if bad else 0)
