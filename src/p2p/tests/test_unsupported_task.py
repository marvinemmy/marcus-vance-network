"""
test_unsupported_task.py — Un nœud incapable doit le DIRE (audit P2P 2026-07-19).

Avant : `inference`, `transcription` et tout type inconnu renvoyaient
`{"status": "ok", ...}` après un `time.sleep()`. Le serveur marquait la tâche
`completed` et créditait le nœud d'un point de fiabilité pour un travail jamais
exécuté — et un consommateur en aval recevait `[transcription simulée]` sans
aucun moyen de le distinguer d'une vraie transcription.
"""

import pytest

from task_manager import TaskManager, UnsupportedTaskType, Task, STATUS_FAILED


@pytest.fixture
def tm():
    """TaskManager sans __init__ : ni pool de workers, ni SQLite réelle.

    On exerce les VRAIES méthodes `_execute` / `_process_task` (pas des copies),
    mais on neutralise la seule dépendance externe (la persistance) pour que le
    test reste hermétique et instantané.
    """
    manager = TaskManager.__new__(TaskManager)
    manager._on_complete = None
    manager._persisted = []
    manager._db_upsert_task = manager._persisted.append   # persistance en mémoire
    return manager


def _task(ttype, payload=None):
    return Task(task_id=f"t-{ttype}", type=ttype, payload=payload or {})


@pytest.mark.parametrize("ttype, payload", [
    ("inference",     {"max_tokens": 16}),
    ("transcription", {"duration_sec": 5}),
    ("type_totalement_inconnu", {}),
])
def test_types_non_supportes_sont_refuses_explicitement(tm, ttype, payload):
    """Ni succès fictif, ni silence : une exception qui nomme l'incapacité."""
    with pytest.raises(UnsupportedTaskType) as exc:
        tm._execute(_task(ttype, payload))
    assert ttype.split("_")[0] in str(exc.value).lower() or "non géré" in str(exc.value)


def test_gui_grounding_nest_pas_refuse_a_tort(tm):
    """Contre-épreuve : le VRAI travail ne doit pas tomber dans le refus générique.

    Sans le module `perception`, gui_grounding lève RuntimeError (dépendance
    manquante) — mais surtout PAS UnsupportedTaskType, et surtout pas un
    `status: ok` fabriqué.
    """
    with pytest.raises(Exception) as exc:
        tm._execute(_task("gui_grounding", {
            "image_png_b64": "", "objective": "clique", "width": 10, "height": 10,
        }))
    assert not isinstance(exc.value, UnsupportedTaskType)


def test_bandwidth_reste_fonctionnel(tm):
    """Contre-épreuve : on n'a pas cassé les types réellement implémentés."""
    result, credits = tm._execute(_task("bandwidth", {"gb": 0.01}))
    assert result["status"] == "ok"
    assert credits > 0


def test_type_non_supporte_ne_consomme_pas_de_retry(tm):
    """Une incapacité définitive ne doit pas brûler MAX_RETRIES avec backoff."""
    task = _task("type_totalement_inconnu")
    tm._db_upsert_task(task)
    tm._process(task)

    assert task.status == STATUS_FAILED, f"statut {task.status!r} au lieu de failed"
    assert task.retry_count == 0, "une incapacité définitive a déclenché des retries"
    assert task.error and "non géré" in task.error


# ── Les fixtures ne sont pas des pairs (audit P2P 2026-07-19) ────────────────

def test_pair_jamais_contacte_nest_pas_declare_vivant():
    """`is_alive` ne regardait que last_seen, qui vaut time.time() à la création.

    Conséquence mesurée : les 3 fixtures de dev de data/peers.json (TEST-001 sur
    127.0.0.1, PEER-FR-001/PEER-CA-001 sur des adresses RFC1918) sont sérialisées
    avec `"is_alive": true` alors qu'elles ont `"status": "unknown"`, 0 tâche et
    0 crédit. Elles se faisaient passer pour des nœuds réels.
    """
    from peer_manager import Peer

    fixture = Peer(node_id="TEST-001", host="127.0.0.1", port=9001)
    assert fixture.status == "unknown"
    assert fixture.is_alive is False, "un pair jamais contacté se déclare vivant"
    assert fixture.to_dict()["is_alive"] is False

    # Contre-épreuve : un pair qui a RÉPONDU est bien vivant.
    import time
    vivant = Peer(node_id="REAL-001", host="10.0.0.5", port=9001)
    vivant.status = "online"
    vivant.last_seen = time.time()
    assert vivant.is_alive is True

    # Et un pair en ligne mais muet depuis trop longtemps ne l'est plus.
    perime = Peer(node_id="STALE-001", host="10.0.0.6", port=9001)
    perime.status = "online"
    perime.last_seen = 0.0
    assert perime.is_alive is False
