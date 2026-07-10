"""Preuve PIXEL des vignettes de marque — par capture réelle, pas par signature.

`scripts/test-thumbnail.mjs` vérifie la STRUCTURE de la scène (motif tiré, focale, opacités,
débordement du cadre). Il ne peut pas prouver qu'à l'écran deux vignettes se DISTINGUENT :
deux scènes dont les tirages diffèrent d'une opacité de 0,01 ont des signatures différentes
et, au pixel, sont la même image. Inversement il ne voit pas un dégradé qui vire au bleu.

Ce script ferme l'écart : il RASTERISE les SVG produits par `render-thumbnails.mjs` — les
mêmes couches, dans le même ordre, que `SceneSvg` — via Chrome headless, puis regarde les
pixels. Trois questions, trois réponses mesurées :

  1. UNICITÉ — deux vignettes quelconques du catalogue sont-elles distinctes à l'œil ?
     Empreinte exacte (doublon strict), puis distance perceptuelle sur une réduction 16×16 en
     niveaux de gris, normalisée en dynamique (`thumb16`) : deux images peuvent différer d'un
     pixel et rester indiscernables. Le plafond n'est pas écrit en dur — il se déduit à chaque
     exécution du jumeau de chaque vignette, qui EST un doublon par construction (`twin`,
     `calibrate`). Contrôle négatif : deux items au même `seedKey` DOIVENT faire échouer ce
     script (sortie 1) ; sans ça, la mesure ne mord plus.

  2. OR/NOIR STRICT — aucun pixel hors de la bande dorée. Un dégradé mal composé, un bleu
     hérité, un accent violet : tout ça se voit ici et nulle part ailleurs.

  3. CADRAGE — la vignette est remplie (le motif touche les quatre bords) et ne se réduit pas
     à un timbre-poste au centre d'un rectangle noir.

Rasterisation par lots : une page HTML d'une colonne de cellules `w×h` exactes, capturée en
une fois, puis découpée. Un lancement de Chrome pour 488 vignettes, pas 488 lancements.

Usage :
    python scripts/check-thumb-pixels.py --dir thumb-out [--min-dist 6.0] [--keep]

Codes de sortie : 0 = tout passe, 1 = au moins un défaut (doublon, hors-marque, timbre-poste).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

try:
    from PIL import Image
except ImportError:  # pragma: no cover - dépendance de dev, pas de l'app
    sys.exit("Pillow requis : python -m pip install Pillow")

# Console Windows en cp1252 : les « Δ » et « ≈ » du rapport la font planter. Forcer l'UTF-8
# évite qu'un test qui PASSE se termine sur une UnicodeEncodeError.
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

# Chrome max ~16384 px de haut par capture. Une cellule de 110 px → 140 lignes tiennent.
# On garde de la marge : 100.
BATCH = 100

CHROME_CANDIDATES = [
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
]


def find_chrome() -> str:
    for c in CHROME_CANDIDATES:
        if Path(c).exists():
            return c
    found = shutil.which("chrome") or shutil.which("chromium") or shutil.which("google-chrome")
    if found:
        return found
    sys.exit("Aucun Chrome/Chromium/Edge trouvé — impossible de rasteriser.")


# ── Rasterisation ──────────────────────────────────────────────────────────────


def shoot(chrome: str, html: Path, png: Path, w: int, h: int) -> None:
    """Capture `html` en `png`, à l'échelle 1:1 (aucun HiDPI : on compare des pixels)."""
    cmd = [
        chrome,
        "--headless=new",
        "--disable-gpu",
        "--hide-scrollbars",
        "--force-device-scale-factor=1",
        "--default-background-color=00000000",
        f"--window-size={w},{h}",
        f"--screenshot={png}",
        "--virtual-time-budget=4000",
        html.resolve().as_uri(),
    ]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=180)
    if not png.exists():
        sys.exit(f"Chrome n'a rien écrit.\n{r.stdout}\n{r.stderr}")


