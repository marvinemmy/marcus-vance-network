# -*- coding: utf-8 -*-
"""Mesure ce que l'oeil voit VRAIMENT sur les tuiles « Acces rapide » de l'accueil.

    python scripts/nav_bg_metrics.py            # tableau + verdict (exit 1 si rouge)
    python scripts/nav_bg_metrics.py --json     # meme chose, lisible par un script

Pourquoi ce fichier existe
--------------------------
Le garde-fou existant (`scripts/test-quick-tiles-layout.mjs`) verifiait que chaque tuile
DECLARE un fond, que le fichier EXISTE sur le disque, et que `opacity >= 0.5`. Les huit
tuiles passaient au vert pendant que l'ecran affichait huit rectangles noirs : personne ne
mesurait le PIXEL FINAL. « Le fichier est la » n'est pas « on le voit ».

Deux causes s'additionnaient, chacune invisible a la relecture :

1. `make-nav-backgrounds.py` normalisait la luminance a TARGET_MEAN *avant* de multiplier
   par la rampe d'extinction du bas. Le fichier ECRIT sortait donc a ~22/255 de moyenne
   pour une cible de 46 — moitie moins que voulu, et nul ne mesurait l'asset livre.
2. Le rendu ecrasait encore ce reste : `opacity 0.62` sous un scrim a `0.30` ne laisse
   passer que 0.62 x 0.70 = 43 % du motif. 22 x 0.43 ~ 10/255, soit du noir sur du noir
   (#050609 = 6/255).

Le commentaire du style disait « contraste titre >= 10.7 » : on avait mesure la LISIBILITE
DU TEXTE (qui pousse a tout assombrir) sans jamais mesurer la VISIBILITE DU MOTIF. Les deux
tirent en sens inverse — il faut donc les mesurer ENSEMBLE, ce que fait ce module.

Modele de composition (celui de React Native, dans l'ordre du JSX) :
    fond_carte  <- palette.bg          (quickCard.backgroundColor)
    image       <- melangee par-dessus avec `quickBg.opacity`
    scrim       <- rgba plat par-dessus avec son alpha
Les constantes sont LUES dans `app/(tabs)/index.tsx` : si le style bouge, la mesure suit.
"""
import argparse
import json
import os
import re
import sys

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HOME = os.path.join(ROOT, "app", "(tabs)", "index.tsx")
DESIGN = os.path.join(ROOT, "lib", "design.ts")

# Bandes de la tuile. Le texte est ancre EN BAS (quickCard.justifyContent: 'flex-end'),
# l'icone et le motif vivent en haut : les deux bandes ont des exigences OPPOSEES.
BANDE_MOTIF = (0.00, 0.60)   # doit etre VISIBLE
BANDE_TEXTE = (0.75, 1.00)   # doit rester SOMBRE (le texte clair passe dessus)

# Seuils, en luminance Rec.709 sur 255, APRES composition.
MIN_MOYENNE_MOTIF = 20.0   # sous ~20 sur un fond a 6, la tuile lit « noir uni »
MIN_PIC_MOTIF = 80.0       # les traits dores doivent ressortir, pas seulement exister
MAX_MOYENNE_TEXTE = 46.0   # au-dela, le blanc du titre commence a se battre avec le fond


def _lum(r, g, b):
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def _hex(code):
    code = code.lstrip("#")
    return tuple(int(code[i:i + 2], 16) for i in (0, 2, 4))


def lire_style():
    """Extrait du CODE les constantes de rendu : la mesure ne doit jamais les supposer."""
    src = open(HOME, encoding="utf-8").read()

    m = re.search(r"quickBg:\s*\{[^}]*opacity:\s*([\d.]+)", src)
    if not m:
        raise SystemExit("quickBg.opacity introuvable dans index.tsx")
    opacity = float(m.group(1))

    m = re.search(r"quickBgScrim:[^}]*rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([\d.]+)\)", src)
    if not m:
        raise SystemExit("quickBgScrim introuvable dans index.tsx")
    scrim = (int(m.group(1)), int(m.group(2)), int(m.group(3)))
    scrim_a = float(m.group(4))

    m = re.search(r"quickCard:\s*\{.*?backgroundColor:\s*palette\.(\w+)", src, re.S)
    jeton = m.group(1) if m else "bg"
    d = open(DESIGN, encoding="utf-8").read()
    mc = re.search(r"\b%s:\s*'(#[0-9A-Fa-f]{6})'" % jeton, d)
    carte = _hex(mc.group(1)) if mc else (5, 6, 9)

    fonds = {}
    bloc = re.search(r"const QUICK_BG = \{(.*?)\n\} as const", src, re.S)
    for cle, rel in re.findall(r"^\s*(\w+):\s*require\('([^']+)'\)", bloc.group(1) if bloc else "", re.M):
        fonds[cle] = os.path.normpath(os.path.join(ROOT, "app", "(tabs)", rel))

    return {"opacity": opacity, "scrim": scrim, "scrim_a": scrim_a, "carte": carte, "fonds": fonds}


def composer(chemin, style):
    """Rend l'image comme l'ecran le fera, et renvoie la luminance de chaque pixel."""
    im = Image.open(chemin).convert("RGB")
    a, (sr, sg, sb), sa = style["opacity"], style["scrim"], style["scrim_a"]
    cr, cg, cb = style["carte"]

    # Constantes de la chaine : image sur carte, puis scrim plat par-dessus.
    k = a * (1 - sa)
    base_r = (cr * (1 - a)) * (1 - sa) + sr * sa
    base_g = (cg * (1 - a)) * (1 - sa) + sg * sa
    base_b = (cb * (1 - a)) * (1 - sa) + sb * sa

    w, h = im.size
    px = im.load()
    lignes = []
    for y in range(h):
        ligne = []
        for x in range(w):
            r, g, b = px[x, y]
            ligne.append(_lum(r * k + base_r, g * k + base_g, b * k + base_b))
        lignes.append(ligne)
    return lignes, w, h


