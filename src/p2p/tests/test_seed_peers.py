"""
test_seed_peers.py — Bootstrap des pairs-graine configurables (P2).

`bootstrap_seeds()` parse la liste SEED_PEERS (MVN_SEED_PEERS) et ajoute chaque
entrée via add_peer. On teste SANS réseau ni threads (on n'appelle jamais start())
et SANS I/O fichier (on monkeypatch `_save_peers`). SEED_PEERS est injecté via
monkeypatch sur l'attribut module `peer_manager.SEED_PEERS`.
"""
import peer_manager as pm_mod
from peer_manager import PeerManager
from config import P2P_PORT


def _fresh_pm(monkeypatch):
    """PeerManager sans I/O fichier (load déjà fait à l'init ; on neutralise save)."""
    pm = PeerManager()
    pm._peers.clear()
    monkeypatch.setattr(pm, "_save_peers", lambda: None)
    return pm


def test_parse_host_port(monkeypatch):
    monkeypatch.setattr(pm_mod, "SEED_PEERS", "1.2.3.4:9100")
    pm = _fresh_pm(monkeypatch)
    assert pm.bootstrap_seeds() == 1
    peer = pm.get_peer("seed-1.2.3.4-9100")
    assert peer is not None
    assert peer.host == "1.2.3.4"
    assert peer.port == 9100


def test_parse_node_id_at_host_port(monkeypatch):
    monkeypatch.setattr(pm_mod, "SEED_PEERS", "alpha@5.6.7.8:9200")
    pm = _fresh_pm(monkeypatch)
    assert pm.bootstrap_seeds() == 1
    peer = pm.get_peer("alpha")
    assert peer is not None
    assert peer.host == "5.6.7.8"
    assert peer.port == 9200


def test_port_par_defaut(monkeypatch):
    monkeypatch.setattr(pm_mod, "SEED_PEERS", "9.9.9.9")
    pm = _fresh_pm(monkeypatch)
    assert pm.bootstrap_seeds() == 1
    peer = pm.get_peer(f"seed-9.9.9.9-{P2P_PORT}")
    assert peer is not None
    assert peer.port == P2P_PORT


def test_entrees_vides_et_malformees_ignorees(monkeypatch):
    # vide, espaces, port non numérique, host vide → toutes ignorées sans lever.
    monkeypatch.setattr(pm_mod, "SEED_PEERS", " , ,1.2.3.4:notaport, :9001, ,7.7.7.7:7")
    pm = _fresh_pm(monkeypatch)
    added = pm.bootstrap_seeds()
    assert added == 1  # seule 7.7.7.7:7 est valide
    assert pm.get_peer("seed-7.7.7.7-7") is not None


def test_vide_total(monkeypatch):
    monkeypatch.setattr(pm_mod, "SEED_PEERS", "")
    pm = _fresh_pm(monkeypatch)
    assert pm.bootstrap_seeds() == 0
    assert pm._peers == {}


def test_idempotence(monkeypatch):
    monkeypatch.setattr(pm_mod, "SEED_PEERS", "alpha@5.6.7.8:9200,1.2.3.4:9100")
    pm = _fresh_pm(monkeypatch)
    assert pm.bootstrap_seeds() == 2
    assert len(pm._peers) == 2
    # Deuxième appel → mise à jour, pas de doublon.
    assert pm.bootstrap_seeds() == 2
    assert len(pm._peers) == 2


def test_plusieurs_graines_mixtes(monkeypatch):
    monkeypatch.setattr(pm_mod, "SEED_PEERS", "alpha@5.6.7.8:9200, 1.2.3.4:9100 ,9.9.9.9")
    pm = _fresh_pm(monkeypatch)
    assert pm.bootstrap_seeds() == 3
    assert len(pm._peers) == 3
    assert pm.get_peer("alpha").port == 9200
    assert pm.get_peer("seed-1.2.3.4-9100").host == "1.2.3.4"
    assert pm.get_peer(f"seed-9.9.9.9-{P2P_PORT}") is not None
