"""
p2p_monitor.py — Moniteur d'état du réseau P2P Marcus Vance Network.

Ce script peut être lancé de manière autonome (python p2p_monitor.py)
ou importé et utilisé comme module dans node.py.

Il interroge l'API locale (http://localhost:9000) et écrit
network_status.json à intervalles réguliers.
"""

import json
import sys
import time
import threading
import urllib.request
import urllib.error
from pathlib import Path

# ── Support du lancement direct (hors package) ────────────────────────────
_THIS_DIR = Path(__file__).parent
if str(_THIS_DIR) not in sys.path:
    sys.path.insert(0, str(_THIS_DIR))

from config import API_PORT, STATUS_FILE, MONITOR_INTERVAL, NODE_ID, LOG_FILE
from logger import get_logger

log = get_logger("p2p.monitor", LOG_FILE)

API_BASE = f"http://127.0.0.1:{API_PORT}"


# ── Lecture API locale ────────────────────────────────────────────────────

def _fetch(path: str, timeout: int = 5) -> dict | None:
    url = f"{API_BASE}{path}"
    try:
        req = urllib.request.Request(url)
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except Exception as exc:
        log.debug("Impossible de joindre l'API (%s) : %s", path, exc)
        return None


# ── Mise à jour du fichier de statut ─────────────────────────────────────

def update_status() -> dict:
    """
    Récupère les données depuis l'API locale et écrit network_status.json.
    Retourne le dict écrit, ou un dict d'erreur si l'API est injoignable.
    """
    stats   = _fetch("/api/stats")
    credits = _fetch("/api/credits")

    if stats is None:
        status = {
            "timestamp":       time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "node_id":         NODE_ID,
            "status":          "unreachable",
            "peers_online":    0,
            "my_credits":      0,
            "tasks_processed": 0,
            "uptime_hours":    0,
            "error":           "API locale inaccessible",
        }
        log.warning("API inaccessible — statut marqué 'unreachable'")
    else:
        status = {
            "timestamp":       time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "node_id":         NODE_ID,
            "status":          "active",
            "peers_online":    stats.get("active_nodes", 0),
            "total_nodes":     stats.get("total_nodes", 0),
            "my_credits":      round(credits.get("balance", 0) if credits else 0, 2),
            "tasks_processed": stats.get("tasks_completed", 0),
            "tasks_pending":   stats.get("tasks_pending", 0),
            "uptime_hours":    stats.get("uptime_hours", 0),
            "bandwidth_gb":    stats.get("bandwidth_gb", 0),
            "geo":             stats.get("geo", []),
            "health":          stats.get("health", "unknown"),
        }
        log.info(
            "Statut : pairs_en_ligne=%d  crédits=%.2f  tâches=%d",
            status["peers_online"],
            status["my_credits"],
            status["tasks_processed"],
        )

    try:
        STATUS_FILE.write_text(
            json.dumps(status, indent=2, ensure_ascii=False),
            encoding="utf-8",
        )
        log.debug("network_status.json mis à jour")
    except Exception as exc:
        log.error("Impossible d'écrire network_status.json : %s", exc)

    return status


# ── Boucle de fond ────────────────────────────────────────────────────────

class Monitor:
    """Moniteur exécuté en thread de fond, mis à jour toutes les N secondes."""

    def __init__(self, interval: int = MONITOR_INTERVAL) -> None:
        self._interval = interval
        self._stop     = threading.Event()
        self._thread   = threading.Thread(target=self._loop, daemon=True, name="monitor")

    def start(self) -> None:
        self._thread.start()
        log.info("Monitor démarré (intervalle=%ds)", self._interval)

    def stop(self) -> None:
        self._stop.set()
        log.info("Monitor arrêté")

    def _loop(self) -> None:
        # Première mise à jour immédiate
        update_status()
        while not self._stop.wait(self._interval):
            update_status()


# ── Point d'entrée autonome ───────────────────────────────────────────────

if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="Moniteur P2P Marcus Vance Network")
    parser.add_argument(
        "--interval", type=int, default=MONITOR_INTERVAL,
        help=f"Intervalle de mise à jour en secondes (défaut : {MONITOR_INTERVAL})",
    )
    parser.add_argument(
        "--once", action="store_true",
        help="Effectue une seule mise à jour et affiche le résultat",
    )
    args = parser.parse_args()

    if args.once:
        status = update_status()
        print(json.dumps(status, indent=2, ensure_ascii=False))
        sys.exit(0)

    log.info("Démarrage du moniteur P2P (intervalle=%ds) — Ctrl+C pour arrêter", args.interval)
    monitor = Monitor(interval=args.interval)
    monitor.start()

    try:
        while True:
            time.sleep(1)
    except KeyboardInterrupt:
        monitor.stop()
        log.info("Moniteur arrêté par l'utilisateur")
