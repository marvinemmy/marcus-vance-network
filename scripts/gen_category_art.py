#!/usr/bin/env python3
"""Génère les tuiles de fond or/noir des vignettes (assets/cats/) via Pollinations.

Portage Windows de gen-category-art.sh (mêmes prompts, mêmes seeds → mêmes images).
Le .sh dépend de bash/curl/od ; ce script ne dépend que de la stdlib.

Pourquoi build-time et pas runtime : une génération à froid coûte ~45 s. Avec 1456 cours,
appeler Pollinations depuis l'app rendrait la liste inutilisable. On fige un banc de tuiles
déterministes, embarqué dans l'APK. L'unicité par item vient du sigil SVG (lib/thumbnail.ts).

⚠️ categoryArt.ts fait des require() STATIQUES des 27 tuiles : une tuile manquante n'est pas
un repli silencieux, c'est un échec de bundling Metro. Ce script doit produire les 27.

Usage : python scripts/gen_category_art.py [--force]
Idempotent : une tuile déjà présente et valide n'est pas régénérée.
"""
from __future__ import annotations

import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

from tile_check import tile_is_brand

OUT = Path(__file__).resolve().parent.parent / "assets" / "cats"

BASE = (
    "luxury abstract emblem, {theme}, metallic gold foil on deep black background, "
    "minimal geometric, premium luxury branding, centered symmetrical composition, "
    "dark matte backdrop, no text, no letters, no words, no people, no faces"
)

# (catégorie, variante, seed, thème) — identiques au script bash d'origine.
SPECS = [
    ("marketing", "b", 101, "radiating signal waves and a rising growth arrow"),
    ("marketing", "c", 102, "a stylised megaphone silhouette made of faceted planes"),
    ("business", "b", 201, "a skyline of angular monoliths"),
    ("business", "c", 202, "interlocking geometric pillars and arches"),
    ("finance", "b", 301, "a stack of coins and an ascending bar chart"),
    ("finance", "c", 302, "a faceted ingot and concentric value rings"),
    ("mindset", "b", 401, "a labyrinth of concentric maze rings"),
    ("mindset", "c", 402, "a geometric lotus of overlapping petals"),
    ("sales", "b", 501, "a target with concentric rings and an arrow"),
    ("sales", "c", 502, "two interlocking rings forming a deal seal"),
    ("content", "b", 601, "layered overlapping pages fanned out"),
    ("content", "c", 602, "a faceted quill nib over parallel rules"),
    ("leadership", "b", 701, "a geometric crown of sharp facets"),
    ("leadership", "c", 702, "a summit peak with ascending terraces"),
    # seed 811 (et non 801) : 801 rendait l'emblème sur un fond bleu-ardoise — voir fetch_tile.
    ("branding", "b", 811, "a hexagonal monogram frame and prism"),
    ("branding", "c", 802, "a wax seal stamp with radiating facets"),
    ("default", "b", 901, "an octagonal seal inside a laurel wreath"),
    ("default", "c", 902, "a compass rose of thin gold rays"),
]


def is_valid_jpeg(p: Path) -> bool:
    """Magic bytes FF D8 FF + taille plausible (une page d'erreur HTML ne passe pas)."""
    try:
        if p.stat().st_size <= 3000:
            return False
        with p.open("rb") as fh:
            return fh.read(3) == b"\xff\xd8\xff"
    except OSError:
        return False


# Sans User-Agent navigateur, Pollinations répond 403. Avec, le tier anonyme est limité en
# débit : trop de requêtes rapprochées → 429. D'où l'espacement et le backoff ci-dessous.
UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
)
SPACING_SEC = 20  # pause entre deux images générées
BACKOFF_SEC = (30, 75, 150)  # attente après le n-ième échec
SEED_TRIES = 4   # seeds essayés avant d'abandonner une tuile
SEED_STEP = 10   # seed de repli = seed + n*10 (reste déterministe et reproductible)


def url_for(seed: int, theme: str) -> str:
    prompt = BASE.format(theme=theme)
    return (
        "https://image.pollinations.ai/prompt/"
        + urllib.parse.quote(prompt, safe="")
        + f"?width=512&height=288&seed={seed}&nologo=true&model=flux"
    )


def fetch_tile(dest: Path, seed: int, theme: str) -> bool:
    """Télécharge une tuile, en changeant de seed tant qu'elle n'est pas or/noir.

    Un JPEG valide ne suffit pas : le modèle rend parfois l'emblème doré sur un fond
    bleu-ardoise (mesuré sur `cat_branding_b`, seed 801 → 35% de pixels bleus). C'est
    exactement le « bleu générique » qu'on corrige — on le rejette à la source.
    """
    tmp = dest.with_suffix(".jpg.tmp")
    for offset in range(SEED_TRIES):
        trial = seed + offset * SEED_STEP
        for attempt, backoff in enumerate(BACKOFF_SEC, start=1):
            try:
                req = urllib.request.Request(url_for(trial, theme), headers={"User-Agent": UA})
                with urllib.request.urlopen(req, timeout=180) as r:
                    tmp.write_bytes(r.read())
                if not is_valid_jpeg(tmp):
                    print(f"  invalide (attempt {attempt}) {dest.name}", flush=True)
                else:
                    ok, why, _st = tile_is_brand(tmp)
                    if ok:
                        tmp.replace(dest)
                        if offset:
                            print(f"  seed {seed} hors-marque -> retenu seed {trial}", flush=True)
                        return True
                    print(f"  hors-marque (seed {trial}) {dest.name}: {why}", flush=True)
                    break  # seed fautif : inutile de le retélécharger, on en change
            except Exception as exc:  # réseau, 403/429, timeout
                print(f"  retry {attempt} {dest.name}: {exc}", flush=True)
            if attempt < len(BACKOFF_SEC):
                time.sleep(backoff)
        if offset < SEED_TRIES - 1:
            time.sleep(SPACING_SEC)
    tmp.unlink(missing_ok=True)
    return False


def main() -> int:
    force = "--force" in sys.argv[1:]
    OUT.mkdir(parents=True, exist_ok=True)
    made = kept = fail = 0
    failed: list[str] = []

    for cat, var, seed, theme in SPECS:
        dest = OUT / f"cat_{cat}_{var}.jpg"
        # On ne conserve une tuile existante que si elle est JPEG valide ET or/noir : une tuile
        # au fond bleu doit être régénérée sans qu'on ait à passer --force.
        if not force and is_valid_jpeg(dest) and tile_is_brand(dest)[0]:
            print(f"keep  {dest.name}", flush=True)
            kept += 1
            continue

        if fetch_tile(dest, seed, theme):
            print(f"ok    {dest.name} ({dest.stat().st_size} o)", flush=True)
            made += 1
        else:
            print(f"FAIL  {dest.name}", flush=True)
            failed.append(dest.name)
            fail += 1
        time.sleep(SPACING_SEC)

    print(f"--- genere={made} conserve={kept} echec={fail}", flush=True)
    if failed:
        print("manquantes: " + " ".join(failed), flush=True)
    return 1 if fail else 0


if __name__ == "__main__":
    raise SystemExit(main())
