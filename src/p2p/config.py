"""
config.py — Configuration centralisée du nœud P2P Marcus Vance Network.
Toutes les constantes et paramètres configurables sont ici.
"""

import os
import uuid
from pathlib import Path

# ── Répertoire de données ──────────────────────────────────────────────────
DATA_DIR = Path(os.environ.get("MVN_DATA_DIR", Path(__file__).parent / "data"))
DATA_DIR.mkdir(parents=True, exist_ok=True)

PEERS_FILE     = DATA_DIR / "peers.json"
CREDITS_FILE   = DATA_DIR / "credits.json"
STATUS_FILE    = DATA_DIR / "network_status.json"
LOG_FILE       = DATA_DIR / "node.log"

# ── CDN P2P Cycle 4 ────────────────────────────────────────────────────────
CHUNKS_DIR  = DATA_DIR / "chunks"
CHUNKS_DIR.mkdir(parents=True, exist_ok=True)
MAX_CHUNK_STORAGE_MB = int(os.environ.get("MVN_MAX_CHUNK_MB", 512))  # quota disque CDN

# ── Identité du nœud ──────────────────────────────────────────────────────
NODE_ID_FILE = DATA_DIR / "node_id.txt"

def get_node_id() -> str:
    """Retourne l'ID stable du nœud (créé une fois, persisté sur disque)."""
    if NODE_ID_FILE.exists():
        return NODE_ID_FILE.read_text().strip()
    nid = f"MVN-{uuid.uuid4().hex[:12].upper()}"
    NODE_ID_FILE.write_text(nid)
    return nid

NODE_ID = get_node_id()

# ── Réseau ─────────────────────────────────────────────────────────────────
API_HOST            = os.environ.get("MVN_API_HOST", "0.0.0.0")
API_PORT            = int(os.environ.get("MVN_API_PORT", 9000))
P2P_PORT            = int(os.environ.get("MVN_P2P_PORT", 9001))

HEARTBEAT_INTERVAL  = int(os.environ.get("MVN_HEARTBEAT_SEC", 30))   # secondes
RECONNECT_INTERVAL  = int(os.environ.get("MVN_RECONNECT_SEC", 60))   # secondes
PEER_TIMEOUT        = int(os.environ.get("MVN_PEER_TIMEOUT_SEC", 120))  # considéré mort après N sec sans heartbeat
MONITOR_INTERVAL    = int(os.environ.get("MVN_MONITOR_SEC", 30))     # secondes

# ── Pairs bootstrap (seeds) ────────────────────────────────────────────────
BOOTSTRAP_PEERS = [
    p.strip()
    for p in os.environ.get("MVN_BOOTSTRAP_PEERS", "").split(",")
    if p.strip()
]

# ── Crédits ────────────────────────────────────────────────────────────────
CREDIT_PER_TASK          = int(os.environ.get("MVN_CREDIT_PER_TASK", 10))
CREDIT_PER_CPU_MINUTE    = float(os.environ.get("MVN_CREDIT_PER_CPU_MIN", 2.5))
CREDIT_PER_GPU_MINUTE    = float(os.environ.get("MVN_CREDIT_PER_GPU_MIN", 15.0))
CREDIT_PER_GB_BANDWIDTH  = float(os.environ.get("MVN_CREDIT_PER_GB_BW", 1.0))

# ── Localisation simulée (pour les stats géo) ──────────────────────────────
GEO_COUNTRY  = os.environ.get("MVN_GEO_COUNTRY", "France")
GEO_FLAG     = os.environ.get("MVN_GEO_FLAG", "🇫🇷")

# ── Sécurité — signature des tâches ───────────────────────────────────────
# Clé secrète HMAC-SHA256 pour signer/vérifier les tasks.
# Laisser vide = backward-compatible (pas de vérification).
TASK_SIGNING_SECRET = os.getenv("TASK_SIGNING_SECRET", "")

# ── Pairs — éviction ───────────────────────────────────────────────────────
# Délai en heures avant qu'un pair inactif soit retiré définitivement.
PEER_EVICTION_HOURS = int(os.getenv("PEER_EVICTION_HOURS", "72"))

# ── Inférence Élise locale ─────────────────────────────────────────────────
# Chemin vers le modèle GGUF Q4_K_M d'Élise (~4.5 GB).
# Laisser vide ou absent = nœud en mode relais uniquement (pas d'inférence locale).
# Générer le GGUF : bash EliseFinetune/convert_to_gguf.sh
ELISE_MODEL_PATH = os.environ.get(
    "MVN_ELISE_MODEL_PATH",
    str(DATA_DIR / "elise_q4.gguf"),
)

# ── Sécurité API REST ──────────────────────────────────────────────────────
# Clé secrète pour protéger les endpoints sensibles de l'API REST (port 9000).
# Laisser vide = pas d'authentification (comportement actuel, rétrocompatible).
# Exemple: MVN_API_SECRET=your-secret curl -H "Authorization: Bearer your-secret" http://localhost:9000/api/credits
API_SECRET = os.environ.get("MVN_API_SECRET", "")
