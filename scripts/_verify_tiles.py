"""Vérifie que les 27 tuiles require()-ées par lib/categoryArt.ts existent et sont décodables.

Une tuile absente ou corrompue n'est pas un repli silencieux : c'est un échec de bundling
Metro (require statique). Ce script doit passer avant tout build.
"""
from pathlib import Path

from PIL import Image

CATS = [
    "marketing", "business", "finance", "mindset",
    "sales", "content", "leadership", "branding", "default",
]
VARIANTS = ["", "_b", "_c"]

OUT = Path(__file__).resolve().parent.parent / "assets" / "cats"

bad = []
for cat in CATS:
    for var in VARIANTS:
        p = OUT / f"cat_{cat}{var}.jpg"
        if not p.exists():
            bad.append(f"MANQUE   {p.name}")
            continue
        try:
            with Image.open(p) as im:
                im.verify()
            with Image.open(p) as im:
                fmt, size = im.format, im.size
            if fmt != "JPEG":
                bad.append(f"FORMAT   {p.name} -> {fmt}")
            else:
                print(f"ok  {p.name:26} {size[0]}x{size[1]} {p.stat().st_size}o")
        except Exception as exc:
            bad.append(f"CORROMPU {p.name}: {exc}")

print(f"\n--- {len(CATS) * len(VARIANTS) - len(bad)}/{len(CATS) * len(VARIANTS)} tuiles valides")
for b in bad:
    print(b)
raise SystemExit(1 if bad else 0)
