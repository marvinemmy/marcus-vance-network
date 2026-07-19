"""
peer_manager.py — Gestion des pairs P2P.

Améliorations v2 :
  - Pings heartbeat parallèles (ThreadPoolExecutor)
  - Backoff exponentiel pour la reconnexion des pairs offline
  - Éviction automatique des pairs morts > EVICTION_AFTER secondes
  - Compteur de défaillances par pair (fail_count)
"""

import json
import threading
import time
import socket
import urllib.request
import urllib.error
import concurrent.futures
import math
from dataclasses import dataclass, field, asdict
from typing import Optional

from config import (
    PEERS_FILE, HEARTBEAT_INTERVAL, RECONNECT_INTERVAL,
    PEER_TIMEOUT, NODE_ID, P2P_PORT, PEER_EVICTION_HOURS,
    SEED_PEERS,
)
from logger import get_logger
from config import LOG_FILE

log = get_logger("p2p.peers", LOG_FILE)

EVICTION_AFTER = PEER_EVICTION_HOURS * 3_600   # configurable via PEER_EVICTION_HOURS (défaut 72 h)
MAX_BACKOFF    = 3_600    # backoff plafond : 1 heure
MAX_WORKERS_HB = 8        # threads parallèles pour les pings


# ── Modèle d'un pair ──────────────────────────────────────────────────────

@dataclass
class Peer:
    node_id:      str
    host:         str
    port:         int
    country:      str  = "Unknown"
    flag:         str  = ""
    status:       str  = "unknown"   # "online" | "offline" | "unknown"
    last_seen:    float = field(default_factory=time.time)
    credits:      int   = 0
    tasks_done:   int   = 0
    uptime_hours: float = 0.0

    @property
    def address(self) -> str:
        return f"{self.host}:{self.port}"

    @property
    def is_alive(self) -> bool:
        """« Vivant » = ce pair a RÉPONDU récemment, pas « il est dans le fichier ».

        Avant (audit P2P 2026-07-19), cette propriété ne regardait que la fraîcheur
        de `last_seen` — or `last_seen` vaut `time.time()` à la CRÉATION du pair.
        Un pair jamais contacté (status "unknown", 0 tâche, 0 crédit) se déclarait
        donc vivant : c'est très exactement pourquoi les trois fixtures de dev de
        `data/peers.json` (TEST-001 sur 127.0.0.1, PEER-FR-001 et PEER-CA-001 sur
        des adresses RFC1918) portent `"is_alive": true` tout en étant `"status":
        "unknown"`. Elles remontaient dans les tableaux de bord comme des nœuds
        réels. Un pair non vérifié n'est pas vivant : il est inconnu.
        """
        if self.status != "online":
            return False
        return (time.time() - self.last_seen) < PEER_TIMEOUT

    def to_dict(self) -> dict:
        d = asdict(self)
        d["address"]  = self.address
        d["is_alive"] = self.is_alive
        return d


# ── Gestionnaire des pairs ─────────────────────────────────────────────────

