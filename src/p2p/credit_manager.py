"""
credit_manager.py — Système de crédits du nœud local.

Fonctionnalités :
  - Calcul de crédits basé sur CPU/GPU utilisé et bande passante
  - Persistance dans credits.json avec intégrité HMAC-SHA256
  - Historique des transactions (limité aux 500 dernières)
  - API thread-safe
"""

import hashlib
import hmac
import json
import os
import threading
import time
from dataclasses import dataclass, field, asdict
from typing import Optional

from config import (
    CREDITS_FILE,
    CREDIT_PER_TASK,
    CREDIT_PER_CPU_MINUTE,
    CREDIT_PER_GPU_MINUTE,
    CREDIT_PER_GB_BANDWIDTH,
    CREDIT_PER_CONTRIBUTION_HOUR,
    MAX_CONTRIBUTION_CREDITS_PER_DAY,
    NODE_ID,
)
from logger import get_logger
from config import LOG_FILE

# Clé HMAC dérivée du NODE_ID + secret env (ou fallback hardware-bound)
_HMAC_SECRET = (os.getenv("MVN_CREDITS_SECRET", "") + NODE_ID).encode("utf-8") or b"mvn-fallback-v1"


def _compute_checksum(data: dict) -> str:
    """Calcule le HMAC-SHA256 du contenu des crédits (sans la clé 'checksum')."""
    payload = {k: v for k, v in data.items() if k != "checksum"}
    canonical = json.dumps(payload, sort_keys=True, ensure_ascii=False)
    return hmac.new(_HMAC_SECRET, canonical.encode("utf-8"), hashlib.sha256).hexdigest()


def _verify_checksum(data: dict) -> bool:
    """Retourne True si le checksum est valide.

    Un fichier SANS champ `checksum` est REJETÉ (solde remis à 0) : l'ancien
    comportement « legacy accepté » permettait de forger un solde en écrivant
    `credits.json` sans checksum. Le ledger local n'est qu'un cache ; l'autorité
    des crédits est le serveur (earn_p2p_credits, borné) — perdre un solde local
    non signé est sans gravité, l'accepter est une faille.
    NB limite connue : la clé HMAC dérive de NODE_ID (lisible localement), donc le
    propriétaire du nœud peut recalculer un checksum valide → la confiance réelle
    ne doit JAMAIS reposer sur ce fichier, seulement sur le ledger serveur."""
    stored = data.get("checksum")
    if stored is None:
        return False
    return hmac.compare_digest(stored, _compute_checksum(data))

log = get_logger("p2p.credits", LOG_FILE)

MAX_HISTORY = 500   # entrées conservées dans l'historique

# Marqueur stable identifiant une transaction de CONTRIBUTION (règle 1 crédit/h,
# plafond 10/j). Sert à sommer le gagné du jour pour appliquer le plafond dur.
# Ne jamais modifier : la reconnaissance du plafond dépend de ce préfixe.
_CONTRIB_TAG = "[contrib]"


# ── Modèle d'une transaction ──────────────────────────────────────────────

@dataclass
class Transaction:
    ts:          float
    type:        str    # "earn" | "spend" | "transfer_in" | "transfer_out"
    amount:      float
    reason:      str
    balance_after: float

    def to_dict(self) -> dict:
        return asdict(self)

    @classmethod
    def from_dict(cls, d: dict) -> "Transaction":
        return cls(**d)


# ── Gestionnaire de crédits ───────────────────────────────────────────────

