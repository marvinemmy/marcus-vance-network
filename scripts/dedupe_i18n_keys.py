"""dedupe_i18n_keys.py — supprime les clés déclarées DEUX FOIS dans un bloc de `lib/i18n.ts`.

Une clé dupliquée dans un objet littéral ne casse rien : la dernière écrase la première, en
silence. C'est le problème.

Deux réparations ont été menées avec ce script :
  1. Sept clés de navigation (`navHome`, `navPodcasts`, `navCourses`, `navProfile`, `navBlog`,
     `navResources`, `creditsLabel`) définies deux fois dans chacune des treize langues.
  2. Le bloc de gamification (`courseCompleted`, `dcSubtitle`, `dcLesson`, `dcQuiz`,
     `premiumCtaTitle`, `premiumCtaSub`, … ~13 clés) recollé une seconde fois dans le SEUL bloc
     `fr`, avec cinq valeurs DIVERGENTES : trois registres y coexistaient (tutoiement « Termine
     une leçon » / infinitif « Terminer une leçon » / vouvoiement « Passez Premium »). La dernière
     définition gagnait → le texte affiché était un accident. On tranche le TUTOIEMENT (LMS
     gamifié, registre Duolingo) via `OVERRIDES`.

Politique : on garde la PREMIÈRE occurrence de chaque clé dans un bloc et on jette les suivantes,
puis on force les valeurs de `OVERRIDES`. Le script est IDEMPOTENT : relancé sur un fichier déjà
propre, il ne retire rien et n'écrit que les overrides (déjà en place → no-op).

    python scripts/dedupe_i18n_keys.py

`scripts/test-i18n-duplicates.mjs` (dans `test-all.mjs`) empêche la régression ; celui-ci a fait
la réparation.
"""
import re

PATH = 'lib/i18n.ts'

# (lang, clé) -> valeur imposée. On tranche le tutoiement là où les occurrences divergeaient
# et où la valeur gardée (la 1re) n'était pas déjà au tutoiement.
OVERRIDES = {
    ('fr', 'premiumCtaTitle'): 'Passe Premium',   # 1re='Passer' (infinitif), 2e='Passez' (vouv.)
}


def language_blocks(src):
    """Rend [(lang, start, end)] pour chaque `const <lang>: T = { … }` (bornes du corps)."""
    out = []
    for m in re.finditer(r'^const (\w{2,}): T = \{', src, re.M):
        depth, i = 1, m.end()
        while depth and i < len(src):
            c = src[i]
            if c in "'\"`":
                q = c
                i += 1
                while i < len(src):
                    if src[i] == '\\':
                        i += 2
                        continue
                    if src[i] == q:
                        i += 1
                        break
                    i += 1
                continue
            if c == '{':
                depth += 1
            elif c == '}':
                depth -= 1
            i += 1
        out.append((m.group(1), m.end(), i - 1))
    return out


def top_level_keys(body):
    """[(clé, start, end_of_pair)] au premier niveau — end inclut la virgule/espaces qui suivent."""
    keys = []
    n, i, depth = len(body), 0, 0
    while i < n:
        c = body[i]
        if c == '/' and i + 1 < n and body[i + 1] == '/':
            i += 2
            while i < n and body[i] != '\n':
                i += 1
            continue
        if c == '/' and i + 1 < n and body[i + 1] == '*':
            i += 2
            while i < n and not (body[i] == '*' and i + 1 < n and body[i + 1] == '/'):
                i += 1
            i += 2
            continue
        if c in "'\"`":
            q = c
            i += 1
            while i < n:
                if body[i] == '\\':
                    i += 2
                    continue
                if body[i] == q:
                    i += 1
                    break
                i += 1
            continue
        if c in '{[(':
            depth += 1
            i += 1
            continue
        if c in '}])':
            depth -= 1
            i += 1
            continue
        if depth == 0 and (c.isalpha() or c == '_' or c == '$'):
            j = i
            while j < n and (body[j].isalnum() or body[j] in '_$'):
                j += 1
            k = j
            while k < n and body[k].isspace():
                k += 1
            if k < n and body[k] == ':':
                # avance jusqu'à la fin de la valeur (jusqu'à une virgule top-level ou la fin)
                p = k + 1
                d2 = 0
                while p < n:
                    ch = body[p]
                    if ch in "'\"`":
                        qq = ch
                        p += 1
                        while p < n:
                            if body[p] == '\\':
                                p += 2
                                continue
                            if body[p] == qq:
                                p += 1
                                break
                            p += 1
                        continue
                    if ch in '{[(':
                        d2 += 1
                    elif ch in '}])':
                        d2 -= 1
                    elif ch == ',' and d2 == 0:
                        p += 1
                        break
                    p += 1
                # avale les espaces/retours qui suivent la virgule
                while p < n and body[p] in ' \t':
                    p += 1
                keys.append((body[i:j], i, p))
                i = p
                continue
        i += 1
    return keys


def main():
    src = open(PATH, encoding='utf-8').read()

    # 1) déduplication (garde la 1re occurrence), bloc par bloc, de droite à gauche pour ne pas
    #    invalider les indices pendant qu'on découpe.
    removed = 0
    for lang, start, end in reversed(language_blocks(src)):
        body = src[start:end]
        pairs = top_level_keys(body)
        seen, to_drop = set(), []
        for key, a, b in pairs:
            if key in seen:
                to_drop.append((a, b))
            seen.add(key)
        for a, b in reversed(to_drop):
            body = body[:a] + body[b:]
            removed += 1
        src = src[:start] + body + src[end:]
    print('occurrences dupliquées retirées :', removed)

    # 2) overrides de registre (tutoiement).
    changed = 0
    for (lang, key), value in OVERRIDES.items():
        for m in re.finditer(r'^const %s: T = \{' % re.escape(lang), src, re.M):
            depth, i = 1, m.end()
            while depth and i < len(src):
                if src[i] == '{':
                    depth += 1
                elif src[i] == '}':
                    depth -= 1
                i += 1
            block_end = i
            pat = re.compile(r"(\b%s:\s*)('(?:[^'\\]|\\.)*'|\"(?:[^\"\\]|\\.)*\")" % re.escape(key))
            def repl(mm):
                return mm.group(1) + "'" + value.replace("'", "\\'") + "'"
            new = pat.sub(repl, src[m.start():block_end], count=1)
            if new != src[m.start():block_end]:
                changed += 1
            src = src[:m.start()] + new + src[block_end:]
            break
    print('valeurs forcées (overrides tutoiement) :', changed)

    open(PATH, 'w', encoding='utf-8', newline='').write(src)


if __name__ == '__main__':
    main()
