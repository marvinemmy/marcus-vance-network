"""
test_task_signature.py — Signature HMAC des tâches P2P (anti-forge).

`sign_task` / `verify_task_signature` empêchent qu'un nœud exécute une tâche forgée :
la signature couvre `node_id:task_id:task_type` en HMAC-SHA256. Sécurité-critique et
jusqu'ici non testé. On vérifie le round-trip, le rejet de toute falsification (task_id,
type, node_id, secret), l'équivalence des clés `type`/`task_type`, et la robustesse quand
la signature est absente (False, pas d'exception).
"""
import task_manager as tm

SECRET = "shared-secret-xyz"
NODE = "node-abc"


def _task(**over):
    t = {"task_id": "t123", "task_type": "gui_grounding"}
    t.update(over)
    return t


def test_sign_then_verify_roundtrip():
    t = _task()
    t["signature"] = tm.sign_task(t, NODE, SECRET)
    assert tm.verify_task_signature(t, NODE, SECRET) is True


def test_falsification_task_id_rejetee():
    t = _task()
    t["signature"] = tm.sign_task(t, NODE, SECRET)
    t["task_id"] = "t999"                       # altéré après signature
    assert tm.verify_task_signature(t, NODE, SECRET) is False


def test_falsification_type_rejetee():
    t = _task()
    t["signature"] = tm.sign_task(t, NODE, SECRET)
    t["task_type"] = "chunk_store"              # type changé → signature invalide
    assert tm.verify_task_signature(t, NODE, SECRET) is False


def test_mauvais_secret_rejete():
    t = _task()
    t["signature"] = tm.sign_task(t, NODE, SECRET)
    assert tm.verify_task_signature(t, NODE, "autre-secret") is False


def test_mauvais_node_rejete():
    t = _task()
    t["signature"] = tm.sign_task(t, NODE, SECRET)
    assert tm.verify_task_signature(t, "node-pirate", SECRET) is False


def test_cle_type_ou_task_type_equivalentes():
    # Signé avec 'type' (dict interne), vérifié avec 'task_type' (dict API) de même valeur.
    signed = tm.sign_task({"task_id": "t1", "type": "generic"}, NODE, SECRET)
    verified = {"task_id": "t1", "task_type": "generic", "signature": signed}
    assert tm.verify_task_signature(verified, NODE, SECRET) is True


def test_signature_absente_renvoie_false_sans_crash():
    t = _task()                                  # pas de clé 'signature'
    assert tm.verify_task_signature(t, NODE, SECRET) is False
