"""
test_retry_delay.py — Backoff exponentiel de retry du TaskManager.

`retry_delay(retry_count)` calcule le délai d'attente avant une nouvelle tentative.
Extrait du code inline de `_process` pour le rendre testable (fonction pure, sans
effet de bord). On vérifie la croissance exponentielle (base, base·2, base·4...), le
plafonnement à `RETRY_DELAY_MAX` pour un grand `retry_count`, et le cas dégénéré
`retry_count <= 0` qui renvoie le délai de base.
"""
import task_manager as tm


def test_croissance_exponentielle():
    base = tm.RETRY_DELAY_BASE
    assert tm.retry_delay(1) == base
    assert tm.retry_delay(2) == base * 2
    assert tm.retry_delay(3) == base * 4


def test_equivalence_avec_ancien_calcul_inline():
    # L'ancien code : RETRY_DELAY_BASE * (2 ** (retry_count - 1)).
    # Doit rester strictement équivalent pour les retry_count atteignables.
    for rc in range(1, tm.MAX_RETRIES + 1):
        attendu = tm.RETRY_DELAY_BASE * (2 ** (rc - 1))
        assert tm.retry_delay(rc) == attendu


def test_plafonnement_au_max():
    # Pour un retry_count très grand, le délai est borné par RETRY_DELAY_MAX.
    assert tm.retry_delay(100) == tm.RETRY_DELAY_MAX
    assert tm.retry_delay(1000) <= tm.RETRY_DELAY_MAX


def test_retry_count_nul_renvoie_base():
    assert tm.retry_delay(0) == tm.RETRY_DELAY_BASE


def test_retry_count_negatif_renvoie_base():
    assert tm.retry_delay(-5) == tm.RETRY_DELAY_BASE
