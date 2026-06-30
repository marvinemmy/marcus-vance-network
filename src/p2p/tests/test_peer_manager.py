"""
test_peer_manager.py — Backoff exponentiel de reconnexion du PeerManager (P3).

`_ping_peer` est le cœur du backoff : sur échec réseau il incrémente le compteur d'échecs
et programme le prochain essai à `now + min(RECONNECT_INTERVAL * 2^(fails-1), MAX_BACKOFF)` ;
sur succès il remet le compteur à zéro et efface le prochain essai. Jusqu'ici NON testé.

On patche `urllib.request.urlopen` (aucun réseau réel, donc rapide et déterministe) :
  • échec  → lève URLError ;
  • succès → renvoie une réponse factice status 200 (utilisable en context manager).
"""
import time
import urllib.error

import peer_manager as pm_mod
from peer_manager import PeerManager, Peer, MAX_BACKOFF, RECONNECT_INTERVAL


def _raise_urlerror(*_a, **_k):
    raise urllib.error.URLError("injected: peer down")


class _FakeResp:
    """Réponse HTTP factice 200, utilisable comme context manager (with urlopen(...))."""
    status = 200

    def __enter__(self):
        return self

    def __exit__(self, *_a):
        return False


def _pm_with_peer():
    """PeerManager + un pair en ligne inséré directement (pas d'I/O fichier, pas de thread)."""
    pm = PeerManager()
    peer = Peer(node_id="n1", host="10.255.255.1", port=9100, status="online")
    pm._peers["n1"] = peer
    return pm, peer


def test_backoff_croit_exponentiellement(monkeypatch):
    pm, peer = _pm_with_peer()
    monkeypatch.setattr(pm_mod.urllib.request, "urlopen", _raise_urlerror)
    for i in range(1, 5):
        t0 = time.time()
        assert pm._ping_peer(peer) is False
        assert pm._fail_count["n1"] == i
        delay = pm._next_retry["n1"] - t0
        expected = min(RECONNECT_INTERVAL * (2 ** (i - 1)), MAX_BACKOFF)
        assert abs(delay - expected) < 2.0, f"essai {i}: {delay} != {expected}"
    assert peer.status == "offline"


def test_succes_remet_le_backoff_a_zero(monkeypatch):
    pm, peer = _pm_with_peer()
    # Deux échecs d'abord → compteur et prochain essai armés.
    monkeypatch.setattr(pm_mod.urllib.request, "urlopen", _raise_urlerror)
    pm._ping_peer(peer)
    pm._ping_peer(peer)
    assert pm._fail_count["n1"] == 2
    assert "n1" in pm._next_retry
    assert peer.status == "offline"
    # Puis un succès → reset complet.
    monkeypatch.setattr(pm_mod.urllib.request, "urlopen", lambda *_a, **_k: _FakeResp())
    assert pm._ping_peer(peer) is True
    assert pm._fail_count["n1"] == 0
    assert "n1" not in pm._next_retry
    assert peer.status == "online"


def test_backoff_plafonne_a_max(monkeypatch):
    pm, peer = _pm_with_peer()
    monkeypatch.setattr(pm_mod.urllib.request, "urlopen", _raise_urlerror)
    # Beaucoup d'échecs : 2^(fails-1) exploserait, mais le délai est plafonné à MAX_BACKOFF.
    for _ in range(25):
        t0 = time.time()
        pm._ping_peer(peer)
    assert pm._fail_count["n1"] == 25
    assert pm._next_retry["n1"] - t0 <= MAX_BACKOFF + 1.0
