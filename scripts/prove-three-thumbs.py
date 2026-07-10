"""PREUVE PAR CAPTURE : trois items de PROD, trois vignettes différentes.

La demande est littérale — « vérifie par capture que 3 items ont 3 vignettes différentes » —
et elle mérite une preuve qu'un humain peut REGARDER, pas seulement un exit code. Ce script :

  1. prend 3 items RÉELS du catalogue de production (2 cours + 1 série podcast — les deux
     surfaces qui portent des vignettes, avec des `seedKey` de formes différentes : slug pour
     un cours, titre de série pour un podcast) ;
  2. rend leurs scènes via `render-thumbnails.mjs` — le miroir exact de `SceneSvg` ;
  3. les rasterise avec Chrome, à l'échelle 1:1, comme `check-thumb-pixels.py` ;
  4. MESURE les trois distances deux à deux et exige qu'aucune ne tombe sous le plafond
     « doublon » calibré sur les jumeaux (cf. `calibrate`) ;
  5. écrit `proof-three-thumbs.png` : les trois vignettes empilées, légendées, regardables.

Un test qui ne peut pas échouer ne prouve rien : ce script rejoue aussi un CONTRÔLE NÉGATIF —
la même vignette dupliquée doit, elle, être signalée. Si le contrôle négatif passe, la mesure
ne mord plus et le script échoue, même si les trois vraies vignettes sont distinctes.

Usage :
    python scripts/prove-three-thumbs.py [--out proof-three-thumbs.png]

Codes de sortie : 0 = trois vignettes distinctes ET la mesure mord ; 1 = sinon.
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

ROOT = Path(__file__).resolve().parent.parent
W, H = 340, 110

# Trois items réels, figés ici pour que la preuve soit REPRODUCTIBLE : un test dont l'entrée
# change à chaque exécution de l'API ne prouve pas deux fois la même chose.
ITEMS = [
    {"seedKey": "12-non-negotiable-boundaries-for-high-performers",
     "label": "12 Non Negotiable Boundaries for High Performers",
     "category": "Marketing & Business", "kind": "course"},
    {"seedKey": "13-psychological-triggers-for-deal-closing-case-studies",
     "label": "13 Psychological Triggers for Deal Closing Case Studies",
     "category": "Marketing & Business", "kind": "course"},
    {"seedKey": "Answer Engine Authority",
     "label": "Answer Engine Authority",
     "category": "Content", "kind": "podcast"},
]


def load_checker():
    """Réutilise les mesures du vérificateur pixel — une seule définition de « doublon »."""
    spec = importlib.util.spec_from_file_location("cp", ROOT / "scripts" / "check-thumb-pixels.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def render(items: list[dict], out: Path) -> list[Path]:
    out.mkdir(parents=True, exist_ok=True)
    src = out / "items-in.json"
    src.write_text(json.dumps(items, ensure_ascii=False), encoding="utf-8")
    subprocess.run(
        ["node", str(ROOT / "scripts" / "render-thumbnails.mjs"),
         "--items", str(src), "--out", str(out), "--w", str(W), "--h", str(H)],
        cwd=ROOT, check=True, capture_output=True,
    )
    return sorted(out.glob("thumb-*.svg"))


def contact_sheet(frames: list[Image.Image], labels: list[str], dists: list[str], out: Path) -> None:
    """La planche regardable : trois vignettes, leur légende, et les distances mesurées."""
    pad, cap = 14, 26
    sheet = Image.new("RGB", (W + 2 * pad, len(frames) * (H + cap) + pad + 44), (5, 6, 9))
    d = ImageDraw.Draw(sheet)
    y = pad
    for im, lab in zip(frames, labels):
        sheet.paste(im, (pad, y))
        d.text((pad, y + H + 6), lab[:52], fill=(242, 206, 144))
        y += H + cap
    d.text((pad, y + 4), "distances mesurees (plancher doublon depasse) :", fill=(196, 150, 58))
    for k, line in enumerate(dists):
        d.text((pad, y + 18 + k * 12), line, fill=(139, 106, 40))
    sheet.save(out)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="proof-three-thumbs.png")
    args = ap.parse_args()

    cp = load_checker()
    chrome = cp.find_chrome()
    work = Path(tempfile.mkdtemp(prefix="mvn-proof3-"))

    # ── Les trois vraies vignettes ────────────────────────────────────────────
    svgs = render(ITEMS, work / "real")
    if len(svgs) != 3:
        print(f"FAIL {len(svgs)} SVG rendus, 3 attendus")
        return 1
    frames = cp.rasterize(chrome, svgs, W, H, work)
    sigs = [cp.thumb16(f) for f in frames]

    # Le plafond « doublon » : ce que la MÊME image score contre elle-même.
    ceiling = cp.calibrate(frames, sigs)
    print(f"plafond doublon (calibre sur jumeaux) : {ceiling:.2f}")

    fails: list[str] = []

    # Empreinte exacte, d'abord : deux vignettes bit-à-bit identiques.
    prints = [cp.fingerprint(f) for f in frames]
    if len(set(prints)) != 3:
        fails.append("DOUBLON EXACT : deux vignettes sont identiques au bit pres")

    lines = []
    for i in range(3):
        for j in range(i + 1, 3):
            dist = cp.distance(sigs[i], sigs[j])
            verdict = "OK" if dist > ceiling else "DOUBLON"
            lines.append(f"  #{i+1} vs #{j+1} : delta={dist:.2f}  ({verdict})")
            print(f"#{i+1} vs #{j+1} : delta={dist:.2f}  seuil>{ceiling:.2f}  {verdict}")
            if dist <= ceiling:
                fails.append(f"QUASI-DOUBLON : «{ITEMS[i]['label']}» ≈ «{ITEMS[j]['label']}» (d={dist:.2f})")

    # Or/noir strict sur les trois — la marque, pas seulement l'unicite.
    for i, f in enumerate(frames):
        bad, worst = cp.off_brand(f)
        if bad:
            fails.append(f"HORS-MARQUE : «{ITEMS[i]['label']}» — {bad} px, ex. rgb{worst}")
    if not any(f.startswith("HORS-MARQUE") for f in fails):
        print(f"or/noir strict : {3 * W * H:,} pixels, aucun hors bande")

    # ── Contrôle négatif : la mesure mord-elle encore ? ───────────────────────
    # Sans lui, « 3 vignettes distinctes » peut vouloir dire « le test est cassé ».
    dup_items = [ITEMS[0], {**ITEMS[0], "label": "Clone deguise"}]
    dup_svgs = render(dup_items, work / "dup")
    dup_raster = work / "dupras"
    dup_raster.mkdir(parents=True, exist_ok=True)
    dup_frames = cp.rasterize(chrome, dup_svgs, W, H, dup_raster)
    dup_sigs = [cp.thumb16(f) for f in dup_frames]
    dup_ceiling = cp.calibrate(dup_frames, dup_sigs)
    dup_dist = cp.distance(dup_sigs[0], dup_sigs[1])
    if dup_dist > dup_ceiling:
        fails.append(f"MESURE EMOUSSEE : un clone score {dup_dist:.2f} > plafond {dup_ceiling:.2f} "
                     "— le test ne detecte plus les doublons")
    else:
        print(f"controle negatif : un clone score {dup_dist:.2f} <= {dup_ceiling:.2f} → detecte")

    # ── L'artefact regardable ────────────────────────────────────────────────
    out = Path(args.out)
    contact_sheet(frames, [f"#{i+1} [{it['kind']}] {it['label']}" for i, it in enumerate(ITEMS)],
                  lines, out)
    print(f"capture : {out.resolve()}")

    if fails:
        print(f"\n--- {len(fails)} DEFAUT(S)")
        for f in fails:
            print(f"  {f}")
        return 1

    print("\n--- PREUVE : 3 items -> 3 vignettes DIFFERENTES, or/noir, mesure active")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
