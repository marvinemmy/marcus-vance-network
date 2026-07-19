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
RAMP_START = 0.28        # ou le bas commence a s'eteindre (fraction de hauteur)
RAMP_FLOOR = 0.06        # ce qu'il reste du motif tout en bas, sous le texte
BLACK = (5, 6, 9)        # lib/design.ts palette.bg
GOLD = (196, 150, 58)    # lib/design.ts palette.brand

# ── Exposition : on vise la BANDE HAUTE, apres la rampe ────────────────────────
# Bug corrige le 19/07 : l'exposition etait calee sur la moyenne de l'image AVANT la rampe
# d'extinction, puis la rampe eteignait le bas. Le fichier ECRIT sortait donc a ~22/255 pour
# une cible de 46 — moitie de ce qu'on croyait livrer, et rien ne mesurait le fichier livre.
# Compose a l'ecran (opacity x scrim), il ne restait ~10/255 sur un fond a 6 : huit tuiles
# noires, que `test-quick-tiles-layout.mjs` declarait vertes (il verifiait que le fichier
# EXISTE, pas qu'on le VOIT). Desormais on normalise EN DERNIER, et sur la bande haute :
# la moyenne globale ne veut rien dire quand un tiers de l'image est volontairement eteint.
TOP_BAND = 0.60          # la part haute de l'image, celle qui porte le motif visible
GAIN_MAX = 3.0           # au-dela, on amplifie le bruit JPEG plus que le dessin

# ⚠️ Cibles exprimees en LUMINANCE Rec.709 DE L'IMAGE DOREE FINALE, pas sur le canal gris.
# Piege mesure le 19/07 : `colorize` envoie L=255 sur l'or (196,150,58), dont la luminance
# ne vaut que 153/255 — soit 0.60. Viser 118 « en gris » ne livrait donc que 71 de luminance
# reelle, et trois tuiles restaient sous la barre alors que le generateur s'annoncait au but.
# La conversion se fait dans `reexposer` : ici on raisonne dans l'unite qu'on VOIT.
TARGET_TOP_MEAN = 33.0   # presence moyenne du motif dans cette bande
TARGET_TOP_P99 = 132.0   # les traits dores doivent RESSORTIR, pas seulement exister
GOLD_LUM = (0.2126 * GOLD[0] + 0.7152 * GOLD[1] + 0.0722 * GOLD[2]) / 255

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


def _eteindre_le_bas(im):
    """Cuit la rampe sombre dans l'asset (faute de LinearGradient cote RN)."""
    w, h = im.size
    ramp = Image.new("L", (1, h))
    ramp.putdata([
        round(255 * (1 - (1 - RAMP_FLOOR) * smoothstep((y / (h - 1) - RAMP_START) / (1 - RAMP_START))))
        for y in range(h)
    ])
    return ImageChops.multiply(im, ramp.resize((w, h), Image.NEAREST))


def reexposer(im):
    """Amene la BANDE HAUTE a l'exposition visee. A appeler EN DERNIER, rampe comprise.

    Deux exigences a satisfaire ensemble, d'ou deux gains dont on garde le plus fort :
      - la moyenne (« il se passe quelque chose sur cette tuile ») ;
      - le 99e centile (« un trait dore ressort »). Un motif tres epars, comme la planche
        de livres, a une moyenne honnete et des traits pourtant invisibles : caler sur la
        seule moyenne le laissait gris-noir.
    Travaille sur le canal GRIS, avant colorize : les cibles, elles, sont exprimees en
    luminance doree finale, d'ou la division par GOLD_LUM plus bas. Pour re-exposer un asset
    DEJA colorise, c'est `reparer` qu'il faut — ce detour-la se paie, voir sa docstring.
    """
    w, h = im.size
    haut = list(im.crop((0, 0, w, max(1, int(TOP_BAND * h)))).getdata())
    moyenne = sum(haut) / len(haut)
    p99 = sorted(haut)[int(0.99 * (len(haut) - 1))]

    # Les cibles sont en luminance doree : on les ramene sur le canal gris qu'on manipule.
    cible_moy, cible_p99 = TARGET_TOP_MEAN / GOLD_LUM, TARGET_TOP_P99 / GOLD_LUM
    gain = max(cible_moy / moyenne if moyenne > 1 else 1.0,
               cible_p99 / p99 if p99 > 1 else 1.0)
    gain = min(gain, GAIN_MAX)
    return im.point(lambda v, g=gain: min(255, round(v * g))), gain


def goldify(raw_path):
    im = Image.open(raw_path).convert("L").point(GAMMA_CURVE)
    im = _eteindre_le_bas(im)
    im, gain = reexposer(im)
    return ImageOps.colorize(im, black=BLACK, white=GOLD), gain


def reparer(path):
    """Re-expose un asset DEJA fabrique, sans reseau (la generation n'est plus rejouable :
    `.raw/` n'est pas versionne et Pollinations ne garantit pas la meme image dans le temps).

    On multiplie les TROIS CANAUX, sans repasser par `convert("L")` + `colorize`. Ce detour
    semblait anodin : il ne l'est pas. `convert("L")` applique Rec.601, qui envoie l'or plein
    (196,150,58) sur 153 — puis `colorize` renvoie ce 153 sur 60 % de l'or. Chaque passe
    assombrissait donc l'image d'un facteur 0.6 que le gain rattrapait aussitot : la
    correction affichait « x1.50 » sur une image DEJA correcte, et se declarait idempotente
    en ne l'etant pas (mesure : deuxieme passe a +0.6 % a +14 % selon la tuile).
    En travaillant sur les canaux, la teinte est preservee telle quelle et le point fixe est
    exact : une image deja exposee ressort avec un gain de 1.00 et un fichier equivalent.
    """
    im = Image.open(path).convert("RGB")
    w, h = im.size
    haut = im.crop((0, 0, w, max(1, int(TOP_BAND * h))))
    lum = [0.2126 * r + 0.7152 * g + 0.0722 * b for r, g, b in haut.getdata()]

    moyenne = sum(lum) / len(lum)
    p99 = sorted(lum)[int(0.99 * (len(lum) - 1))]
    gain = max(TARGET_TOP_MEAN / moyenne if moyenne > 1 else 1.0,
               TARGET_TOP_P99 / p99 if p99 > 1 else 1.0)
    gain = min(gain, GAIN_MAX)

    table = [min(255, round(v * gain)) for v in range(256)] * 3
    return im.point(table), gain


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=OUT_DEFAULT)
    ap.add_argument("--only", help="ne refaire qu'une tuile (ex. bg_cours)")
    ap.add_argument("--repair", action="store_true",
                    help="re-expose les assets existants sans reseau (pas de regeneration)")
    args = ap.parse_args()

    out = args.out
    raw_dir = os.path.join(out, ".raw")
    os.makedirs(raw_dir, exist_ok=True)

    for name, motif, seed in TILES:
        if args.only and name != args.only:
            continue
        dst_existant = os.path.join(out, f"{name}.jpg")
        if args.repair:
            if not os.path.exists(dst_existant):
                print(f"!! {name} : absent, rien a reparer")
                continue
            img, gain = reparer(dst_existant)
            img.save(dst_existant, "JPEG", quality=82, optimize=True)
            print(f"ok {name:15} {os.path.getsize(dst_existant):>7} o   re-exposition x{gain:4.2f}")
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