def rasterize(chrome: str, svgs: list[Path], w: int, h: int, work: Path) -> list[Image.Image]:
    """Rend chaque SVG dans une cellule `w×h` exacte, empilée sans marge, puis découpe.

    Les SVG sont inclus tels quels (`<svg>` inline) : c'est bien la scène de l'app qu'on
    capture, pas une réinterprétation. `margin:0` + cellules jointives → la ligne `i` occupe
    exactement `y ∈ [i*h, (i+1)*h)`, donc le découpage est exact et sans hypothèse de layout.
    """
    frames: list[Image.Image] = []
    for start in range(0, len(svgs), BATCH):
        chunk = svgs[start : start + BATCH]
        cells = "".join(
            f'<div class="c">{p.read_text(encoding="utf-8")}</div>' for p in chunk
        )
        html = work / f"grid-{start}.html"
        html.write_text(
            "<!doctype html><meta charset='utf-8'>"
            "<style>html,body{margin:0;padding:0;background:#050609}"
            f".c{{width:{w}px;height:{h}px;overflow:hidden;line-height:0}}"
            "svg{display:block}</style>" + cells,
            encoding="utf-8",
        )
        png = work / f"grid-{start}.png"
        shoot(chrome, html, png, w, h * len(chunk))
        sheet = Image.open(png).convert("RGB")
        if sheet.size != (w, h * len(chunk)):
            sys.exit(f"Capture {sheet.size}, attendu {(w, h * len(chunk))} — échelle non 1:1.")
        for i in range(len(chunk)):
            frames.append(sheet.crop((0, i * h, w, (i + 1) * h)).copy())
        sheet.close()
    return frames


# ── Les trois mesures ──────────────────────────────────────────────────────────


def fingerprint(im: Image.Image) -> str:
    return hashlib.sha1(im.tobytes()).hexdigest()


def thumb16(im: Image.Image) -> list[int]:
    """Réduction 16×16 en gris, ÉTIRÉE sur toute la plage : la composition lumineuse.

    Sans l'étirement, la mesure est faussée d'un facteur ~5. Une vignette or/noir n'occupe
    qu'une trentaine de niveaux de gris (fond #050609, traits dorés à faible opacité) : un écart
    moyen de 4 y représente déjà ~12 % de l'amplitude réelle, pas 1,6 % de 255. Un seuil exprimé
    en gris absolus mesure donc surtout la LUMINOSITÉ des tuiles, et déclare « quasi-doublons »
    deux vignettes que l'œil sépare sans hésiter.

    En normalisant chaque vignette sur sa propre dynamique, deux tuiles ne sont proches que si
    leur composition coïncide — et une simple différence de luminosité ne peut plus SAUVER un
    vrai doublon. La mesure ne peut que sur-signaler ; jamais laisser passer.
    """
    px = list(im.convert("L").resize((16, 16), Image.BOX).tobytes())
    lo, hi = min(px), max(px)
    if hi - lo < 4:  # tuile quasi plate : rien à étirer, on la laisse telle quelle
        return px
    return [round((v - lo) * 255 / (hi - lo)) for v in px]


def distance(a: list[int], b: list[int]) -> float:
    return sum(abs(x - y) for x, y in zip(a, b)) / len(a)


def twin(im: Image.Image) -> Image.Image:
    """TÉMOIN POSITIF : la même vignette, décalée d'1 px et éclaircie de 3 %.

    Un seuil écrit en dur se périme en silence — il finit soit par tout accepter, soit par tout
    refuser, et personne ne le sait. Ce jumeau est, par construction, « la même image » : ce que
    la mesure lui attribue EST la définition d'un doublon pour la taille de vignette en cours.
    Les seuils s'en déduisent à chaque exécution. Si un jour la mesure cesse de mordre, elle
    échoue sur son propre témoin.
    """
    w, h = im.size
    shifted = Image.new("RGB", (w, h))
    shifted.paste(im, (1, 0))
    shifted.paste(im.crop((0, 0, 1, h)), (0, 0))  # colonne perdue, recopiée : pas de bande noire
    return shifted.point(lambda v: min(255, round(v * 1.03)))