class CreditManager:
    """Gestion thread-safe des crédits du nœud local."""

    def __init__(self) -> None:
        self._balance:     float = 0.0
        self._history:     list[Transaction] = []
        self._total_earned: float = 0.0
        self._total_spent:  float = 0.0
        self._lock = threading.RLock()

        self._load()

    # ── Propriétés publiques ──────────────────────────────────────────────

    @property
    def balance(self) -> float:
        with self._lock:
            return self._balance

    @property
    def total_earned(self) -> float:
        with self._lock:
            return self._total_earned

    @property
    def total_spent(self) -> float:
        with self._lock:
            return self._total_spent

    # ── Méthodes d'accumulation ───────────────────────────────────────────

    def earn_for_task(self, task_id: str = "") -> float:
        """Crédite CREDIT_PER_TASK pour l'exécution d'une tâche."""
        return self._add(CREDIT_PER_TASK, "earn", f"Tâche complétée{' id='+task_id if task_id else ''}")

    def earn_for_cpu(self, cpu_minutes: float) -> float:
        """Crédite selon le temps CPU utilisé (en minutes)."""
        amount = cpu_minutes * CREDIT_PER_CPU_MINUTE
        return self._add(amount, "earn", f"CPU {cpu_minutes:.2f} min")

    def earn_for_gpu(self, gpu_minutes: float) -> float:
        """Crédite selon le temps GPU utilisé (en minutes)."""
        amount = gpu_minutes * CREDIT_PER_GPU_MINUTE
        return self._add(amount, "earn", f"GPU {gpu_minutes:.2f} min")

    def earn_for_bandwidth(self, gb: float) -> float:
        """Crédite selon la bande passante fournie (en Go)."""
        amount = gb * CREDIT_PER_GB_BANDWIDTH
        return self._add(amount, "earn", f"Bande passante {gb:.3f} Go")

    def earn_capped(self, amount: float, reason_detail: str = "") -> float:
        """Crédite `amount` crédits pour une contribution RÉELLE, borné au plafond
        journalier dur (MAX_CONTRIBUTION_CREDITS_PER_DAY, anti-inflation).

        SOURCE UNIQUE DU PLAFOND. `amount` = crédits calculés à partir du TRAVAIL
        réellement effectué (valeur retournée par la tâche : 1/grounding, Go servis,
        Mo stockés…), JAMAIS une durée d'exécution — la durée est falsifiable (un
        nœud peut padder son wall-clock par un sleep pour gonfler ses crédits sans
        fournir de travail utile). Le montant au-delà du plafond du jour est écrêté
        (jamais crédité), pas reporté. Retourne le montant RÉELLEMENT crédité (0.0
        si le plafond du jour est atteint).

        Check + ajout ATOMIQUES sous UN SEUL verrou (sinon TOCTOU : 4 workers
        lisent already=9 et accordent chacun 1 → 11/j). L'écriture passe par
        _add_locked qui NE re-prend PAS le verrou.
        """
        requested = max(0.0, float(amount))
        with self._lock:
            already_today = self._contribution_credits_today_locked()
            remaining_cap = max(0.0, MAX_CONTRIBUTION_CREDITS_PER_DAY - already_today)
            granted = min(requested, remaining_cap)
            if granted <= 0:
                log.info("Plafond contribution atteint (%.2f/%.0f crédits aujourd'hui) — 0 crédité",
                         already_today, MAX_CONTRIBUTION_CREDITS_PER_DAY)
                return 0.0
            suffix = f" {reason_detail}" if reason_detail else ""
            self._add_locked(
                granted, "earn",
                f"{_CONTRIB_TAG} contribution{suffix} "
                f"({already_today + granted:.2f}/{MAX_CONTRIBUTION_CREDITS_PER_DAY:.0f}/j)",
            )
            # Retourne le montant RÉELLEMENT crédité (pas le solde) : contrat cohérent
            # avec le cas plafond (0.0) et avec la docstring.
            return granted

    def earn_for_contribution(self, minutes: float) -> float:
        """RÈGLE EN DUR : 1 crédit / heure de contribution effective, plafond
        10 crédits/jour (= 10 h/jour). Demande Marvin 2026-07-03.

        `minutes` = temps de contribution effective à créditer. Délègue à
        `earn_capped()` (source unique du plafond). Le montant au-delà du plafond
        du jour est écrêté (jamais crédité), pas reporté. Retourne le montant
        RÉELLEMENT crédité (0.0 si le plafond du jour est atteint). Idempotent
        vis-à-vis du plafond : rappeler la méthode ne peut pas dépasser 10 crédits
        de contribution sur une même journée civile.

        NB : le crédit PAR TÂCHE passe désormais par earn_capped(credits_earned)
        côté node.py — la valeur réelle du travail retournée par la tâche, PAS la
        durée d'exécution (falsifiable). Cette méthode reste pour le crédit basé
        sur une durée de contribution mesurée localement de façon fiable.
        """
        minutes = max(0.0, float(minutes))
        amount = (minutes / 60.0) * CREDIT_PER_CONTRIBUTION_HOUR
        return self.earn_capped(amount, reason_detail=f"{minutes:.1f} min")

    def _contribution_credits_today_locked(self) -> float:
        """Somme des crédits de CONTRIBUTION gagnés aujourd'hui, en jour civil UTC.
        À appeler avec self._lock déjà détenu. UTC (pas heure locale) pour que le
        plafond ne soit pas réinitialisable en changeant le fuseau/horloge système
        — cohérent avec la fenêtre UTC du serveur (db/tasks.py)."""
        import datetime as _dt
        today = _dt.datetime.now(_dt.timezone.utc).date()
        total = 0.0
        for tx in self._history:
            if (tx.type == "earn" and tx.amount > 0
                    and tx.reason.startswith(_CONTRIB_TAG)
                    and _dt.datetime.fromtimestamp(tx.ts, _dt.timezone.utc).date() == today):
                total += tx.amount
        return total

    def spend(self, amount: float, reason: str = "") -> bool:
        """
        Débite `amount` crédits.
        Retourne True si le solde était suffisant, False sinon.
        """
        with self._lock:
            if self._balance < amount:
                log.warning("Solde insuffisant : %.2f demandé, %.2f disponible", amount, self._balance)
                return False
        self._add(-abs(amount), "spend", reason or "Dépense")
        return True

    def receive_transfer(self, amount: float, from_node: str) -> float:
        """Reçoit des crédits d'un autre nœud."""
        return self._add(amount, "transfer_in", f"Reçu de {from_node}")

    def send_transfer(self, amount: float, to_node: str) -> bool:
        """Envoie des crédits à un autre nœud."""
        with self._lock:
            if self._balance < amount:
                return False
        self._add(-amount, "transfer_out", f"Envoyé à {to_node}")
        return True

    # ── Statistiques ──────────────────────────────────────────────────────

    def summary(self) -> dict:
        with self._lock:
            return {
                "balance":       round(self._balance, 2),
                "total_earned":  round(self._total_earned, 2),
                "total_spent":   round(self._total_spent, 2),
                "transactions":  len(self._history),
            }

    def history(self, limit: int = 50) -> list[dict]:
        with self._lock:
            return [t.to_dict() for t in self._history[-limit:]]

    def get_streak_bonus(self) -> float:
        """
        Calcule un multiplicateur basé sur la continuité de contribution.
        Examine l'historique pour compter les jours consécutifs où des crédits
        ont été gagnés (type='earn').

        Retourne :
          1.00 — aucun bonus (< 3 jours consécutifs)
          1.10 — 3 à 6 jours consécutifs
          1.25 — 7 à 13 jours consécutifs
          1.50 — 14 jours et plus consécutifs
        """
        import datetime as _dt

        with self._lock:
            history_copy = list(self._history)

        # Collecte les jours distincts où des crédits ont été gagnés
        earn_days: set = set()
        for tx in history_copy:
            if tx.type == "earn" and tx.amount > 0:
                day = _dt.date.fromtimestamp(tx.ts)
                earn_days.add(day)

        if not earn_days:
            return 1.0

        # Compte les jours consécutifs à partir d'aujourd'hui vers le passé
        today      = _dt.date.today()
        streak     = 0
        current    = today

        # Si aujourd'hui n'est pas encore dans l'historique, on accepte hier comme point de départ
        if today not in earn_days:
            current = today - _dt.timedelta(days=1)

        while current in earn_days:
            streak  += 1
            current -= _dt.timedelta(days=1)

        if streak >= 14:
            return 1.5
        if streak >= 7:
            return 1.25
        if streak >= 3:
            return 1.1
        return 1.0

    # ── Interne ───────────────────────────────────────────────────────────

    def _add(self, delta: float, ttype: str, reason: str) -> float:
        with self._lock:
            return self._add_locked(delta, ttype, reason)

    def _add_locked(self, delta: float, ttype: str, reason: str) -> float:
        """Cœur de _add SANS acquérir le verrou (suppose self._lock déjà détenu).
        Permet aux appelants qui font un check+ajout atomiques (plafond de
        contribution) de tenir le verrou sur toute l'opération → pas de TOCTOU."""
        self._balance += delta
        if delta > 0:
            self._total_earned += delta
        else:
            self._total_spent  += abs(delta)

        tx = Transaction(
            ts=time.time(),
            type=ttype,
            amount=round(delta, 4),
            reason=reason,
            balance_after=round(self._balance, 4),
        )
        self._history.append(tx)
        if len(self._history) > MAX_HISTORY:
            self._history = self._history[-MAX_HISTORY:]

        action = "+" if delta >= 0 else ""
        log.info("Credits %s%.2f (%s) solde=%.2f", action, delta, reason, self._balance)
        self._save()
        return self._balance

    def _save(self) -> None:
        try:
            data = {
                "balance":      round(self._balance, 4),
                "total_earned": round(self._total_earned, 4),
                "total_spent":  round(self._total_spent, 4),
                "history":      [t.to_dict() for t in self._history],
            }
            data["checksum"] = _compute_checksum(data)
            # Écriture atomique via fichier temporaire pour éviter la corruption
            tmp = CREDITS_FILE.with_suffix(".tmp")
            tmp.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
            tmp.replace(CREDITS_FILE)
        except Exception as exc:
            log.error("Impossible d'écrire credits.json : %s", exc)

    def _load(self) -> None:
        if not CREDITS_FILE.exists():
            log.debug("credits.json introuvable — solde initialisé à 0")
            return
        try:
            data = json.loads(CREDITS_FILE.read_text(encoding="utf-8"))
            if not _verify_checksum(data):
                log.error(
                    "INTÉGRITÉ credits.json COMPROMISE — checksum invalide. "
                    "Fichier ignoré, solde remis à 0. Vérifiez une manipulation externe."
                )
                return
            self._balance      = float(data.get("balance", 0.0))
            self._total_earned = float(data.get("total_earned", 0.0))
            self._total_spent  = float(data.get("total_spent", 0.0))
            self._history      = [
                Transaction.from_dict(t) for t in data.get("history", [])
            ]
            log.info("Crédits chargés : solde=%.2f, historique=%d tx",
                     self._balance, len(self._history))
        except Exception as exc:
            log.error("Erreur lecture credits.json : %s", exc)
