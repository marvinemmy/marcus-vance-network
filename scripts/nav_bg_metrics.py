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
# ATTENTION : ce sont des fractions de la TUILE AFFICHEE, pas du fichier. Voir RATIOS_TUILE.
BANDE_MOTIF = (0.00, 0.60)   # doit etre VISIBLE
BANDE_TEXTE = (0.75, 1.00)   # doit rester SOMBRE (le texte clair passe dessus)

# `resizeMode="cover"` : l'image ne s'affiche JAMAIS en entier. Elle est mise a l'echelle pour
# remplir la tuile, puis recadree au centre. Mesurer le fichier entier, c'est donc mesurer des
# pixels que l'oeil ne voit pas — et, pire, RATER ceux qu'il voit : l'extinction du bas (celle
# qui protege le texte) est cuite dans le bas du FICHIER, or c'est precisement la zone que le
# recadrage supprime. A ratio 1.70, seuls les 67 % centraux de la hauteur restent a l'ecran :
# la bande « texte » 0.75-1.00 du fichier n'est tout simplement pas affichee.
#
# La hauteur exacte de la tuile n'est pas connaissable ici : `quickCard` fait `width: '47.5%'`
# et sa hauteur suit son CONTENU (icone + titre + sous-titre, `minHeight: 96`), donc elle depend
# de la largeur d'ecran, de la densite et de la langue (un sous-titre qui passe sur deux lignes
# allonge la tuile). Plutot que de faire semblant de connaitre une geometrie qu'on ne mesure pas,
# on balaie l'INTERVALLE plausible et on retient le PIRE cas. Un reglage qui tient sur tout
# l'intervalle tient sur l'appareil, quelle que soit sa taille — c'est une garantie plus forte
# qu'une mesure sur une geometrie unique et supposee.
#   borne basse 1.05 : tuile haute (sous-titre sur deux lignes, petit ecran)
#   borne haute 1.75 : tuile au plancher `minHeight: 96` sur un ecran large (~168 dp / 96 dp)
RATIOS_TUILE = (1.05, 1.25, 1.45, 1.75)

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


def recadrer_cover(im, ratio):
    """Applique le recadrage de `resizeMode="cover"` pour une tuile de rapport `ratio` (l/h).

    L'image remplit la tuile en conservant ses proportions, le surplus est rogne au CENTRE.
    Rendre les pixels reellement affiches, et eux seuls.
    """
    if not ratio:
        return im
    w, h = im.size
    if ratio > w / h:          # tuile plus large que l'image : on cale sur la largeur, on rogne en haut/bas
        garde = w / ratio
        y0 = (h - garde) / 2
        return im.crop((0, int(round(y0)), w, int(round(y0 + garde))))
    garde = h * ratio          # tuile plus haute : on cale sur la hauteur, on rogne a gauche/droite
    x0 = (w - garde) / 2
    return im.crop((int(round(x0)), 0, int(round(x0 + garde)), h))


def composer(chemin, style, ratio=None):
    """Rend l'image comme l'ecran le fera, et renvoie la luminance de chaque pixel.

    `ratio` = rapport largeur/hauteur de la tuile affichee. Fourni, l'image est d'abord
    recadree comme `resizeMode="cover"` le fera : on ne mesure alors que le visible.
    """
    im = recadrer_cover(Image.open(chemin).convert("RGB"), ratio)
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
        # Pire cas sur l'intervalle de geometries plausibles : le motif est juge sur le ratio
        # qui l'eteint le plus, le texte sur celui qui l'eclaircit le plus. Ce ne sont pas
        # forcement les memes — c'est bien pour ca qu'on prend le pire de CHAQUE critere.
        moy_motif = pic = None
        moy_texte = None
        pires = {}
        for ratio in RATIOS_TUILE:
            lignes, _w, h = composer(chemin, style, ratio)
            motif = _bande(lignes, h, BANDE_MOTIF)
            texte = _bande(lignes, h, BANDE_TEXTE)
            motif_tri = sorted(motif)
            # Pic = 99e centile, pas le maximum : un unique pixel de compression JPEG ne prouve
            # rien, alors qu'un centieme de la bande, c'est un trait qu'on voit.
            r_pic = motif_tri[int(0.99 * (len(motif_tri) - 1))]
            r_moy_motif = sum(motif) / len(motif)
            r_moy_texte = sum(texte) / len(texte)
            if moy_motif is None or r_moy_motif < moy_motif:
                moy_motif, pires["moyenne_motif"] = r_moy_motif, ratio
            if pic is None or r_pic < pic:
                pic, pires["pic_motif"] = r_pic, ratio
            if moy_texte is None or r_moy_texte > moy_texte:
                moy_texte, pires["moyenne_texte"] = r_moy_texte, ratio

        defauts = []
        if moy_motif < MIN_MOYENNE_MOTIF:
            defauts.append("motif eteint (moyenne %.1f < %.1f, tuile de rapport %.2f) — lit noir uni"
                           % (moy_motif, MIN_MOYENNE_MOTIF, pires["moyenne_motif"]))
        if pic < MIN_PIC_MOTIF:
            defauts.append("aucun trait ne ressort (pic %.1f < %.1f, tuile de rapport %.2f)"
                           % (pic, MIN_PIC_MOTIF, pires["pic_motif"]))
        if moy_texte > MAX_MOYENNE_TEXTE:
            defauts.append("zone de texte trop claire (moyenne %.1f > %.1f, tuile de rapport %.2f) "
                           "— le titre s'y noie"
                           % (moy_texte, MAX_MOYENNE_TEXTE, pires["moyenne_texte"]))

        resultats.append({"tuile": cle, "moyenne_motif": round(moy_motif, 1),
                          "pic_motif": round(pic, 1), "moyenne_texte": round(moy_texte, 1),
                          "pires_ratios": pires, "defauts": defauts})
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
                          "ratios_tuile": list(RATIOS_TUILE),
                          "tuiles": resultats}, ensure_ascii=False, indent=2))
    else:
        print("composition : opacity %.2f, scrim alpha %.2f sur carte rgb%s"
              % (style["opacity"], style["scrim_a"], style["carte"]))
        print("recadrage cover, pire cas sur les rapports de tuile : %s"
              % ", ".join("%.2f" % r for r in RATIOS_TUILE))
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