def calibrate(frames: list[Image.Image], sigs: list[list[int]]) -> float:
    """Plafond « doublon », lu sur les jumeaux plutôt qu'écrit en dur.

    Chaque vignette est comparée à SON jumeau — la même image, donc un doublon par
    construction. Le pire score du catalogue est, par définition, ce qu'un doublon peut scorer
    au maximum : c'est le plafond. Une paire qui reste SOUS ce plafond est aussi proche qu'une
    image l'est d'elle-même. On prend le `max` et non un quantile : un plafond haut rend la
    détection PLUS sensible (on signale ce qui est en dessous), donc `max` est le choix prudent.

    L'ancien seuil en dur (6.0) était SOUS le pire jumeau (11.3 sur les 487 vignettes de prod) :
    un vrai quasi-doublon scorant 11 le franchissait sans bruit. C'est exactement la péremption
    silencieuse que `twin()` existe pour empêcher.

    ⚠️ Pourquoi la composition DÉCIDE SEULE, et pas « composition ET dessin ».
    Un hachage de structure (dhash : 512 signes de gradient) a été mesuré sur ce même catalogue,
    dans l'idée qu'il rattraperait les traits fins que des moyennes 16×16 noient :

        composition (thumb16)   jumeau ≤ 11.3   |   paires réelles ≥ 12.1   → SÉPARE
        structure   (dhash)     jumeau ≤ 90 b   |   paires réelles ≥ 56 b   → NE SÉPARE PAS

    Les intervalles de la structure se CHEVAUCHENT : un jumeau décalé d'1 px diffère de 90 bits
    — plus que deux vignettes franchement distinctes (56 bits) — parce que le signe d'un gradient
    bascule au moindre décalage dans les zones peu contrastées. Une mesure non discriminante
    placée dans un ET ne peut que DÉSARMER celle qui sépare : testé, deux items au même `seedKey`
    (Δ composition = 3.5, très en dessous du plafond) passaient le contrôle parce que le dhash
    refusait de les confirmer. Le dhash a donc été retiré de la décision, mesures à l'appui.
    Ne le ré-ajouter qu'avec des chiffres montrant qu'il sépare.
    """
    return max(distance(sigs[i], thumb16(twin(im))) for i, im in enumerate(frames))


def off_brand(im: Image.Image) -> tuple[int, tuple[int, int, int] | None]:
    """Compte les pixels hors bande or/noir. Renvoie (compte, pire pixel).

    L'or va de #8B6A28 à #F2CE90 : toujours R ≥ V ≥ B. Le noir d'encre #050609 a B > R, mais
    il est quasi nul — on l'exempte sous 24. Tolérance de 6 sur l'ordre des canaux : Chrome
    antialiase et le sous-pixel peut inverser deux canaux d'une unité ou deux.
    """
    # `tobytes()` sur un RGB est packé 3 octets/px sans padding de ligne — même donnée que
    # `getdata()`, sans l'avertissement de dépréciation Pillow 14 qui polluait le rapport.
    data = im.tobytes()
    bad, worst = 0, None
    for k in range(0, len(data), 3):
        r, g, b = data[k], data[k + 1], data[k + 2]
        if max(r, g, b) <= 24:  # encre / ombre : pas de teinte exploitable
            continue
        if r + 6 >= g and g + 6 >= b:  # or : R ≥ V ≥ B
            continue
        bad += 1
        if worst is None:
            worst = (r, g, b)
    return bad, worst


def edge_coverage(im: Image.Image) -> float:
    """Fraction des quatre bords qui porte de l'encre dorée.

    Un motif « timbre-poste » (l'ancien emblème centré dans sa viewBox carrée) laisse les
    bords au noir pur. Une scène qui déborde du cadre les allume. On échantillonne la bande
    de 2 px et on demande qu'un pixel de bord sur dix dépasse le noir.
    """
    w, h = im.size
    px = im.convert("L").load()
    edge = [px[x, y] for x in range(w) for y in (0, 1, h - 2, h - 1)]
    edge += [px[x, y] for y in range(h) for x in (0, 1, w - 2, w - 1)]
    return sum(1 for v in edge if v > 14) / len(edge)


