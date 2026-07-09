"""Détecte les clés de traduction déclarées deux fois dans un même bloc de langue.

TypeScript garde la DERNIÈRE occurrence : une clé dupliquée avec deux valeurs
différentes est une traduction silencieusement perdue. `tsc` la signale (TS1117)
mais le bundle Metro, lui, passe sans broncher.

Lancement :  python scripts/check_i18n_duplicates.py
Sortie 1 si des valeurs divergentes existent (traduction réellement écrasée).
"""
import re
import sys

# Les traductions contiennent de l'arabe, du japonais, du russe… : la console Windows
# est en cp1252 par défaut et lèverait UnicodeEncodeError à l'affichage.
sys.stdout.reconfigure(encoding="utf-8", errors="replace")

SRC = "lib/i18n.ts"
BLOCK = re.compile(r"^const (\w{2}): T = \{$(.*?)^\}$", re.S | re.M)
PAIR = re.compile(r"(\w+):\s*'((?:[^'\\]|\\.)*)'")


def main() -> int:
    src = open(SRC, encoding="utf-8").read()
    blocks = BLOCK.findall(src)
    dupes = 0
    divergent = []
    for lang, body in blocks:
        seen: dict[str, str] = {}
        for key, value in PAIR.findall(body):
            if key in seen:
                dupes += 1
                if seen[key] != value:
                    divergent.append((lang, key, seen[key], value))
            seen[key] = value

    print(f"blocs de langue analyses : {len(blocks)}")
    print(f"cles dupliquees          : {dupes}")
    print(f"dont valeurs DIVERGENTES : {len(divergent)}")
    for lang, key, first, last in divergent[:20]:
        print(f"   [{lang}] {key}: {first!r} ecrase par {last!r}")
    return 1 if divergent else 0


if __name__ == "__main__":
    sys.exit(main())
