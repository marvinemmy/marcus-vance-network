"""
task_manager.py — File de tâches distribuées du réseau P2P.

Améliorations v2 :
  - Pool de workers (NUM_WORKERS threads parallèles)
  - Timeout par tâche (TASK_TIMEOUT secondes)
  - Retry automatique sur échec (MAX_RETRIES fois)
  - Nettoyage automatique de l'historique (MAX_HISTORY tâches)

Améliorations v3 :
  - Persistance SQLite (data/tasks.db) : les tâches "pending" survivent aux crashs
  - Recharge automatique des tâches pending au démarrage
  - Mise à jour DB à chaque changement de statut
  - Méthode cleanup_old_tasks(days=7) pour purger les anciennes tâches terminées
"""

import os
import uuid
import time
import hmac
import hashlib
import json
import sqlite3
import threading
import concurrent.futures
from dataclasses import dataclass, field, asdict
from typing import Optional, Callable

from logger import get_logger
from config import LOG_FILE, TASK_SIGNING_SECRET, NODE_ID, DATA_DIR

log = get_logger("p2p.tasks", LOG_FILE)

NUM_WORKERS  = int(os.getenv("MVN_TASK_WORKERS",  "4"))   # threads parallèles
TASK_TIMEOUT = int(os.getenv("MVN_TASK_TIMEOUT",  "60"))  # secondes max par tâche
MAX_RETRIES  = int(os.getenv("MVN_TASK_RETRIES",  "2"))   # tentatives avant abandon
MAX_HISTORY  = int(os.getenv("MVN_TASK_HISTORY",  "500")) # tâches en mémoire
RETRY_DELAY_BASE = float(os.getenv("MVN_TASK_RETRY_DELAY", "2.0"))  # secondes backoff initial
RETRY_DELAY_MAX  = float(os.getenv("MVN_TASK_RETRY_MAX",   "60"))   # plafond du backoff (garde-fou)


def retry_delay(retry_count: int) -> float:
    """
    Calcule le délai de backoff exponentiel avant une nouvelle tentative.

    Renvoie ``RETRY_DELAY_BASE * 2**(retry_count - 1)``, borné à
    ``RETRY_DELAY_MAX`` (garde-fou contre une attente déraisonnable si
    ``MAX_RETRIES`` venait à augmenter). Pour ``retry_count <= 0`` (cas
    dégénéré), renvoie le délai de base ``RETRY_DELAY_BASE``.

    Fonction PURE : aucun effet de bord, testable isolément.
    """
    if retry_count <= 0:
        return RETRY_DELAY_BASE
    return min(RETRY_DELAY_BASE * (2 ** (retry_count - 1)), RETRY_DELAY_MAX)

# ── Persistance SQLite ────────────────────────────────────────────────────
TASKS_DB_PATH = DATA_DIR / "tasks.db"


def _get_db_conn() -> sqlite3.Connection:
    """Retourne une connexion SQLite avec row_factory dict-like."""
    conn = sqlite3.connect(str(TASKS_DB_PATH))
    conn.row_factory = sqlite3.Row
    return conn


