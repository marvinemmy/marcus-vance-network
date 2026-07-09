"""dedupe_i18n_keys.py — supprime les clés déclarées DEUX FOIS dans `lib/i18n.ts`.

Une clé dupliquée dans un objet littéral ne casse rien : la dernière écrase la
première, en silence. C'est le problème — sept clés (`navHome`, `navPodcasts`,
`navCourses`, `navProfile`, `navBlog`, `navResources`, `creditsLabel`) étaient
définies deux fois dans chacune des treize langues, et pour quatre d'entre elles
les deux valeurs DIVERGEAIENT : la traduction visible n'était pas celle qu'on
croyait lire dans le fichier (`de.creditsLabel` affichait « Kredite », qui désigne
un prêt bancaire, et non « Credits »).

Script à usage unique, gardé au dépôt : `check_i18n_duplicates.py` empêche la
régression, celui-ci a fait la réparation.
"""
import re

PATH = 'lib/i18n.ts'
LANGS = ['fr', 'en', 'es', 'it', 'pt', 'ru', 'de', 'zh', 'hi', 'ar', 'id', 'ja', 'tr']
DUPS = ['navHome', 'navPodcasts', 'navCourses', 'navProfile', 'navBlog', 'navResources', 'creditsLabel']

# Les quatre cas où les deux valeurs diffèrent : on tranche explicitement.
KEEP = {
    ('ru', 'creditsLabel'): 'кредиты',   # nominatif pluriel, pas le génitif 'кредитов'
    ('ru', 'navBlog'): 'Блог',           # et non 'Blog' resté en anglais
    ('de', 'navHome'): 'Start',          # tient dans l'onglet, contrairement à 'Startseite'
    ('de', 'creditsLabel'): 'Credits',   # 'Kredite' = prêts bancaires : contresens
}

# Une valeur : chaîne simple ou double quote, échappements compris.
VAL = r"""('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")"""


def find_block(src, lang):
    """Bornes du corps de `const <lang>: T = { ... }`."""
    m = re.search(r'^const %s: T = \{' % lang, src, re.M)
    assert m, 'bloc introuvable : %s' % lang
    depth, i = 1, m.end()
    while depth:
        c = src[i]
        if c == '{':
            depth += 1
        elif c == '}':
            depth -= 1
        i += 1
    return m.end(), i - 1


def strip_occurrence(text, match):
    """Retire l'occurrence, plus la virgule/espace qui suit — et la ligne si elle se vide."""
    a, b = match.start(), match.end()
    while b < len(text) and text[b] == ' ':
        b += 1
    line_start = text.rfind('\n', 0, a) + 1
    if text[line_start:a].strip() == '' and (b >= len(text) or text[b] == '\n'):
        a, b = line_start, b + 1
    return text[:a] + text[b:]


def main():
    src = open(PATH, encoding='utf-8').read()

    removed = 0
    for lang in LANGS:
        for key in DUPS:
            while True:
                start, end = find_block(src, lang)
                block = src[start:end]
                pattern = r'\b%s:\s*%s\s*,?' % (key, VAL)
                occ = list(re.finditer(pattern, block))
                if len(occ) < 2:
                    break
                wanted = KEEP.get((lang, key))
                if wanted is None:
                    keep = 0                     # valeurs identiques : la première suffit
                else:
                    keep = next(i for i, o in enumerate(occ) if o.group(1)[1:-1] == wanted)
                drop = occ[1] if keep == 0 else occ[0]
                src = src[:start] + strip_occurrence(block, drop) + src[end:]
                removed += 1
    print('occurrences dupliquées retirées des langues :', removed)

    # Le type T porte les mêmes doublons (`navHome: string` deux fois) : on garde la 1re.
    i = src.index('export type T = {')
    depth, j = 0, i + len('export type T = ')
    while True:
        c = src[j]
        if c == '{':
            depth += 1
        elif c == '}':
            depth -= 1
            if depth == 0:
                break
        j += 1
    tblock, removed_t = src[i:j], 0
    for key in DUPS:
        while True:
            occ = list(re.finditer(r'\b%s\??: string\s*;?' % key, tblock))
            if len(occ) < 2:
                break
            tblock = strip_occurrence(tblock, occ[1])
            removed_t += 1
    src = src[:i] + tblock + src[j:]
    print('déclarations dupliquées retirées du type T :', removed_t)

    open(PATH, 'w', encoding='utf-8', newline='').write(src)


if __name__ == '__main__':
    main()
