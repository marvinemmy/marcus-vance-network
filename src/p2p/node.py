"""
node.py — Point d'entrée principal du nœud P2P Marcus Vance Network.

Lance l'ensemble du système :
  1. PeerManager   — gestion des pairs + heartbeat + reconnexion
  2. CreditManager — crédits persistants
  3. TaskManager   — file de tâches distribuées
  4. NodeAPIServer — serveur REST sur port 9000
  5. Monitor       — mise à jour de network_status.json

Usage :
  python node.py [--debug] [--no-api] [--peers host:port,...]

Variables d'environnement (voir config.py pour la liste complète) :
  MVN_API_PORT          port du serveur REST (défaut : 9000)
  MVN_P2P_PORT          port P2P (défaut : 9001)
  MVN_BOOTSTRAP_PEERS   pairs initiaux séparés par des virgules
  MVN_DATA_DIR          répertoire de données
"""

import argparse
import signal
import sys
import time
from pathlib import Path

# Support du lancement direct depuis n'importe quel répertoire
_THIS_DIR = Path(__file__).parent
if str(_THIS_DIR) not in sys.path:
    sys.path.insert(0, str(_THIS_DIR))

from config import (
    NODE_ID, API_HOST, API_PORT, P2P_PORT, BOOTSTRAP_PEERS,
    LOG_FILE, DATA_DIR,
)
from logger import get_logger
from peer_manager     import PeerManager
from credit_manager   import CreditManager
from task_manager     import Task, TaskManager
from node_api         import NodeAPIServer, init as api_init
from p2p_monitor      import Monitor
from elise_inference  import get_engine as get_inference_engine

log = get_logger("p2p.node", LOG_FILE)


# ── Callback crédits ──────────────────────────────────────────────────────

def _on_task_complete(task: Task, credits_earned: float, credit_mgr: CreditManager) -> None:
    """Appelé par le TaskManager à la fin de chaque tâche.

    Crédite selon la VALEUR RÉELLE du travail effectué — `credits_earned`, la
    valeur retournée par `_execute` de la tâche (1/grounding réel, Go réellement
    servis, Mo réellement stockés ; 0 pour une inférence simulée ou un type
    inconnu). JAMAIS selon `task.duration_sec` : la durée est FALSIFIABLE — un
    nœud peut allonger son wall-clock (sleep, tâche factice qui dort) pour gonfler
    ses crédits sans fournir de travail utile. Le plafond journalier dur
    (anti-inflation) est appliqué par `earn_capped`.
    """
    if credits_earned > 0:
        credit_mgr.earn_capped(credits_earned, reason_detail=f"tâche {task.type}")


# ── Classe principale du nœud ─────────────────────────────────────────────

class MarcusVanceNode:

    def __init__(self, enable_api: bool = True, debug: bool = False) -> None:
        self._enable_api = enable_api
        self._debug      = debug

        log.info("═══════════════════════════════════════════")
        log.info("  Marcus Vance Network — Nœud P2P")
        log.info("  Node ID : %s", NODE_ID)
        log.info("  API     : http://%s:%d", API_HOST, API_PORT)
        log.info("  Données : %s", DATA_DIR)
        log.info("═══════════════════════════════════════════")

        # Instanciation des composants
        self.peers     = PeerManager()
        self.credits   = CreditManager()
        self.tasks     = TaskManager(
            on_complete=lambda t, c: _on_task_complete(t, c, self.credits)
        )
        self.monitor   = Monitor()
        self.inference = get_inference_engine()

        if self.inference.available:
            log.info("Inférence locale Élise activée")
        else:
            log.info("Inférence locale Élise désactivée (modèle absent — mode relais)")

        if enable_api:
            api_init(self.peers, self.credits, self.tasks, self.inference)
            self.api = NodeAPIServer()
        else:
            self.api = None

    def start(self) -> None:
        """Démarre tous les composants."""
        self.peers.start()

        # Ajouter les pairs bootstrap
        for addr in BOOTSTRAP_PEERS:
            try:
                host, port_str = addr.rsplit(":", 1)
                self.peers.add_peer(
                    node_id=f"bootstrap-{host}",
                    host=host,
                    port=int(port_str),
                )
            except ValueError:
                log.warning("Adresse bootstrap invalide : %s", addr)

        # Découverte LAN
        found = self.peers.discover_lan()
        if found:
            log.info("LAN : %d pair(s) découvert(s)", found)

        if self.api:
            self.api.start()

        self.monitor.start()

        log.info("Nœud démarré — en attente de connexions et de tâches")

    def stop(self) -> None:
        """Arrête proprement tous les composants."""
        log.info("Arrêt du nœud en cours…")
        self.monitor.stop()
        if self.api:
            self.api.stop()
        self.tasks.stop()
        self.peers.stop()
        log.info("Nœud arrêté proprement")

    def run_forever(self) -> None:
        """Boucle principale — attend les signaux d'arrêt."""
        self.start()

        stop_event_triggered = False

        def _shutdown(signum, frame):
            nonlocal stop_event_triggered
            if not stop_event_triggered:
                stop_event_triggered = True
                log.info("Signal %d reçu — arrêt en cours…", signum)
                self.stop()
                sys.exit(0)

        signal.signal(signal.SIGINT,  _shutdown)
        signal.signal(signal.SIGTERM, _shutdown)

        try:
            while True:
                time.sleep(1)
        except KeyboardInterrupt:
            _shutdown(signal.SIGINT, None)


# ── Point d'entrée ────────────────────────────────────────────────────────

if __name__ == "__main__":
    parser = argparse.ArgumentParser(
        description="Marcus Vance Network — Nœud P2P",
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("--debug",    action="store_true", help="Active les logs DEBUG")
    parser.add_argument("--no-api",   action="store_true", help="Désactive le serveur REST")
    parser.add_argument(
        "--peers", type=str, default="",
        help="Pairs bootstrap supplémentaires (host:port,...)",
    )
    args = parser.parse_args()

    if args.debug:
        import logging
        logging.getLogger("p2p").setLevel(logging.DEBUG)

    if args.peers:
        import os
        existing = os.environ.get("MVN_BOOTSTRAP_PEERS", "")
        combined = ",".join(filter(None, [existing, args.peers]))
        os.environ["MVN_BOOTSTRAP_PEERS"] = combined
        # Recharger la config
        import importlib, config as cfg
        importlib.reload(cfg)

    node = MarcusVanceNode(enable_api=not args.no_api, debug=args.debug)
    node.run_forever()
