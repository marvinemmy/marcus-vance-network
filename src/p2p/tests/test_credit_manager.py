"""
Tests unitaires pour credit_manager.py — P2P Marcus Vance Network.

Exécuter avec : pytest src/p2p/tests/ -v
"""
import json
import os
import sys
import tempfile
import threading
from pathlib import Path
from unittest.mock import patch, MagicMock

# Ajout au sys.path pour les imports relatifs
_P2P_DIR = Path(__file__).parent.parent
if str(_P2P_DIR) not in sys.path:
    sys.path.insert(0, str(_P2P_DIR))


# ── Fixtures & helpers ─────────────────────────────────────────────────────────

def _make_cm(tmp_path: Path):
    """Crée un CreditManager avec un répertoire de données temporaire."""
    credits_file = tmp_path / "credits.json"
    log_file     = tmp_path / "node.log"

    with patch("config.CREDITS_FILE", credits_file), \
         patch("config.LOG_FILE",     log_file), \
         patch("config.NODE_ID",      "TEST-NODE-001"), \
         patch("credit_manager.CREDITS_FILE", credits_file), \
         patch("credit_manager._HMAC_SECRET", b"test-secret-key"):
        from credit_manager import CreditManager
        return CreditManager(), credits_file


# ── Tests basiques ─────────────────────────────────────────────────────────────

class TestCreditManagerBasics:

    def test_initial_balance_zero(self, tmp_path):
        from credit_manager import CreditManager
        credits_file = tmp_path / "credits.json"
        with patch("credit_manager.CREDITS_FILE", credits_file), \
             patch("credit_manager._HMAC_SECRET", b"test-secret"):
            cm = CreditManager()
        assert cm.balance == 0.0

    def test_earn_for_task(self, tmp_path):
        from credit_manager import CreditManager, CREDIT_PER_TASK
        credits_file = tmp_path / "credits.json"
        with patch("credit_manager.CREDITS_FILE", credits_file), \
             patch("credit_manager._HMAC_SECRET", b"test-secret"):
            cm = CreditManager()
            balance = cm.earn_for_task("task-123")
        assert balance == CREDIT_PER_TASK
        assert cm.balance == CREDIT_PER_TASK

    def test_earn_for_cpu(self, tmp_path):
        from credit_manager import CreditManager, CREDIT_PER_CPU_MINUTE
        credits_file = tmp_path / "credits.json"
        with patch("credit_manager.CREDITS_FILE", credits_file), \
             patch("credit_manager._HMAC_SECRET", b"test-secret"):
            cm = CreditManager()
            cm.earn_for_cpu(10.0)  # 10 minutes CPU
        assert cm.balance == pytest.approx(10.0 * CREDIT_PER_CPU_MINUTE)

    def test_earn_for_bandwidth(self, tmp_path):
        from credit_manager import CreditManager, CREDIT_PER_GB_BANDWIDTH
        credits_file = tmp_path / "credits.json"
        with patch("credit_manager.CREDITS_FILE", credits_file), \
             patch("credit_manager._HMAC_SECRET", b"test-secret"):
            cm = CreditManager()
            cm.earn_for_bandwidth(2.5)  # 2.5 Go
        assert cm.balance == pytest.approx(2.5 * CREDIT_PER_GB_BANDWIDTH)

    def test_spend_success(self, tmp_path):
        from credit_manager import CreditManager
        credits_file = tmp_path / "credits.json"
        with patch("credit_manager.CREDITS_FILE", credits_file), \
             patch("credit_manager._HMAC_SECRET", b"test-secret"):
            cm = CreditManager()
            cm.earn_for_task()
            ok = cm.spend(5.0, "test achat")
        assert ok is True
        assert cm.balance == pytest.approx(10.0 - 5.0)  # CREDIT_PER_TASK=10

    def test_spend_insufficient(self, tmp_path):
        from credit_manager import CreditManager
        credits_file = tmp_path / "credits.json"
        with patch("credit_manager.CREDITS_FILE", credits_file), \
             patch("credit_manager._HMAC_SECRET", b"test-secret"):
            cm = CreditManager()
            ok = cm.spend(100.0, "trop cher")
        assert ok is False
        assert cm.balance == 0.0

    def test_summary(self, tmp_path):
        from credit_manager import CreditManager
        credits_file = tmp_path / "credits.json"
        with patch("credit_manager.CREDITS_FILE", credits_file), \
             patch("credit_manager._HMAC_SECRET", b"test-secret"):
            cm = CreditManager()
            cm.earn_for_task()
            cm.earn_for_task()
            cm.spend(5.0)
            s = cm.summary()
        assert s["transactions"] == 3
        assert s["total_earned"] == pytest.approx(20.0)
        assert s["total_spent"]  == pytest.approx(5.0)
        assert s["balance"]      == pytest.approx(15.0)


# ── Tests HMAC intégrité ───────────────────────────────────────────────────────

