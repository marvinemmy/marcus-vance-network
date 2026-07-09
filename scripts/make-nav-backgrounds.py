# -*- coding: utf-8 -*-
"""Fabrique les fonds illustres des tuiles « Acces rapide » (assets/nav/bg_*.jpg).

    python scripts/make-nav-backgrounds.py            # regenere tout dans assets/nav/
    python scripts/make-nav-backgrounds.py --out /tmp/x   # ailleurs, pour comparer

Deux contraintes dictent la forme des fonds :

1. La tuile fait ~152x140pt et l'image est en `resizeMode="cover"` : elle est RECADREE.
   Une illustration a sujet centre (un livre, un sac a main) se fait rogner et disparait —
   c'est le bug d'origine : 7 tuiles sur 8 paraissaient vides, seule Communaute (motif
   reparti sur toute la surface) survivait. D'ou des MOTIFS ALLOVER, lisibles a tout cadrage.

2. Le texte de la tuile est ancre en BAS. React Native n'a pas de degrade ici
   (expo-linear-gradient n'est pas installe) et un scrim plat assez opaque pour proteger le
   texte eteint aussi le motif du haut. On CUIT donc la rampe sombre dans l'asset.

Le generateur (Pollinations/flux, gratuit, sans cle) ne respecte ni la couleur demandee (il
rend du blanc sur noir) ni la densite (une planche de livres sort 3x plus chargee qu'une rose
des vents). On ne negocie pas avec le prompt : on impose la palette et l'exposition apres
coup. Meme graine -> meme image ; le post-traitement est purement deterministe.
"""
import argparse
import os
import sys
import urllib.parse
import urllib.request

from PIL import Image, ImageChops, ImageOps

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DEFAULT = os.path.join(ROOT, "assets", "nav")

STYLE = (
    "seamless allover repeating pattern, tileable, thin delicate gold line art on pure black "
    "background, luxury minimal engraving style, many small evenly distributed motifs filling "
    "the frame edge to edge, no central subject, no text, no letters, no watermark, flat, "
    "high contrast, dark"
)

# (fichier, motif, graine) — la graine fige la generation.
TILES = [
    ("bg_cours", "open books and graduation caps and diplomas", 101),
    ("bg_podcasts", "studio microphones and headphones and sound waveforms", 202),
    ("bg_coaching", "compass roses and chess knights and rising arrows", 303),
    ("bg_communaute", "network graph of connected nodes and small people silhouettes", 404),
    ("bg_boutique", "cut diamonds and gemstones and shopping bags", 505),
    ("bg_blog", "quill pens and ink bottles and folded newspapers", 606),
    ("bg_ressources", "document files and folders and checklists and toolbox", 707),
    ("bg_evenements", "calendar grids and event tickets and pocket watches", 808),
]

W, H = 512, 448          # ~ ratio de la tuile (152/140), le cover recadre a peine
GAMMA = 1.9              # ecrase les gris moyens : ne restent que les traits nets
TARGET_MEAN = 46.0       # luminance moyenne visee -> les 8 tuiles ont la meme presence
RAMP_START = 0.28        # ou le bas commence a s'eteindre (fraction de hauteur)
RAMP_FLOOR = 0.06        # ce qu'il reste du motif tout en bas, sous le texte
BLACK = (5, 6, 9)        # lib/design.ts palette.bg
GOLD = (196, 150, 58)    # lib/design.ts palette.brand

GAMMA_CURVE = [round(255 * (i / 255) ** GAMMA) for i in range(256)]


def smoothstep(t):
    t = min(1.0, max(0.0, t))
    return t * t * (3 - 2 * t)


def generate(motif, seed):
    prompt = urllib.parse.quote(f"{motif}, {STYLE}", safe="")
    url = (f"https://image.pollinations.ai/prompt/{prompt}"
           f"?width={W}&height={H}&model=flux&nologo=true&seed={seed}")
    with urllib.request.urlopen(url, timeout=240) as r:
        return r.read()


def goldify(raw_path):
    im = Image.open(raw_path).convert("L").point(GAMMA_CURVE)

    px = im.tobytes()
    mean = sum(px) / len(px)
    gain = TARGET_MEAN / mean if mean > 1 else 1.0
    im = im.point(lambda v, g=gain: min(255, round(v * g)))

    w, h = im.size
    ramp = Image.new("L", (1, h))
    ramp.putdata([
        round(255 * (1 - (1 - RAMP_FLOOR) * smoothstep((y / (h - 1) - RAMP_START) / (1 - RAMP_START))))
        for y in range(h)
    ])
    im = ImageChops.multiply(im, ramp.resize((w, h), Image.NEAREST))

    return ImageOps.colorize(im, black=BLACK, white=GOLD), gain


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=OUT_DEFAULT)
    ap.add_argument("--only", help="ne refaire qu'une tuile (ex. bg_cours)")
    args = ap.parse_args()

    out = args.out
    raw_dir = os.path.join(out, ".raw")
    os.makedirs(raw_dir, exist_ok=True)

    for name, motif, seed in TILES:
        if args.only and name != args.only:
            continue
        raw = os.path.join(raw_dir, f"{name}.jpg")
        if not os.path.exists(raw):
            try:
                with open(raw, "wb") as f:
                    f.write(generate(motif, seed))
            except Exception as exc:               # reseau indispo : on garde l'asset existant
                print(f"!! {name} : generation impossible ({exc}) — asset inchange")
                continue
        img, gain = goldify(raw)
        dst = os.path.join(out, f"{name}.jpg")
        img.save(dst, "JPEG", quality=82, optimize=True)
        print(f"ok {name:15} {os.path.getsize(dst):>7} o   auto-exposition x{gain:4.2f}")

    print("\nfonds ecrits dans", out)
    print("(.raw/ = generations brutes, mises en cache ; supprimer pour regenerer)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
