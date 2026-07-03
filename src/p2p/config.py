"""
config.py — Configuration centralisée du nœud P2P Marcus Vance Network.
Toutes les constantes et paramètres configurables sont ici.
"""

import hashlib
import hmac
import os
import socket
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
NODE_ID_FILE      = DATA_DIR / "node_id.txt"
HW_FINGERPRINT_FILE = DATA_DIR / "hw_fingerprint.txt"

# Clé secrète pour l'empreinte matérielle (déployée via variable d'env en production)
_HW_SECRET = os.getenv("MVN_HW_SECRET", "mvn-hw-v1").encode()


def _hw_fingerprint() -> str:
    """Empreinte matérielle stable basée sur MAC + hostname.

    Résistante aux copies de node_id.txt : un faux nœud sur une autre machine
    produira une empreinte différente, détectable lors de la sync Supabase.
    """
    try:
        mac = uuid.getnode()
        hostname = socket.gethostname()
        raw = f"{mac}:{hostname}".encode()
        digest = hmac.new(_HW_SECRET, raw, hashlib.sha256).hexdigest()[:16].upper()
        return digest
    except Exception:
        return "UNKNOWN"


def get_node_id() -> str:
    """Retourne l'ID stable du nœud, ancré à l'empreinte matérielle.

    Format : MVN-<HW_FINGERPRINT>-<RANDOM_SUFFIX>
    L'empreinte matérielle est persistée séparément pour détection Sybil côté serveur.
    """
    hw = _hw_fingerprint()
    HW_FINGERPRINT_FILE.write_text(hw)  # toujours réécrire (reflète le hw actuel)

    if NODE_ID_FILE.exists():
        existing = NODE_ID_FILE.read_text().strip()
        # Migration : ancien format sans empreinte → garder l'id mais enregistrer le hw
        return existing

    nid = f"MVN-{hw}-{uuid.uuid4().hex[:6].upper()}"
    NODE_ID_FILE.write_text(nid)
    return nid

NODE_ID = get_node_id()

# ── Réseau ─────────────────────────────────────────────────────────────────
# Défaut loopback : l'API REST du nœud (crédits, tâches, /api/infer) ne doit PAS
# être exposée au LAN/Internet sans auth. Mettre MVN_API_HOST=0.0.0.0 explicitement
# (et MVN_API_SECRET non vide) pour une exposition réseau volontaire.
API_HOST            = os.environ.get("MVN_API_HOST", "127.0.0.1")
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

# Pairs-graine configurables (en plus de la découverte LAN).
# Format : liste séparée par virgules, chaque entrée "host:port" ou
# "node_id@host:port" (port par défaut = P2P_PORT). Ex. :
#   MVN_SEED_PEERS="seed1@1.2.3.4:9001,5.6.7.8"
SEED_PEERS = os.getenv("MVN_SEED_PEERS", "")

# ── Crédits ────────────────────────────────────────────────────────────────
CREDIT_PER_TASK          = int(os.environ.get("MVN_CREDIT_PER_TASK", 10))
CREDIT_PER_CPU_MINUTE    = float(os.environ.get("MVN_CREDIT_PER_CPU_MIN", 2.5))
CREDIT_PER_GPU_MINUTE    = float(os.environ.get("MVN_CREDIT_PER_GPU_MIN", 15.0))
CREDIT_PER_GB_BANDWIDTH  = float(os.environ.get("MVN_CREDIT_PER_GB_BW", 1.0))

# ── RÈGLE EN DUR (demande Marvin 2026-07-03) ────────────────────────────────
# Chaque nœud gagne 1 crédit par heure de contribution EFFECTIVE, plafonné à
# 10 heures par jour → 10 crédits/jour MAX issus de la contribution.
# VOLONTAIREMENT non surchargeable par variable d'environnement : c'est une
# règle d'équité du réseau (anti-inflation, anti-triche), donc figée dans le code.
CREDIT_PER_CONTRIBUTION_HOUR      = 1.0
MAX_CONTRIBUTION_HOURS_PER_DAY    = 10
MAX_CONTRIBUTION_CREDITS_PER_DAY  = CREDIT_PER_CONTRIBUTION_HOUR * MAX_CONTRIBUTION_HOURS_PER_DAY  # = 10.0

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
