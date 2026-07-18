#!/usr/bin/env python3
"""Test ciblé de l'audit de contraste ÉCRAN de l'app Marcus Vance.

Prouve trois choses :
  1. la colorimétrie WCAG est correcte (valeurs de référence connues),
  2. le scanner ATTRAPE bien un gris de texte sous AA (sinon il ne prouve rien),
     et EXEMPTE bien un noir de marque posé sur bouton or (sinon faux positif),
  3. l'app RÉELLE passe : aucun écran ne pose un gris de texte illisible
     → verrou de non-régression accessibilité.

Aucune dépendance externe : tourne hors-ligne, sans node/tsc.
"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import contrast_audit as ca  # noqa: E402


class TestContrastMath(unittest.TestCase):
    def test_gris_sombres_echouent_AA(self):
        # Les gris historiquement fautifs tombent bien sous AA sur le fond encre.
        for grey, mx in (("#444444", ca.AA_LARGE), ("#555555", ca.AA_LARGE),
                         ("#666666", ca.AA_TEXT), ("#6e6e6e", ca.AA_TEXT)):
            self.assertLess(ca.contrast(grey, "#050609"), mx,
                            f"{grey} devrait être sous {mx} sur #050609")

    def test_tokens_de_texte_passent_AA(self):
        # muted (#888d92) et dim (#85868A) sont conformes sur le fond principal.
        self.assertGreaterEqual(ca.contrast("#888d92", "#050609"), ca.AA_TEXT)
        self.assertGreaterEqual(ca.contrast("#85868A", "#050609"), ca.AA_TEXT)

    def test_chroma_distingue_gris_et_couleur(self):
        self.assertLessEqual(ca.chroma("#85868A"), ca.CHROMA_NEUTRE)   # gris neutre
        self.assertGreater(ca.chroma("#C4963A"), ca.CHROMA_NEUTRE)     # or de marque


class TestScannerLogic(unittest.TestCase):
    """Le scanner doit trancher juste : attraper le vrai bug, ignorer le légitime."""

    def setUp(self):
        self.surfaces = ["#050609", "#0C0D10", "#121317", "#1A1B1F", "#232428",
                         "#2C2D31", "#C4963A", "#E8B84B", "#F2CE90", "#A6842F"]

    def test_gris_moyen_illisible_partout_echoue(self):
        # #666 : ni lisible sur l'encre (3.5:1) ni sur l'or → doit échouer partout.
        ratio, _ = ca.best_contrast("#666666", self.surfaces)
        self.assertLess(ratio, ca.AA_TEXT)

    def test_noir_de_marque_sur_or_est_lisible(self):
        # #0A0A0A (onBrand) est un texte lisible SUR l'or pâle → ne doit PAS échouer.
        ratio, _ = ca.best_contrast("#0A0A0A", self.surfaces)
        self.assertGreaterEqual(ratio, ca.AA_TEXT)

    def test_regex_ignore_backgroundColor(self):
        # Le scanner ne vise que `color:` (texte), pas backgroundColor/borderColor.
        self.assertIsNone(ca._COLOR_RE.search("backgroundColor: '#666666'"))
        self.assertIsNotNone(ca._COLOR_RE.search("color: '#666666'"))


class TestAppScreensConformes(unittest.TestCase):
    """Verrou : l'app réelle ne doit poser AUCUN gris de texte sous AA."""

    def test_audit_reel_passe(self):
        palette = ca.parse_palette(ca.DESIGN.read_text(encoding="utf-8"))
        surfaces = [palette[t] for t in ca.SURFACE_TOKENS if t in palette]
        self.assertTrue(surfaces, "aucune surface lue depuis design.ts")
        fails = ca.scan_screens(surfaces)
        self.assertEqual(fails, [], f"écrans avec texte sous AA :\n" + "\n".join(fails))
        self.assertEqual(ca.check_text_tokens(palette), [])


if __name__ == "__main__":
    unittest.main(verbosity=2)