# ── Rapport ────────────────────────────────────────────────────────────────────


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", required=True, help="sortie de render-thumbnails.mjs")
    ap.add_argument("--min-dist", type=float, default=None,
                    help="durcit le plafond de composition (défaut : calibré sur le jumeau)")
    ap.add_argument("--keep", action="store_true", help="conserver les PNG capturés")
    args = ap.parse_args()

    d = Path(args.dir)
    items = json.loads((d / "items.json").read_text(encoding="utf-8"))
    svgs = sorted(d.glob("thumb-*.svg"))
    if len(svgs) != len(items):
        sys.exit(f"{len(svgs)} SVG pour {len(items)} items — lance render-thumbnails.mjs d'abord.")

    first = svgs[0].read_text(encoding="utf-8")
    w = int(first.split('width="', 1)[1].split('"', 1)[0])
    h = int(first.split('height="', 1)[1].split('"', 1)[0])

    chrome = find_chrome()
    work = Path(tempfile.mkdtemp(prefix="mvn-px-")) if not args.keep else d / "raster"
    work.mkdir(parents=True, exist_ok=True)
    print(f"rasterisation de {len(svgs)} vignettes {w}×{h} via {Path(chrome).name}…")

    frames = rasterize(chrome, svgs, w, h, work)

    fails: list[str] = []

    # 1. Unicité — empreinte exacte, puis distance perceptuelle.
    seen: dict[str, int] = {}
    for i, im in enumerate(frames):
        fp = fingerprint(im)
        if fp in seen:
            j = seen[fp]
            fails.append(f"DOUBLON EXACT : «{items[i]['label']}» == «{items[j]['label']}»")
        seen[fp] = i

    sigs = [thumb16(im) for im in frames]

    # Le plafond se DÉDUIT des jumeaux à chaque exécution (cf. `calibrate`). `--min-dist` ne
    # sert plus qu'à le DURCIR à la main ; il ne peut plus l'affaiblir en silence.
    t_comp = calibrate(frames, sigs)
    if args.min_dist is not None:
        t_comp = max(t_comp, args.min_dist)
    print(f"     plafond « doublon » calibré sur jumeau : composition ≤ {t_comp:.2f}")

    worst = (1e9, -1, -1)
    for i in range(len(sigs)):
        for j in range(i + 1, len(sigs)):
            dist = distance(sigs[i], sigs[j])
            if dist < worst[0]:
                worst = (dist, i, j)
            if dist <= t_comp:
                fails.append(
                    f"QUASI-DOUBLON (Δ={dist:.2f} ≤ plafond jumeau {t_comp:.2f}) : "
                    f"«{items[i]['label']}» ≈ «{items[j]['label']}»"
                )
    print(f"ok   {len(frames)} vignettes, aucune identique au pixel"
          if not any(f.startswith("DOUBLON") for f in fails) else "FAIL doublon exact")
    print(f"     paire la plus proche : Δ={worst[0]:.2f} "
          f"(«{items[worst[1]]['label'][:34]}» / «{items[worst[2]]['label'][:34]}»)")
    # La marge est la seule chose qui dit si la mesure MORD encore. On l'imprime toujours :
    # un jour où elle passe sous zéro, le test échoue — mais on l'aura vue fondre avant.
    print(f"     marge : la paire la plus proche est à {worst[0] - t_comp:+.2f} du plafond doublon")

    # 2. Or / noir strict.
    off = [(i, *off_brand(im)) for i, im in enumerate(frames)]
    dirty = [(i, n, px) for i, n, px in off if n > 0]
    if dirty:
        for i, n, px in dirty[:5]:
            fails.append(f"HORS-MARQUE : «{items[i]['label']}» — {n} px, ex. rgb{px}")
    else:
        print(f"ok   {len(frames) * w * h:,} pixels inspectés, tous or ou noir")

    # 3. Cadrage — le motif remplit le cadre.
    cov = [(i, edge_coverage(im)) for i, im in enumerate(frames)]
    stamps = [(i, c) for i, c in cov if c < 0.10]
    if stamps:
        for i, c in stamps[:5]:
            fails.append(f"TIMBRE-POSTE : «{items[i]['label']}» — bords à {c:.1%} d'encre")
    else:
        lo = min(c for _, c in cov)
        print(f"ok   toutes les vignettes remplissent le cadre (bord le plus creux : {lo:.1%})")

    if not args.keep:
        shutil.rmtree(work, ignore_errors=True)

    if fails:
        print(f"\n--- {len(fails)} DÉFAUT(S)")
        for f in fails[:20]:
            print(f"  {f}")
        if len(fails) > 20:
            print(f"  … et {len(fails) - 20} de plus")
        return 1

    print("\n--- PREUVE PIXEL : TOUT PASSE")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