class TestHMACIntegrity:

    def test_checksum_written_on_save(self, tmp_path):
        from credit_manager import CreditManager
        credits_file = tmp_path / "credits.json"
        with patch("credit_manager.CREDITS_FILE", credits_file), \
             patch("credit_manager._HMAC_SECRET", b"test-secret"):
            cm = CreditManager()
            cm.earn_for_task()

        data = json.loads(credits_file.read_text(encoding="utf-8"))
        assert "checksum" in data
        assert len(data["checksum"]) == 64  # SHA-256 hex digest

    def test_tamper_detected_on_load(self, tmp_path):
        from credit_manager import CreditManager
        credits_file = tmp_path / "credits.json"
        with patch("credit_manager.CREDITS_FILE", credits_file), \
             patch("credit_manager._HMAC_SECRET", b"test-secret"):
            cm = CreditManager()
            cm.earn_for_task()
            cm.earn_for_task()

        # Tamper avec le balance
        data = json.loads(credits_file.read_text(encoding="utf-8"))
        data["balance"] = 9999.0
        credits_file.write_text(json.dumps(data), encoding="utf-8")

        # Recharger — doit détecter la fraude
        with patch("credit_manager.CREDITS_FILE", credits_file), \
             patch("credit_manager._HMAC_SECRET", b"test-secret"):
            cm2 = CreditManager()
        assert cm2.balance == 0.0  # remis à 0 car tamper détecté

    def test_legacy_file_without_checksum_accepted(self, tmp_path):
        """Les anciens fichiers sans checksum doivent être acceptés (migration)."""
        credits_file = tmp_path / "credits.json"
        legacy = {"balance": 50.0, "total_earned": 50.0, "total_spent": 0.0, "history": []}
        credits_file.write_text(json.dumps(legacy), encoding="utf-8")

        from credit_manager import CreditManager
        with patch("credit_manager.CREDITS_FILE", credits_file), \
             patch("credit_manager._HMAC_SECRET", b"test-secret"):
            cm = CreditManager()
        assert cm.balance == 50.0

    def test_checksum_added_on_first_save_after_legacy(self, tmp_path):
        """Après chargement d'un fichier legacy, la prochaine save ajoute le checksum."""
        credits_file = tmp_path / "credits.json"
        legacy = {"balance": 50.0, "total_earned": 50.0, "total_spent": 0.0, "history": []}
        credits_file.write_text(json.dumps(legacy), encoding="utf-8")

        from credit_manager import CreditManager
        with patch("credit_manager.CREDITS_FILE", credits_file), \
             patch("credit_manager._HMAC_SECRET", b"test-secret"):
            cm = CreditManager()
            cm.earn_for_task()  # déclenche un save

        data = json.loads(credits_file.read_text(encoding="utf-8"))
        assert "checksum" in data


# ── Tests thread-safety ────────────────────────────────────────────────────────

class TestThreadSafety:

    def test_concurrent_earn_no_race_condition(self, tmp_path):
        from credit_manager import CreditManager, CREDIT_PER_TASK
        credits_file = tmp_path / "credits.json"
        with patch("credit_manager.CREDITS_FILE", credits_file), \
             patch("credit_manager._HMAC_SECRET", b"test-secret"):
            cm = CreditManager()
            n_threads = 10
            threads = [threading.Thread(target=cm.earn_for_task) for _ in range(n_threads)]
            for t in threads:
                t.start()
            for t in threads:
                t.join()
            assert cm.balance == pytest.approx(n_threads * CREDIT_PER_TASK)


# ── Tests streak bonus ─────────────────────────────────────────────────────────

class TestStreakBonus:

    def test_no_history_returns_1(self, tmp_path):
        from credit_manager import CreditManager
        credits_file = tmp_path / "credits.json"
        with patch("credit_manager.CREDITS_FILE", credits_file), \
             patch("credit_manager._HMAC_SECRET", b"test-secret"):
            cm = CreditManager()
        assert cm.get_streak_bonus() == 1.0

    def test_single_day_returns_1(self, tmp_path):
        from credit_manager import CreditManager
        credits_file = tmp_path / "credits.json"
        with patch("credit_manager.CREDITS_FILE", credits_file), \
             patch("credit_manager._HMAC_SECRET", b"test-secret"):
            cm = CreditManager()
            cm.earn_for_task()
        assert cm.get_streak_bonus() == 1.0  # < 3 jours → pas de bonus


# ── Tests persistance ──────────────────────────────────────────────────────────

class TestPersistence:

    def test_balance_survives_reload(self, tmp_path):
        from credit_manager import CreditManager
        credits_file = tmp_path / "credits.json"
        with patch("credit_manager.CREDITS_FILE", credits_file), \
             patch("credit_manager._HMAC_SECRET", b"test-secret"):
            cm1 = CreditManager()
            cm1.earn_for_task()
            cm1.earn_for_task()
            expected = cm1.balance

        with patch("credit_manager.CREDITS_FILE", credits_file), \
             patch("credit_manager._HMAC_SECRET", b"test-secret"):
            cm2 = CreditManager()
        assert cm2.balance == pytest.approx(expected)

    def test_atomic_write_via_tmp_file(self, tmp_path):
        """L'écriture passe par un .tmp puis replace — jamais de fichier corrompu."""
        from credit_manager import CreditManager
        credits_file = tmp_path / "credits.json"
        with patch("credit_manager.CREDITS_FILE", credits_file), \
             patch("credit_manager._HMAC_SECRET", b"test-secret"):
            cm = CreditManager()
            cm.earn_for_task()

        tmp_file = credits_file.with_suffix(".tmp")
        assert not tmp_file.exists()  # .tmp nettoyé après replace
        assert credits_file.exists()  # fichier final présent


import pytest