def _bande(lignes, h, bornes):
    y0, y1 = int(bornes[0] * h), max(int(bornes[1] * h), int(bornes[0] * h) + 1)
    return [v for ligne in lignes[y0:y1] for v in ligne]


def mesurer(style=None):
    style = style or lire_style()
    resultats = []
    for cle, chemin in sorted(style["fonds"].items()):
        if not os.path.exists(chemin):
            resultats.append({"tuile": cle, "erreur": "fichier absent", "defauts": ["fichier absent"]})
            continue
        lignes, _w, h = composer(chemin, style)

        motif = _bande(lignes, h, BANDE_MOTIF)
        texte = _bande(lignes, h, BANDE_TEXTE)
        motif_tri = sorted(motif)
        # Pic = 99e centile, pas le maximum : un unique pixel de compression JPEG ne prouve
        # rien, alors qu'un centieme de la bande, c'est un trait qu'on voit.
        pic = motif_tri[int(0.99 * (len(motif_tri) - 1))]
        moy_motif = sum(motif) / len(motif)
        moy_texte = sum(texte) / len(texte)

        defauts = []
        if moy_motif < MIN_MOYENNE_MOTIF:
            defauts.append("motif eteint (moyenne %.1f < %.1f) — la tuile lit noir uni"
                           % (moy_motif, MIN_MOYENNE_MOTIF))
        if pic < MIN_PIC_MOTIF:
            defauts.append("aucun trait ne ressort (pic %.1f < %.1f)" % (pic, MIN_PIC_MOTIF))
        if moy_texte > MAX_MOYENNE_TEXTE:
            defauts.append("zone de texte trop claire (moyenne %.1f > %.1f) — le titre s'y noie"
                           % (moy_texte, MAX_MOYENNE_TEXTE))

        resultats.append({"tuile": cle, "moyenne_motif": round(moy_motif, 1),
                          "pic_motif": round(pic, 1), "moyenne_texte": round(moy_texte, 1),
                          "defauts": defauts})
    return style, resultats


def apercu(style, chemin_png):
    """Rend la grille telle qu'elle s'affiche (tuile recadree `cover`), pour un controle a l'oeil.

    Les chiffres disent « visible » ; une image dit « visible COMMENT ». Les deux valent mieux
    que l'un ou l'autre — surtout pour un defaut rapporte par un audit VISUEL.
    """
    tuile_w, tuile_h, marge = 152, 140, 10
    fonds = sorted(style["fonds"].items())
    cols = 4
    lignes_n = (len(fonds) + cols - 1) // cols
    planche = Image.new("RGB", (cols * (tuile_w + marge) + marge,
                                lignes_n * (tuile_h + marge) + marge), style["carte"])

    for i, (cle, chemin) in enumerate(fonds):
        if not os.path.exists(chemin):
            continue
        im = Image.open(chemin).convert("RGB")
        # `resizeMode="cover"` : on remplit la tuile et on recadre au centre.
        w, h = im.size
        f = max(tuile_w / w, tuile_h / h)
        im = im.resize((max(1, round(w * f)), max(1, round(h * f))), Image.LANCZOS)
        gx, gy = (im.size[0] - tuile_w) // 2, (im.size[1] - tuile_h) // 2
        im = im.crop((gx, gy, gx + tuile_w, gy + tuile_h))

        a, (sr, sg, sb), sa = style["opacity"], style["scrim"], style["scrim_a"]
        carte = Image.new("RGB", im.size, style["carte"])
        im = Image.blend(carte, im, a)
        im = Image.blend(im, Image.new("RGB", im.size, (sr, sg, sb)), sa)

        x = marge + (i % cols) * (tuile_w + marge)
        y = marge + (i // cols) * (tuile_h + marge)
        planche.paste(im, (x, y))

    planche.save(chemin_png, "PNG")
    return chemin_png


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--apercu", help="ecrit une planche PNG des 8 tuiles composees")
    args = ap.parse_args()

    style, resultats = mesurer()
    rouges = [r for r in resultats if r["defauts"]]

    if args.apercu:
        print("apercu ->", apercu(style, args.apercu))

    if args.json:
        print(json.dumps({"style": {k: v for k, v in style.items() if k != "fonds"},
                          "seuils": {"moyenne_motif": MIN_MOYENNE_MOTIF, "pic_motif": MIN_PIC_MOTIF,
                                     "moyenne_texte": MAX_MOYENNE_TEXTE},
                          "tuiles": resultats}, ensure_ascii=False, indent=2))
    else:
        print("composition : opacity %.2f, scrim alpha %.2f sur carte rgb%s"
              % (style["opacity"], style["scrim_a"], style["carte"]))
        print("%-13s %9s %9s %9s" % ("tuile", "motif", "pic", "texte"))
        for r in resultats:
            if "erreur" in r:
                print("%-13s   %s" % (r["tuile"], r["erreur"]))
                continue
            print("%-13s %9.1f %9.1f %9.1f  %s"
                  % (r["tuile"], r["moyenne_motif"], r["pic_motif"], r["moyenne_texte"],
                     "x" if r["defauts"] else "ok"))
        for r in rouges:
            for d in r["defauts"]:
                print("  x %s : %s" % (r["tuile"], d))

    if rouges:
        print("\nx %d/%d tuile(s) illisible(s)." % (len(rouges), len(resultats)), file=sys.stderr)
        return 1
    print("\nok %d tuiles : motif visible ET zone de texte protegee." % len(resultats))
    return 0


if __name__ == "__main__":
    sys.exit(main())
