"""
Tests unitaires pour config.py — hw_fingerprint et NODE_ID.

Exécuter avec : pytest src/p2p/tests/ -v
"""
import os
import sys
import tempfile
from pathlib import Path
from unittest.mock import patch

_P2P_DIR = Path(__file__).parent.parent
if str(_P2P_DIR) not in sys.path:
    sys.path.insert(0, str(_P2P_DIR))


class TestHwFingerprint:

    def test_fingerprint_is_hex_string(self):
        from config import _hw_fingerprint
        fp = _hw_fingerprint()
        assert isinstance(fp, str)
        assert len(fp) == 16
        assert all(c in "0123456789ABCDEF" for c in fp)

    def test_fingerprint_stable(self):
        """La même machine génère toujours la même empreinte."""
        from config import _hw_fingerprint
        fp1 = _hw_fingerprint()
        fp2 = _hw_fingerprint()
        assert fp1 == fp2

    def test_fingerprint_written_to_file(self, tmp_path):
        """get_node_id() écrit l'empreinte dans hw_fingerprint.txt."""
        node_id_file = tmp_path / "node_id.txt"
        hw_fp_file   = tmp_path / "hw_fingerprint.txt"

        with patch("config.NODE_ID_FILE", node_id_file), \
             patch("config.HW_FINGERPRINT_FILE", hw_fp_file):
            from config import get_node_id
            get_node_id()

        assert hw_fp_file.exists()
        content = hw_fp_file.read_text().strip()
        assert len(content) == 16

    def test_node_id_format(self, tmp_path):
        """NODE_ID nouvellement créé = MVN-<HW_16>-<RANDOM_6>."""
        node_id_file = tmp_path / "node_id.txt"
        hw_fp_file   = tmp_path / "hw_fingerprint.txt"

        with patch("config.NODE_ID_FILE", node_id_file), \
             patch("config.HW_FINGERPRINT_FILE", hw_fp_file):
            import importlib
            import config
            # Reset du fichier pour forcer la création
            node_id_file.unlink(missing_ok=True)
            nid = config.get_node_id()

        assert nid.startswith("MVN-")
        parts = nid.split("-")
        assert len(parts) == 3
        assert len(parts[1]) == 16  # hw fingerprint
        assert len(parts[2]) == 6   # random suffix

    def test_existing_node_id_preserved(self, tmp_path):
        """Un NODE_ID existant n'est pas écrasé lors d'un rechargement."""
        node_id_file = tmp_path / "node_id.txt"
        hw_fp_file   = tmp_path / "hw_fingerprint.txt"
        existing     = "MVN-ABCDEF1234567890-AABBCC"
        node_id_file.write_text(existing)

        with patch("config.NODE_ID_FILE", node_id_file), \
             patch("config.HW_FINGERPRINT_FILE", hw_fp_file):
            from config import get_node_id
            result = get_node_id()

        assert result == existing


class TestHwSecret:

    def test_fingerprint_changes_with_secret(self):
        """Des secrets différents donnent des empreintes différentes."""
        from config import _hw_fingerprint
        fp1 = None
        fp2 = None
        with patch("config._HW_SECRET", b"secret-a"):
            fp1 = _hw_fingerprint()
        with patch("config._HW_SECRET", b"secret-b"):
            fp2 = _hw_fingerprint()
        assert fp1 != fp2
