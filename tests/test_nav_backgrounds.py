# -*- coding: utf-8 -*-
"""
Preuve du generateur de fonds de tuiles : `scripts/make-nav-backgrounds.py`.

Le defaut que ces tests verrouillent est instructif, parce qu'il etait INVISIBLE a la
relecture et qu'il s'est declare corrige deux fois avant de l'etre :

  `reparer()` re-expose un asset deja fabrique. Sa docstring affirmait « une image deja
  exposee ressort avec un gain ~1 » — idempotence. Elle etait fausse. Le code repassait par
  `convert("L")` puis `colorize`, aller-retour qui SEMBLE neutre et ne l'est pas : Rec.601
  envoie l'or plein (196,150,58) sur 153, et `colorize` renvoie ce 153 sur 60 % de l'or.
  Chaque passe assombrissait donc l'image d'un facteur 0.6 — que le gain rattrapait aussitot.
  Le « x1.50 » affiche n'etait pas une sur-exposition : c'etait la compensation exacte d'une
  perte que le code s'infligeait lui-meme. Mesure : deuxieme passe a +0.6 % a +14.4 % selon
  la tuile, sur une image deja correcte.

Personne ne l'aurait su, parce que rien ne RELISAIT le fichier ecrit. C'est la meme lecon
que les huit tuiles noires : « le fichier est la » n'est pas « on le voit », et « la
docstring dit idempotent » n'est pas « c'est idempotent ».

Ces tests echouent sur la version d'avant le correctif (gain de 2e passe ~1.5) et passent
sur la version corrigee (~1.00). Ils s'appuient sur `nav_bg_metrics` pour la mesure.

Lance : python -m pytest tests/test_nav_backgrounds.py
"""
from __future__ import annotations

import importlib.util
import math
import sys
import tempfile
import unittest
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SCRIPTS = ROOT / "scripts"


def _charger(nom_fichier: str, alias: str):
    """Importe un script au nom NON importable (`make-nav-backgrounds.py` porte des tirets).

    On passe par importlib plutot que par un renommage : le nom du fichier est celui qu'appelle
    la ligne de commande documentee et les commits ; le renommer pour plaire a l'import casserait
    l'outillage sans rien prouver de plus.
    """
    spec = importlib.util.spec_from_file_location(alias, SCRIPTS / nom_fichier)
    assert spec and spec.loader, f"{nom_fichier} introuvable dans {SCRIPTS}"
    mod = importlib.util.module_from_spec(spec)
    sys.modules[alias] = mod
    spec.loader.exec_module(mod)
    return mod


nav = _charger("make-nav-backgrounds.py", "make_nav_backgrounds")


def _luminance(im: Image.Image) -> tuple[float, float]:
    """Luminance Rec.709 moyenne et 99e centile — l'unite dans laquelle le script raisonne."""
    lum = sorted(0.2126 * r + 0.7152 * g + 0.0722 * b
                 for r, g, b in im.convert("RGB").getdata())
    return sum(lum) / len(lum), lum[int(0.99 * (len(lum) - 1))]


def _asset_synthetique(chemin: Path, seed: int = 7) -> None:
    """Un faux asset plausible : motif dore epars sur encre, rampe basse cuite dedans.

    On ne depend d'aucun fichier versionne : le test doit tourner sur une machine nue, et un
    asset reel changerait de valeur a chaque regeneration, rendant le test instable.
    """
    import random
    rng = random.Random(seed)
    w, h = 128, 112
    im = Image.new("RGB", (w, h), nav.BLACK)
    px = im.load()
    for _ in range(900):
        x, y = rng.randrange(w), rng.randrange(h)
        k = rng.uniform(0.25, 1.0)
        px[x, y] = tuple(max(0, min(255, round(c * k))) for c in nav.GOLD)
    return im.save(chemin)


