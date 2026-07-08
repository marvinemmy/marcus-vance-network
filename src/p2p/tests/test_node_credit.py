"""
test_node_credit.py — Le crédit d'une tâche P2P est NON FALSIFIABLE.

Prouve la règle (2026-07-08) : `node._on_task_complete` crédite selon la VALEUR
RÉELLE du travail retournée par la tâche (`credits_earned`), et JAMAIS selon la
durée d'exécution (`task.duration_sec`, falsifiable par un sleep/tâche factice).

Exécuter avec : pytest src/p2p/tests/test_node_credit.py -v
"""
import sys
from pathlib import Path
from unittest.mock import MagicMock

_P2P_DIR = Path(__file__).parent.parent
if str(_P2P_DIR) not in sys.path:
    sys.path.insert(0, str(_P2P_DIR))

import node
from task_manager import Task


def _task_with_duration(seconds: float, ttype: str = "gui_grounding") -> Task:
    """Tâche terminée dont le wall-clock vaut `seconds` (durée arbitrairement
    longue — ce qu'un tricheur gonflerait)."""
    t = Task(type=ttype)
    t.started_at = 1000.0
    t.finished_at = 1000.0 + seconds
    return t


class TestCreditFromEarnedNotDuration:

    def test_credite_la_valeur_retournee_pas_la_duree(self):
        """Tâche de 3600 s (1 h) mais credits_earned=1.0 → on crédite 1.0,
        JAMAIS ~1 crédit dérivé de l'heure (ici les deux coïncideraient) ni,
        pire, un montant proportionnel à une durée gonflable."""
        cm = MagicMock()
        task = _task_with_duration(seconds=3600.0)  # 1 h de wall-clock

        node._on_task_complete(task, credits_earned=1.0, credit_mgr=cm)

        # Crédite via earn_capped avec la VALEUR RÉELLE (1.0), pas la durée.
        cm.earn_capped.assert_called_once()
        args, kwargs = cm.earn_capped.call_args
        assert args[0] == 1.0
        # L'ancienne API basée sur la durée n'est PLUS utilisée.
        cm.earn_for_contribution.assert_not_called()

    def test_duree_enorme_credit_minuscule(self):
        """Durée massive (10 h) mais travail réel minuscule (0.5) → on crédite
        0.5, pas une valeur proportionnelle aux 10 h. C'est le cœur de
        l'anti-falsification : padder le wall-clock ne rapporte rien de plus."""
        cm = MagicMock()
        task = _task_with_duration(seconds=36_000.0)  # 10 h

        node._on_task_complete(task, credits_earned=0.5, credit_mgr=cm)

        cm.earn_capped.assert_called_once()
        assert cm.earn_capped.call_args[0][0] == 0.5
        cm.earn_for_contribution.assert_not_called()

    def test_zero_credit_ne_credite_rien(self):
        """Travail non facturable (inférence simulée, type inconnu) → 0 crédit,
        même si la tâche a duré longtemps."""
        cm = MagicMock()
        task = _task_with_duration(seconds=5000.0, ttype="inference")

        node._on_task_complete(task, credits_earned=0.0, credit_mgr=cm)

        cm.earn_capped.assert_not_called()
        cm.earn_for_contribution.assert_not_called()