def _init_db() -> None:
    """Crée la table tasks si elle n'existe pas encore."""
    with _get_db_conn() as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS tasks (
                id          TEXT PRIMARY KEY,
                type        TEXT NOT NULL,
                payload     TEXT NOT NULL DEFAULT '{}',
                status      TEXT NOT NULL DEFAULT 'pending',
                created_at  REAL NOT NULL,
                result      TEXT,
                error       TEXT
            )
        """)

# ── Signature HMAC-SHA256 des tâches ─────────────────────────────────────

def sign_task(task_dict: dict, node_id: str, secret: str) -> str:
    """
    Génère une signature HMAC-SHA256 pour une tâche.
    Le message signé est : "<node_id>:<task_id>:<task_type>"
    Accepte la clé 'type' (dict interne) ou 'task_type' (dict API externe).
    """
    task_type = task_dict.get("task_type") or task_dict.get("type", "generic")
    msg = f"{node_id}:{task_dict['task_id']}:{task_type}".encode()
    return hmac.new(secret.encode(), msg, hashlib.sha256).hexdigest()


def verify_task_signature(task_dict: dict, node_id: str, secret: str) -> bool:
    """
    Vérifie la signature HMAC-SHA256 d'une tâche.
    Retourne True si la signature est valide, False sinon.
    """
    expected = sign_task(task_dict, node_id, secret)
    actual   = task_dict.get("signature", "")
    return hmac.compare_digest(expected, actual)


# ── Statuts possibles ─────────────────────────────────────────────────────
class UnsupportedTaskType(Exception):
    """Ce nœud ne sait PAS exécuter ce type de tâche.

    Distincte d'une erreur transitoire : réessayer ne changera rien, donc on
    échoue tout de suite au lieu de brûler MAX_RETRIES tentatives avec backoff.
    Surtout, on le DIT — l'ancienne version renvoyait `{"status": "ok", ...}`
    pour l'inférence texte, la transcription et les types inconnus : un nœud
    incapable enregistrait un SUCCÈS fictif (audit P2P 2026-07-19).
    """


STATUS_PENDING    = "pending"
STATUS_PROCESSING = "processing"
STATUS_DONE       = "done"
STATUS_FAILED     = "failed"


# ── Modèle d'une tâche ────────────────────────────────────────────────────

@dataclass
class Task:
    task_id:    str   = field(default_factory=lambda: uuid.uuid4().hex[:16])
    type:       str   = "generic"
    payload:    dict  = field(default_factory=dict)
    status:     str   = STATUS_PENDING
    submitted_at: float = field(default_factory=time.time)
    started_at:   Optional[float] = None
    finished_at:  Optional[float] = None
    result:     Optional[dict] = None
    error:      Optional[str]  = None
    retry_count: int = 0
    signature:  str   = ""   # HMAC-SHA256, vide si secret non configuré

    @property
    def duration_sec(self) -> Optional[float]:
        if self.started_at and self.finished_at:
            return round(self.finished_at - self.started_at, 3)
        return None

    def to_dict(self) -> dict:
        d = asdict(self)
        d["duration_sec"] = self.duration_sec
        return d


# ── Gestionnaire de tâches ────────────────────────────────────────────────

class TaskManager:
    """
    File FIFO de tâches avec pool de workers parallèles.
    Appelle `on_complete(task, credits_earned)` une fois la tâche finie.
    """

    def __init__(self, on_complete: Optional[Callable[[Task, float], None]] = None) -> None:
        self._tasks: dict[str, Task] = {}
        self._queue: list[str]       = []   # FIFO d'IDs en attente
        self._lock  = threading.RLock()
        self._cond  = threading.Condition(self._lock)
        self._stop  = threading.Event()
        self._on_complete = on_complete

        # Initialiser la base SQLite et recharger les tâches pending
        _init_db()
        self._reload_pending_from_db()

        # Pool de workers
        self._workers: list[threading.Thread] = []
        for i in range(NUM_WORKERS):
            t = threading.Thread(
                target=self._worker_loop, daemon=True, name=f"task-worker-{i}"
            )
            t.start()
            self._workers.append(t)

    # ── Persistance SQLite ────────────────────────────────────────────────

    def _reload_pending_from_db(self) -> None:
        """Recharge les tâches en statut 'pending' depuis la DB au démarrage."""
        try:
            with _get_db_conn() as conn:
                rows = conn.execute(
                    "SELECT id, type, payload, created_at FROM tasks WHERE status = 'pending' ORDER BY created_at ASC"
                ).fetchall()
            count = 0
            for row in rows:
                task = Task(
                    task_id      = row["id"],
                    type         = row["type"],
                    payload      = json.loads(row["payload"]),
                    status       = STATUS_PENDING,
                    submitted_at = row["created_at"],
                )
                self._tasks[task.task_id] = task
                self._queue.append(task.task_id)
                count += 1
            if count:
                log.info("SQLite: %d tâches pending rechargées depuis tasks.db", count)
        except Exception as exc:
            log.error("Erreur rechargement tâches SQLite : %s", exc)

    def _db_upsert_task(self, task: Task) -> None:
        """Insère ou met à jour une tâche dans la DB (utilisé à chaque changement de statut)."""
        try:
            with _get_db_conn() as conn:
                conn.execute("""
                    INSERT INTO tasks (id, type, payload, status, created_at, result, error)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        status     = excluded.status,
                        result     = excluded.result,
                        error      = excluded.error
                """, (
                    task.task_id,
                    task.type,
                    json.dumps(task.payload),
                    task.status,
                    task.submitted_at,
                    json.dumps(task.result) if task.result is not None else None,
                    task.error,
                ))
        except Exception as exc:
            log.warning("Erreur persistance SQLite (tâche %s) : %s", task.task_id, exc)

    def cleanup_old_tasks(self, days: int = 7) -> int:
        """
        Supprime de la DB les tâches terminées (done/failed) de plus de N jours.
        Retourne le nombre de tâches supprimées.
        """
        cutoff = time.time() - days * 86400
        try:
            with _get_db_conn() as conn:
                cur = conn.execute(
                    "DELETE FROM tasks WHERE status IN ('done', 'failed') AND created_at < ?",
                    (cutoff,)
                )
                deleted = cur.rowcount
            if deleted:
                log.info("SQLite cleanup: %d tâches anciennes supprimées (>%d jours)", deleted, days)
            return deleted
        except Exception as exc:
            log.error("Erreur cleanup SQLite : %s", exc)
            return 0

    # ── API publique ──────────────────────────────────────────────────────

    def submit(self, task_type: str = "generic", payload: dict | None = None) -> Task:
        task = Task(type=task_type, payload=payload or {})
        # Signe automatiquement si le secret est configuré
        if TASK_SIGNING_SECRET:
            task.signature = sign_task(task.to_dict(), NODE_ID, TASK_SIGNING_SECRET)
        # Persiste dans la DB avant d'enqueue (survivra aux crashs)
        self._db_upsert_task(task)
        with self._cond:
            self._tasks[task.task_id] = task
            self._queue.append(task.task_id)
            self._cond.notify()
        log.info("Tâche soumise : %s (type=%s)", task.task_id, task_type)
        self._maybe_cleanup()
        return task

    def get_task(self, task_id: str) -> Optional[Task]:
        with self._lock:
            return self._tasks.get(task_id)

    def all_tasks(self, limit: int = 100) -> list[Task]:
        with self._lock:
            tasks = list(self._tasks.values())
        tasks.sort(key=lambda t: t.submitted_at, reverse=True)
        return tasks[:limit]

    def stats(self) -> dict:
        with self._lock:
            all_t = list(self._tasks.values())
        return {
            "tasks_completed":  sum(1 for t in all_t if t.status == STATUS_DONE),
            "tasks_pending":    sum(1 for t in all_t if t.status == STATUS_PENDING),
            "tasks_processing": sum(1 for t in all_t if t.status == STATUS_PROCESSING),
            "tasks_failed":     sum(1 for t in all_t if t.status == STATUS_FAILED),
            "total_tasks":      len(all_t),
            "workers":          NUM_WORKERS,
        }

    def stop(self) -> None:
        self._stop.set()
        with self._cond:
            self._cond.notify_all()

    # ── Worker pool ───────────────────────────────────────────────────────

    def _worker_loop(self) -> None:
        while not self._stop.is_set():
            with self._cond:
                while not self._queue and not self._stop.is_set():
                    self._cond.wait(timeout=5)
                if self._stop.is_set():
                    break
                task_id = self._queue.pop(0)
                task    = self._tasks.get(task_id)

            if task is None:
                continue
            self._process(task)

    def _process(self, task: Task) -> None:
        # Vérifie la signature HMAC si le secret est configuré
        if TASK_SIGNING_SECRET:
            if not verify_task_signature(task.to_dict(), NODE_ID, TASK_SIGNING_SECRET):
                log.warning("Tâche %s REJETÉE — signature HMAC invalide", task.task_id)
                task.status      = STATUS_FAILED
                task.error       = "Signature HMAC invalide"
                task.finished_at = time.time()
                self._db_upsert_task(task)
                if self._on_complete:
                    try:
                        self._on_complete(task, 0.0)
                    except Exception as exc:
                        log.warning("Callback on_complete échoué : %s", exc)
                return

        task.status     = STATUS_PROCESSING
        task.started_at = time.time()
        self._db_upsert_task(task)
        log.info("Traitement tâche %s (type=%s, tentative=%d)",
                 task.task_id, task.type, task.retry_count + 1)

        credits_earned = 0.0
        try:
            # Exécution avec timeout dans un thread dédié
            with concurrent.futures.ThreadPoolExecutor(max_workers=1) as ex:
                future = ex.submit(self._execute, task)
                try:
                    result, credits_earned = future.result(timeout=TASK_TIMEOUT)
                except concurrent.futures.TimeoutError:
                    future.cancel()
                    raise TimeoutError(f"Timeout après {TASK_TIMEOUT}s")

            task.result      = result
            task.status      = STATUS_DONE
            task.finished_at = time.time()
            self._db_upsert_task(task)
            log.info("Tâche %s terminée en %.2fs — crédits=%.2f",
                     task.task_id, task.duration_sec, credits_earned)

        except UnsupportedTaskType as exc:
            # Incapacité DÉFINITIVE : aucun retry n'y changera quoi que ce soit.
            # On échoue franchement et immédiatement, avec la raison.
            task.error       = str(exc)
            task.status      = STATUS_FAILED
            task.finished_at = time.time()
            self._db_upsert_task(task)
            log.error("Tâche %s REFUSÉE (type non supporté) : %s", task.task_id, exc)

        except Exception as exc:
            task.error = str(exc)
            if task.retry_count < MAX_RETRIES:
                task.retry_count += 1
                task.status       = STATUS_PENDING
                task.started_at   = None
                task.finished_at  = None
                task.error        = None
                self._db_upsert_task(task)
                delay = retry_delay(task.retry_count)  # backoff exponentiel (fonction pure)
                log.warning("Tâche %s échouée, retry %d/%d dans %.1fs : %s",
                            task.task_id, task.retry_count, MAX_RETRIES, delay, exc)
                time.sleep(delay)
                with self._cond:
                    self._queue.append(task.task_id)
                    self._cond.notify()
                return
            else:
                task.status      = STATUS_FAILED
                task.finished_at = time.time()
                self._db_upsert_task(task)
                log.error("Tâche %s ABANDONNÉE après %d tentatives : %s",
                          task.task_id, task.retry_count + 1, exc)

        if self._on_complete:
            try:
                self._on_complete(task, credits_earned)
            except Exception as exc:
                log.warning("Callback on_complete échoué : %s", exc)

    def _execute(self, task: Task) -> tuple[dict, float]:
        """
        Exécution de la tâche.
        Gère les tâches standard + CDN (chunk_store / chunk_retrieve / chunk_delete).
        """
        ttype   = task.type
        payload = task.payload

        if ttype == "gui_grounding":
            # VRAI travail d'Élise : {capture, objectif} -> {coordonnées, action}.
            # C'est la charge utile que les nœuds attendaient (cf. CLAUDE.md §5).
            return self._execute_gui_grounding(payload)

        if ttype == "inference":
            # L'ancienne version DORMAIT puis renvoyait `{"status": "ok", ...}` avec un
            # texte bidon. Elle ne créditait rien (bien), mais côté serveur la tâche
            # passait `completed` et le nœud gagnait un point de fiabilité pour un
            # travail jamais fait. Un nœud qui ne sait pas faire doit le DIRE.
            raise UnsupportedTaskType(
                "inference : aucun moteur d'inférence texte n'est câblé sur ce nœud. "
                "Utilise `gui_grounding` (réel) ou branche un backend texte."
            )

        if ttype == "bandwidth":
            gb = float(payload.get("gb", 0.01))
            time.sleep(0.1)
            return {"status": "ok", "bytes_served": int(gb * 1e9)}, gb * 1.0

        if ttype == "transcription":
            # Idem : `[transcription simulée]` renvoyé en `status: ok` était indiscernable
            # d'une vraie transcription pour tout consommateur en aval.
            raise UnsupportedTaskType(
                "transcription : aucun moteur ASR n'est câblé sur ce nœud."
            )

        # ── CDN Cycle 4 ──────────────────────────────────────────────────────

        if ttype == "chunk_store":
            return self._execute_chunk_store(payload)

        if ttype == "chunk_retrieve":
            return self._execute_chunk_retrieve(payload)

        if ttype == "chunk_delete":
            return self._execute_chunk_delete(payload)

        # Type de tâche inconnu : on refuse explicitement au lieu de renvoyer
        # `{"status": "ok", "unhandled": True}` — un `status: ok` sur du travail
        # jamais exécuté est exactement la panne que cet audit traque.
        raise UnsupportedTaskType(f"type de tâche non géré par ce nœud : {ttype!r}")

    def _execute_gui_grounding(self, payload: dict) -> tuple[dict, float]:
        """
        Grounding visuel d'Élise : localise OÙ agir sur un screenshot.

        payload attendu :
            image_png_b64 : str  — screenshot PNG encodé base64
            objective     : str  — objectif en langage naturel
            width, height : int  — dimensions réelles du screenshot (px)
            backend       : str  — optionnel ("claude" | "stub" | "local")

        Retourne {found, x, y, action, confidence, reasoning} + un crédit modeste
        par grounding RÉELLEMENT servi (≠ inférence simulée qui crédite 0).

        Dépendance : le module `perception` d'elise_core. Sur un nœud, ajouter
        elise_core au PYTHONPATH (ou vendoriser perception/). Tant qu'il manque,
        on échoue clairement plutôt que de simuler.
        """
        import base64

        try:
            from perception import ground  # elise_core/perception
        except ImportError as exc:
            raise RuntimeError(
                "gui_grounding indisponible : module `perception` introuvable. "
                "Ajoute elise_core au PYTHONPATH sur ce nœud."
            ) from exc

        b64 = payload.get("image_png_b64", "")
        objective = payload.get("objective", "")
        width  = int(payload.get("width", 0))
        height = int(payload.get("height", 0))
        if not b64 or not objective or width <= 0 or height <= 0:
            raise ValueError("gui_grounding : image_png_b64/objective/width/height requis")

        image_png = base64.b64decode(b64)
        result = ground(
            image_png, objective, (width, height),
            backend=payload.get("backend"),
        )

        # 1 crédit par étape de grounding réellement calculée. Le grounding est la
        # charge utile facturable de la flotte ; on ne paie que le vrai calcul.
        credits = 1.0
        out = result.to_dict()
        out["status"] = "ok"
        log.info("gui_grounding servi : found=%s (%d,%d) conf=%.2f",
                 result.found, result.x, result.y, result.confidence)
        return out, credits

    def _execute_chunk_store(self, payload: dict) -> tuple[dict, float]:
        """Stocke un chunk sur le disque local du nœud."""
        import hashlib
        from config import CHUNKS_DIR, MAX_CHUNK_STORAGE_MB

        cid      = payload.get("cid", "")
        hex_data = payload.get("data", "")
        if not cid or len(cid) != 64 or not hex_data:
            raise ValueError("chunk_store: cid ou data manquant")

        # Vérifier le quota disque
        used_mb = sum(f.stat().st_size for f in CHUNKS_DIR.iterdir() if f.is_file()) / 1_048_576
        if used_mb > MAX_CHUNK_STORAGE_MB:
            raise ValueError(f"Quota CDN dépassé ({used_mb:.0f}/{MAX_CHUNK_STORAGE_MB} MB)")

        data = bytes.fromhex(hex_data)

        # Vérifier l'intégrité du chunk
        actual_cid = hashlib.sha256(data).hexdigest()
        if actual_cid != cid:
            raise ValueError(f"chunk_store: CID mismatch ({actual_cid[:8]} != {cid[:8]})")

        chunk_path = CHUNKS_DIR / f"{cid}.bin"
        chunk_path.write_bytes(data)
        credits = len(data) / 1_048_576 * 0.5  # 0.5 crédit / MB stocké
        log.info("CDN chunk stocké : %s (%d bytes)", cid[:12], len(data))
        return {"status": "ok", "cid": cid, "size": len(data)}, credits

    def _execute_chunk_retrieve(self, payload: dict) -> tuple[dict, float]:
        """Lit un chunk depuis le disque et retourne ses données (hex)."""
        from config import CHUNKS_DIR

        cid = payload.get("cid", "")
        if not cid or len(cid) != 64:
            raise ValueError("chunk_retrieve: cid invalide")

        chunk_path = CHUNKS_DIR / f"{cid}.bin"
        if not chunk_path.exists():
            raise FileNotFoundError(f"Chunk {cid[:12]}... introuvable sur ce nœud")

        data = chunk_path.read_bytes()
        credits = len(data) / 1_048_576 * 1.0  # 1 crédit / MB servi
        log.info("CDN chunk récupéré : %s (%d bytes)", cid[:12], len(data))
        return {"status": "ok", "cid": cid, "data": data.hex(), "size": len(data)}, credits

    def _execute_chunk_delete(self, payload: dict) -> tuple[dict, float]:
        """Supprime un chunk du disque local."""
        from config import CHUNKS_DIR

        cid = payload.get("cid", "")
        if not cid or len(cid) != 64:
            raise ValueError("chunk_delete: cid invalide")

        chunk_path = CHUNKS_DIR / f"{cid}.bin"
        if chunk_path.exists():
            chunk_path.unlink()
            log.info("CDN chunk supprimé : %s", cid[:12])
        return {"status": "ok", "cid": cid}, 0.0

    # ── Nettoyage de l'historique ─────────────────────────────────────────

    def _maybe_cleanup(self) -> None:
        """Retire les tâches terminées les plus anciennes si > MAX_HISTORY."""
        with self._lock:
            if len(self._tasks) <= MAX_HISTORY:
                return
            finished = sorted(
                [t for t in self._tasks.values()
                 if t.status in (STATUS_DONE, STATUS_FAILED)],
                key=lambda t: t.finished_at or 0,
            )
            to_remove = len(self._tasks) - MAX_HISTORY
            for task in finished[:to_remove]:
                del self._tasks[task.task_id]
        log.debug("Nettoyage historique : %d tâches retirées", to_remove)