class TestReparerEstIdempotent(unittest.TestCase):
    """Le coeur du correctif : re-exposer une image deja exposee ne doit plus rien changer."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.p1 = Path(self.tmp.name) / "a.png"
        self.p2 = Path(self.tmp.name) / "b.png"
        _asset_synthetique(self.p1)
        self.addCleanup(self.tmp.cleanup)

    def _passer(self, source: Path, dest: Path):
        """Une passe de `reparer` : lit `source`, ecrit `dest`, rend le gain applique."""
        im, gain = nav.reparer(str(source))
        im.save(dest)
        return im, gain

    def _converger(self, max_passes: int = 8):
        """Repasse jusqu'a ce que le gain se pose sur 1, et rend (image, liste des gains).

        Pourquoi la convergence plutot qu'une simple « seconde passe a x1 » : le gain est
        PLAFONNE a GAIN_MAX. Un asset tres sombre ne peut pas atteindre sa cible en une passe
        — la deuxieme rend alors legitimement x1.1, sans que l'idempotence soit en cause.
        Tester la seconde passe seule, c'est mesurer la noirceur de l'echantillon.

        La propriete qui distingue vraiment les deux versions du code est celle-ci : le
        correctif a un POINT FIXE, l'ancien code n'en avait pas. En repassant, l'ancien
        s'assombrissait de 0.6 puis se rattrapait, indefiniment — il restait bloque vers x1.5
        et cette boucle ne se serait JAMAIS posee.
        """
        a, b = self.p1, self.p2
        gains = []
        im = None
        for _ in range(max_passes):
            im, gain = self._passer(a, b)
            gains.append(gain)
            a, b = b, a
            if abs(gain - 1.0) <= 0.01:
                break
        return im, gains

    def test_reparer_a_un_point_fixe(self):
        """Le gain finit par valoir 1.00 — et l'ancien code n'y arrivait jamais."""
        _, gains = self._converger()
        self.assertGreater(gains[0], 1.0, "l'asset de test devrait avoir besoin d'etre re-expose")
        self.assertLessEqual(
            abs(gains[-1] - 1.0), 0.01,
            msg=(f"aucun point fixe apres {len(gains)} passes (gains : "
                 f"{', '.join(f'x{g:.2f}' for g in gains)}). Symptome du detour "
                 "convert('L') + colorize (Rec.601 -> 0.60 x l'or), qui assombrit "
                 "autant que le gain rattrape."),
        )

    def test_une_fois_stabilisee_l_image_ne_derive_plus(self):
        """Au point fixe, repasser ne deplace plus les pixels.

        C'est la derive que personne ne mesurait : +0.6 % a +14.4 % selon la tuile, a chaque
        `--repair`, sur des assets qu'on croyait deja corriges.
        """
        im_stable, _ = self._converger()
        im_stable.save(self.p1)
        im_apres, gain = self._passer(self.p1, self.p2)
        a, b = list(im_stable.getdata()), list(im_apres.getdata())
        ecart = sum(abs(x - y) for pa, pb in zip(a, b) for x, y in zip(pa, pb)) / (len(a) * 3)
        self.assertLess(ecart, 1.0,
                        f"derive moyenne de {ecart:.2f}/255 sur une image deja stable "
                        f"(gain x{gain:.3f})")

    def test_la_teinte_est_preservee(self):
        """`reparer` re-expose ; il ne doit pas repeindre.

        L'ancien chemin reconstruisait la couleur depuis un canal gris : toute nuance qui
        n'etait pas exactement sur la rampe noir->or y etait ramenee de force.
        """
        source = Image.open(self.p1).convert("RGB")
        im, gain = nav.reparer(str(self.p1))
        vifs = [(a, b) for a, b in zip(source.getdata(), im.getdata())
                if sum(a) > 90 and all(c < 250 for c in b)]
        self.assertTrue(vifs, "aucun pixel dore exploitable dans l'asset de test")
        for avant, apres in vifs[:60]:
            for i in range(3):
                self.assertAlmostEqual(
                    apres[i], min(255, avant[i] * gain), delta=2.0,
                    msg=f"canal {i} : {avant} -> {apres} n'est pas un simple gain x{gain:.2f}",
                )


class TestExpositionVisee(unittest.TestCase):
    """`reparer` doit AMENER l'image a la cible, pas seulement ne pas la degrader."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.p = Path(self.tmp.name) / "sombre.png"
        _asset_synthetique(self.p, seed=11)
        self.addCleanup(self.tmp.cleanup)

    def test_la_bande_haute_atteint_la_cible(self):
        """Une des deux cibles doit etre atteinte (le script garde le gain le plus fort des
        deux, moyenne ou 99e centile ; l'autre est alors depassee)."""
        im, gain = nav.reparer(str(self.p))
        w, h = im.size
        haut = im.crop((0, 0, w, max(1, int(nav.TOP_BAND * h))))
        moy, p99 = _luminance(haut)
        self.assertTrue(
            math.isclose(moy, nav.TARGET_TOP_MEAN, rel_tol=0.12) or moy > nav.TARGET_TOP_MEAN
            or math.isclose(p99, nav.TARGET_TOP_P99, rel_tol=0.12) or p99 > nav.TARGET_TOP_P99,
            f"ni la moyenne ({moy:.1f} pour {nav.TARGET_TOP_MEAN}) ni le pic "
            f"({p99:.1f} pour {nav.TARGET_TOP_P99}) n'atteignent leur cible (gain x{gain:.2f})",
        )

    def test_le_gain_reste_plafonne(self):
        """Une image quasi noire ne doit pas etre amplifiee sans limite : au-dela de GAIN_MAX
        on remonte le bruit JPEG plus que le dessin."""
        noir = Path(self.tmp.name) / "noir.png"
        Image.new("RGB", (64, 64), (2, 2, 2)).save(noir)
        _, gain = nav.reparer(str(noir))
        self.assertLessEqual(gain, nav.GAIN_MAX)


class TestConstantesDeCharte(unittest.TestCase):
    """Les cibles sont exprimees en luminance de l'image DOREE, pas du canal gris — c'est ce
    malentendu qui laissait trois tuiles sous la barre alors que le script s'annoncait au but."""

    def test_gold_lum_correspond_a_l_or_de_la_charte(self):
        attendu = (0.2126 * 196 + 0.7152 * 150 + 0.0722 * 58) / 255
        self.assertAlmostEqual(nav.GOLD_LUM, attendu, places=6)
        self.assertLess(nav.GOLD_LUM, 0.65,
                        "l'or ne vaut que ~0.60 en luminance : viser une valeur « en gris » "
                        "livre 40 % de moins que prevu")


if __name__ == "__main__":
    unittest.main(verbosity=2)