class PeerManager:
    """Thread-safe gestionnaire de la liste des pairs."""

    def __init__(self) -> None:
        self._peers: dict[str, Peer] = {}   # node_id → Peer
        self._lock   = threading.RLock()
        self._stop   = threading.Event()

        # Suivi des défaillances pour le backoff exponentiel
        self._fail_count: dict[str, int]   = {}   # node_id → nb d'échecs consécutifs
        self._next_retry: dict[str, float] = {}   # node_id → timestamp prochain essai

        self._load_peers()

        self._hb_thread  = threading.Thread(target=self._heartbeat_loop,  daemon=True, name="heartbeat")
        self._rec_thread = threading.Thread(target=self._reconnect_loop,  daemon=True, name="reconnect")
        self._ev_thread  = threading.Thread(target=self._eviction_loop,   daemon=True, name="eviction")

    # ── Démarrage / arrêt ─────────────────────────────────────────────────

    def start(self) -> None:
        log.info("PeerManager démarré (node_id=%s)", NODE_ID)
        self.bootstrap_seeds()
        self._hb_thread.start()
        self._rec_thread.start()
        self._ev_thread.start()

    def stop(self) -> None:
        self._stop.set()
        log.info("PeerManager arrêté")

    # ── API publique ──────────────────────────────────────────────────────

    def add_peer(self, node_id: str, host: str, port: int = P2P_PORT,
                 country: str = "Unknown", flag: str = "") -> Peer:
        with self._lock:
            if node_id in self._peers:
                p = self._peers[node_id]
                p.host, p.port = host, port
                log.debug("Pair mis à jour : %s @ %s:%d", node_id, host, port)
            else:
                p = Peer(node_id=node_id, host=host, port=port,
                         country=country, flag=flag)
                self._peers[node_id] = p
                log.info("Nouveau pair ajouté : %s @ %s:%d", node_id, host, port)
            self._save_peers()
            return p

    def remove_peer(self, node_id: str) -> None:
        with self._lock:
            if node_id in self._peers:
                del self._peers[node_id]
                self._fail_count.pop(node_id, None)
                self._next_retry.pop(node_id, None)
                log.info("Pair retiré : %s", node_id)
                self._save_peers()

    def get_peer(self, node_id: str) -> Optional[Peer]:
        with self._lock:
            return self._peers.get(node_id)

    def all_peers(self) -> list[Peer]:
        with self._lock:
            return list(self._peers.values())

    def online_peers(self) -> list[Peer]:
        with self._lock:
            return [p for p in self._peers.values() if p.status == "online"]

    def mark_seen(self, node_id: str) -> None:
        with self._lock:
            if node_id in self._peers:
                self._peers[node_id].last_seen = time.time()
                self._peers[node_id].status    = "online"
                self._fail_count[node_id]      = 0
                self._next_retry.pop(node_id, None)

    def stats(self) -> dict:
        with self._lock:
            peers  = list(self._peers.values())
            online = sum(1 for p in peers if p.status == "online")
        return {
            "total_nodes":  len(peers),
            "active_nodes": online,
        }

    # ── Bootstrap pairs-graine (seeds configurables) ──────────────────────

    def bootstrap_seeds(self) -> int:
        """Ajoute les pairs-graine déclarés via MVN_SEED_PEERS (config.SEED_PEERS).

        Chaque entrée de la liste séparée par virgules est au format
        "host:port" ou "node_id@host:port" ; le port par défaut est P2P_PORT.
        Les entrées vides ou malformées sont ignorées sans lever. Idempotent :
        add_peer met simplement le pair à jour s'il existe déjà.

        Retourne le nombre de graines ajoutées (ou rafraîchies).
        """
        raw = SEED_PEERS or ""
        added = 0
        for entry in raw.split(","):
            entry = entry.strip()
            if not entry:
                continue
            try:
                node_id = ""
                if "@" in entry:
                    node_id, _, addr = entry.partition("@")
                    node_id = node_id.strip()
                else:
                    addr = entry

                host, sep, port_str = addr.partition(":")
                host = host.strip()
                if not host:
                    continue
                if sep and port_str.strip():
                    port = int(port_str.strip())
                else:
                    port = P2P_PORT

                if not node_id:
                    node_id = f"seed-{host}-{port}"

                self.add_peer(node_id=node_id, host=host, port=port)
                added += 1
            except (ValueError, TypeError) as exc:
                log.warning("Graine ignorée (malformée) : %r (%s)", entry, exc)
                continue

        if added:
            log.info("Bootstrap : %d pair(s)-graine ajouté(s)", added)
        return added

    # ── Persistance ───────────────────────────────────────────────────────

    def _save_peers(self) -> None:
        try:
            data = [p.to_dict() for p in self._peers.values()]
            PEERS_FILE.write_text(
                json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8"
            )
        except Exception as exc:
            log.warning("Impossible d'écrire peers.json : %s", exc)

    def _load_peers(self) -> None:
        if not PEERS_FILE.exists():
            log.debug("peers.json introuvable — liste vide")
            return
        try:
            raw = json.loads(PEERS_FILE.read_text(encoding="utf-8"))
            for item in raw:
                p = Peer(
                    node_id=item["node_id"],
                    host=item["host"],
                    port=item.get("port", P2P_PORT),
                    country=item.get("country", "Unknown"),
                    flag=item.get("flag", ""),
                    credits=item.get("credits", 0),
                    tasks_done=item.get("tasks_done", 0),
                    uptime_hours=item.get("uptime_hours", 0.0),
                )
                p.status    = "unknown"
                p.last_seen = item.get("last_seen", 0.0)
                self._peers[p.node_id] = p
            log.info("Chargé %d pairs depuis peers.json", len(self._peers))
        except Exception as exc:
            log.error("Erreur lecture peers.json : %s", exc)

    # ── Boucles de fond ───────────────────────────────────────────────────

    def _heartbeat_loop(self) -> None:
        """Pings parallèles vers tous les pairs connus."""
        while not self._stop.wait(HEARTBEAT_INTERVAL):
            peers = self.all_peers()   # snapshot hors lock
            if not peers:
                continue
            log.debug("Heartbeat parallèle vers %d pairs", len(peers))
            with concurrent.futures.ThreadPoolExecutor(
                max_workers=min(MAX_WORKERS_HB, len(peers))
            ) as pool:
                list(pool.map(self._ping_peer, peers))

    def _reconnect_loop(self) -> None:
        """Tente de reconnecter les pairs offline avec backoff exponentiel."""
        while not self._stop.wait(RECONNECT_INTERVAL):
            now = time.time()
            with self._lock:
                dead = [
                    p for p in self._peers.values()
                    if p.status == "offline"
                    and now >= self._next_retry.get(p.node_id, 0)
                ]
            if dead:
                log.debug("Reconnexion tentée vers %d pairs (backoff ok)", len(dead))
                with concurrent.futures.ThreadPoolExecutor(
                    max_workers=min(MAX_WORKERS_HB, len(dead))
                ) as pool:
                    list(pool.map(self._ping_peer, dead))

    def _eviction_loop(self) -> None:
        """Retire les pairs silencieux depuis > EVICTION_AFTER secondes."""
        while not self._stop.wait(EVICTION_AFTER / 4):
            now     = time.time()
            to_evict = []
            with self._lock:
                for nid, p in list(self._peers.items()):
                    if p.status != "online" and (now - p.last_seen) > EVICTION_AFTER:
                        to_evict.append(nid)
            for nid in to_evict:
                log.info("Éviction pair inactif depuis >%dh : %s", PEER_EVICTION_HOURS, nid)
                self.remove_peer(nid)

    def _ping_peer(self, peer: Peer) -> bool:
        """GET /api/health sur le pair.  Retourne True si en ligne."""
        api_port = max(1, peer.port - 1)
        url = f"http://{peer.host}:{api_port}/api/health"
        try:
            req = urllib.request.Request(url, method="GET")
            with urllib.request.urlopen(req, timeout=5) as resp:
                if resp.status == 200:
                    with self._lock:
                        if peer.node_id in self._peers:
                            self._peers[peer.node_id].last_seen = time.time()
                            self._peers[peer.node_id].status    = "online"
                            self._fail_count[peer.node_id]      = 0
                            self._next_retry.pop(peer.node_id, None)
                    log.debug("Pair %s (%s) OK", peer.node_id, peer.address)
                    return True
        except (urllib.error.URLError, OSError, TimeoutError):
            pass

        # Échec → backoff exponentiel
        with self._lock:
            if peer.node_id in self._peers:
                was_online = self._peers[peer.node_id].status == "online"
                self._peers[peer.node_id].status = "offline"
                fails = self._fail_count.get(peer.node_id, 0) + 1
                self._fail_count[peer.node_id] = fails
                delay = min(RECONNECT_INTERVAL * (2 ** (fails - 1)), MAX_BACKOFF)
                self._next_retry[peer.node_id] = time.time() + delay
                if was_online:
                    log.warning("Pair %s (%s) OFFLINE (backoff=%.0fs)",
                                peer.node_id, peer.address, delay)
        return False

    # ── Découverte réseau local (LAN broadcast UDP) ───────────────────────

    def discover_lan(self) -> int:
        BROADCAST_PORT = 9099
        MAGIC = b"MVN_DISCOVER"

        found = 0
        sock  = None
        try:
            sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
            sock.settimeout(3)

            announcement = json.dumps({
                "type":    "discover",
                "node_id": NODE_ID,
                "port":    P2P_PORT,
            }).encode()

            for broadcast_addr in ("<broadcast>", "255.255.255.255"):
                try:
                    sock.sendto(MAGIC + announcement, (broadcast_addr, BROADCAST_PORT))
                    log.debug("Broadcast LAN envoyé → %s:%d", broadcast_addr, BROADCAST_PORT)
                    break
                except OSError:
                    continue

            deadline = time.time() + 3
            while time.time() < deadline:
                try:
                    data, addr = sock.recvfrom(1024)
                    if data.startswith(MAGIC):
                        payload = json.loads(data[len(MAGIC):])
                        nid = payload.get("node_id")
                        if nid and nid != NODE_ID:
                            self.add_peer(
                                node_id=nid,
                                host=addr[0],
                                port=payload.get("port", P2P_PORT),
                            )
                            found += 1
                except (socket.timeout, json.JSONDecodeError):
                    break
        except Exception as exc:
            log.debug("Découverte LAN échouée : %s", exc)
        finally:
            if sock:
                sock.close()

        if found:
            log.info("Découverte LAN : %d nouveau(x) pair(s)", found)
        return found
