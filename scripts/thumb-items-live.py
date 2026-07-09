"""Construit la liste d'items à vignetter à partir du catalogue de PRODUCTION.

Vérifier l'unicité sur des titres inventés ne prouve rien : les vrais catalogues ont des
familles de titres quasi jumeaux (« 12 Non Negotiable Boundaries… » / « 12 Non Negotiable
Rules… ») que des données de test n'ont pas. Ce script tire les vrais cours et les vrais
podcasts des endpoints publics, puis reproduit EXACTEMENT le `seedKey` de chaque écran :

    cours          `app/(tabs)/courses.tsx`        seedKey = slug || id
    série podcast  `app/(tabs)/podcasts.tsx`       seedKey = series_title   (episodes groupés)

La sortie alimente `render-thumbnails.mjs --items`, puis `check-thumb-pixels.py`.

Usage :
    python scripts/thumb-items-live.py --out items.json [--kind courses|podcasts|all]
"""

from __future__ import annotations

import argparse
import json
import sys
import urllib.request

API = "https://api.marcusvance.com/api"

# La console Windows est en cp1252 : un « → » dans un print fait planter le script APRÈS
# qu'il a écrit son fichier — un échec qui ressemble à un succès partiel. On force l'UTF-8.
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")


def get(path: str):
    req = urllib.request.Request(f"{API}{path}", headers={"User-Agent": "mvn-thumb-check"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode("utf-8"))


def unwrap(payload, key: str) -> list:
    return payload[key] if isinstance(payload, dict) and key in payload else payload


def courses() -> list[dict]:
    rows = unwrap(get("/public/courses"), "courses")
    return [
        {
            "seedKey": c.get("slug") or c["id"],
            "label": c.get("title") or "",
            "category": c.get("category"),
            "subcategory": c.get("subcategory"),
            "kind": "course",
        }
        for c in rows
    ]


def podcast_series(snapshot: str | None = None) -> list[dict]:
    """Les cartes de l'onglet Podcasts sont des SÉRIES, pas des épisodes : on regroupe pareil.

    On lit `/podcasts/all` — l'endpoint que l'écran appelle, auth optionnelle — et non
    `/public/podcasts`, qui ne rend que les épisodes à contribution nulle (19 séries sur
    les 107 du catalogue) et laisserait 80 % des vignettes hors du test.

    `snapshot` (ex. `podcasts.json`) fusionne le catalogue complet hors-ligne : la prod n'a
    pas encore tout importé, mais les vignettes doivent déjà tenir sur ce qui arrive.
    """
    rows = unwrap(get("/podcasts/all"), "podcasts")
    if snapshot:
        with open(snapshot, encoding="utf-8-sig") as f:  # BOM en tête du fichier
            rows = rows + unwrap(json.load(f), "podcasts")

    series: dict[str, dict] = {}
    for e in rows:
        title = e.get("series_title") or "Sans titre"
        series.setdefault(title, {
            "seedKey": title,
            "label": title,
            "category": e.get("category"),
            "subcategory": None,
            "kind": "podcast",
        })
    return list(series.values())


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--kind", default="all", choices=["courses", "podcasts", "all"])
    ap.add_argument("--limit", type=int, default=0, help="tronque (0 = tout)")
    ap.add_argument("--snapshot", default="podcasts.json",
                    help="catalogue podcasts hors-ligne à fusionner (\"\" pour ignorer)")
    args = ap.parse_args()

    items: list[dict] = []
    if args.kind in ("courses", "all"):
        items += courses()
    if args.kind in ("podcasts", "all"):
        items += podcast_series(args.snapshot or None)
    if args.limit:
        items = items[: args.limit]

    if not items:
        sys.exit("catalogue vide — l'API a répondu, mais sans contenu")

    seeds = [i["seedKey"] for i in items]
    dup = len(seeds) - len(set(seeds))
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(items, f, ensure_ascii=False, indent=2)

    n_c = sum(1 for i in items if i["kind"] == "course")
    print(f"{len(items)} items → {args.out}  ({n_c} cours, {len(items) - n_c} séries podcast)")
    if dup:
        print(f"⚠ {dup} seedKey en double dans le catalogue : deux items PARTAGERONT leur vignette.")
        return 1
    print("ok   tous les seedKey sont uniques dans le catalogue de prod")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
