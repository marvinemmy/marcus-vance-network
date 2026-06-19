"""conftest.py — Configuration pytest pour les tests P2P."""
import sys
from pathlib import Path

# Assure que le dossier p2p est dans le path Python
_P2P_DIR = Path(__file__).parent.parent
if str(_P2P_DIR) not in sys.path:
    sys.path.insert(0, str(_P2P_DIR))
