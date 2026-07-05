"""
node_api.py — Serveur HTTP REST local du nœud P2P (port 9000).

Améliorations v2 :
  - Cache des stats avec TTL de 10 s (évite de tout recalculer à chaque appel)
  - Limite de taille sur le corps des requêtes POST (64 KB)
  - Rate limiting par IP pour les soumissions de tâches (10 req/min)

── Authentification (durcie — audit AUDIT-360) ──────────────────────────────
Modèle « fail-closed » sur les endpoints d'écriture/sensibles :

  - Appels en **loopback** (127.0.0.1 / ::1) : autorisés sans token. C'est le
    design actuel (l'API n'écoute qu'en 127.0.0.1 par défaut, cf. config.API_HOST).
  - Appels **non-loopback** (LAN/Internet) : un token Bearer valide est OBLIGATOIRE.
      * Le token est comparé à temps constant (hmac.compare_digest).
      * Si MVN_API_SECRET n'est PAS configuré → l'appel distant est REFUSÉ (401).
        On ne « tombe » jamais en accès ouvert : pas de secret = pas d'accès distant.

Le secret vient EXCLUSIVEMENT de l'environnement (MVN_API_SECRET), jamais en dur.
Exemple : MVN_API_SECRET=xxx curl -H "Authorization: Bearer xxx" http://host:9000/api/credits

Endpoints publics (aucune auth, lecture seule, non sensibles) :
    /api/health, /api/stats, /api/capabilities, /api/chunks, /api/chunk/{cid}
Endpoints protégés (loopback OU Bearer valide) :
    GET  /api/peers, /api/credits
    POST /api/task, /api/infer, /api/chunk/store
"""

import hmac
import json
import threading
import time
from collections import defaultdict
from http.server import BaseHTTPRequestHandler, HTTPServer
from typing import Any
from urllib.parse import urlparse, parse_qs

from config import API_HOST, API_PORT, NODE_ID, GEO_COUNTRY, GEO_FLAG, LOG_FILE, API_SECRET
from logger import get_logger

log = get_logger("p2p.api", LOG_FILE)

_peer_manager      = None
_credit_manager    = None
_task_manager      = None
_inference_engine  = None   # EliseInferenceEngine | None
_start_time        = time.time()

# ── Cache des stats ────────────────────────────────────────────────────────
_STATS_TTL      = 30.0    # secondes (réduit la charge sur gros réseaux)
_stats_cache:    dict | None = None
_stats_cache_ts: float = 0.0
_stats_lock     = threading.Lock()

# ── Rate limiting pour /api/task (soumissions) ─────────────────────────────
_RATE_WINDOW   = 60        # secondes
_RATE_MAX      = 30        # requêtes par fenêtre par IP
_rate_counts:  dict = defaultdict(list)   # ip → [timestamps]
_rate_lock     = threading.Lock()

# ── Limite taille corps POST ───────────────────────────────────────────────
MAX_BODY_SIZE = 65_536    # 64 KB

# ── Cache télémétrie device_profile (jour/nuit) ────────────────────────────
# get_user_activity() échantillonne le CPU (~0.3 s) et lit un fichier de profil ;
# on met la télémétrie en cache pour ne pas payer ce coût à chaque ping de pair.
_TELEMETRY_TTL      = 30.0    # secondes
_telemetry_cache:    dict | None = None
_telemetry_cache_ts: float = 0.0
_telemetry_lock     = threading.Lock()


# IP loopback reconnues comme « locales » (pas d'auth requise).
_LOOPBACK_IPS = frozenset({"127.0.0.1", "::1", "::ffff:127.0.0.1"})


def _is_loopback(ip: str) -> bool:
    """True si l'IP cliente est en loopback (appel local sur la machine)."""
    return ip in _LOOPBACK_IPS or ip.startswith("127.")


def _bearer_ok(auth_header: str) -> bool:
    """Valide un en-tête Authorization: Bearer <token> à temps constant.

    Refuse si aucun secret n'est configuré (fail-closed) ou si le format/jeton
    est invalide. La comparaison utilise hmac.compare_digest pour éviter les
    attaques temporelles.
    """
    if not API_SECRET:
        return False
    if not auth_header.startswith("Bearer "):
        return False
    token = auth_header[7:]
    return hmac.compare_digest(token, API_SECRET)


def check_auth(handler):
    """
    Décorateur d'authentification « fail-closed » sur endpoint sensible.

    - Appel loopback (127.0.0.1 / ::1) : autorisé sans token (design local).
    - Appel distant : Bearer token valide OBLIGATOIRE (hmac.compare_digest).
      Si MVN_API_SECRET n'est pas configuré, tout appel distant est REFUSÉ —
      on n'ouvre jamais l'accès par défaut.
    """
    def wrapper(self, *args, **kwargs):
        ip = self.client_address[0]
        if not _is_loopback(ip):
            if not _bearer_ok(self.headers.get("Authorization", "")):
                self.send_error(401, "Unauthorized")
                return
        handler(self, *args, **kwargs)
    return wrapper


def init(peer_manager, credit_manager, task_manager, inference_engine=None) -> None:
    global _peer_manager, _credit_manager, _task_manager, _inference_engine
    _peer_manager     = peer_manager
    _credit_manager   = credit_manager
    _task_manager     = task_manager
    _inference_engine = inference_engine


# ── Helpers ────────────────────────────────────────────────────────────────

def _json_response(handler: BaseHTTPRequestHandler, data: Any, status: int = 200) -> None:
    body = json.dumps(data, ensure_ascii=False, default=str).encode("utf-8")
    handler.send_response(status)
    handler.send_header("Content-Type",   "application/json; charset=utf-8")
    handler.send_header("Content-Length", str(len(body)))
    handler.send_header("Access-Control-Allow-Origin", "*")
    handler.end_headers()
    handler.wfile.write(body)


def _read_body(handler: BaseHTTPRequestHandler) -> dict:
    length = int(handler.headers.get("Content-Length", 0))
    if length == 0:
        return {}
    if length > MAX_BODY_SIZE:
        raise ValueError(f"Payload trop grand ({length} > {MAX_BODY_SIZE} octets)")
    raw = handler.rfile.read(length)
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        return {}


def _is_rate_limited(ip: str) -> bool:
    now = time.time()
    with _rate_lock:
        # Supprimer les timestamps hors fenêtre
        _rate_counts[ip] = [t for t in _rate_counts[ip] if now - t < _RATE_WINDOW]
        if len(_rate_counts[ip]) >= _RATE_MAX:
            return True
        _rate_counts[ip].append(now)
        return False


def _build_stats() -> dict:
    """Calcule les statistiques complètes du nœud (résultat mis en cache)."""
    global _stats_cache, _stats_cache_ts

    with _stats_lock:
        if _stats_cache is not None and (time.time() - _stats_cache_ts) < _STATS_TTL:
            return _stats_cache

        uptime_sec   = time.time() - _start_time
        uptime_hours = round(uptime_sec / 3600, 2)

        peer_stats   = _peer_manager.stats()
        task_stats   = _task_manager.stats()
        credit_info  = _credit_manager.summary()

        peers = _peer_manager.all_peers()
        geo_counter: dict[str, dict] = {
            GEO_COUNTRY: {"country": GEO_COUNTRY, "flag": GEO_FLAG, "count": 1}
        }
        for p in peers:
            c = p.country or "Unknown"
            geo_counter.setdefault(c, {"country": c, "flag": p.flag or "", "count": 0})
            geo_counter[c]["count"] += 1

        total_nodes = sum(v["count"] for v in geo_counter.values())
        geo = [
            {
                "country": v["country"],
                "flag":    v["flag"],
                "percent": round(v["count"] / max(total_nodes, 1) * 100, 1),
            }
            for v in sorted(geo_counter.values(), key=lambda x: x["count"], reverse=True)
        ]

        bandwidth_gb = round(
            sum(
                t.payload.get("gb", 0)
                for t in _task_manager.all_tasks(limit=10_000)
                if t.type == "bandwidth" and t.status == "done"
            ),
            3,
        )

        _stats_cache = {
            "node_id":         NODE_ID,
            "total_nodes":     peer_stats["total_nodes"] + 1,
            "active_nodes":    peer_stats["active_nodes"] + 1,
            "total_credits":   credit_info["total_earned"],
            "tasks_completed": task_stats["tasks_completed"],
            "tasks_pending":   task_stats["tasks_pending"],
            "bandwidth_gb":    bandwidth_gb,
            "uptime_hours":    uptime_hours,
            "geo":             geo,
            "peers":           [p.to_dict() for p in peers],
            "health":          "ok",
            "_cached_at":      time.time(),
        }
        _stats_cache_ts = time.time()
        return _stats_cache


def _build_telemetry() -> dict:
    """Télémétrie jour/nuit du nœud (device_profile) pour le scoring de la flotte.

    Expose la politique de ressources (paused / background / full), la présence
    utilisateur, la RAM libre, la charge CPU et le meilleur créneau creux connu.

    Import PARESSEUX + dégradation gracieuse : si device_profile ou psutil est
    absent sur ce nœud, on renvoie {"available": False} et le heartbeat n'est
    JAMAIS cassé. Résultat mis en cache (TTL) car get_user_activity échantillonne
    le CPU (~0.3 s) et ne doit pas être rappelé à chaque ping de pair.
    """
    global _telemetry_cache, _telemetry_cache_ts

    with _telemetry_lock:
        if _telemetry_cache is not None and (time.time() - _telemetry_cache_ts) < _TELEMETRY_TTL:
            return _telemetry_cache

        try:
            import device_profile as dp
            activity = dp.get_user_activity()
            profile  = dp.UsageProfile()
            policy   = dp.resource_policy(activity, profile)
            best     = profile.best_slots(1)
            telemetry = {
                "available":       True,
                "resource_policy": policy.get("policy"),
                "user_active":     activity.get("is_user_active"),
                "free_ram_mb":     activity.get("free_ram_mb"),
                "cpu_load":        activity.get("cpu_load"),
                "idle_seconds":    activity.get("idle_seconds"),
                "best_slot":       best[0] if best else None,
            }
        except Exception as exc:
            log.debug("Télémétrie device_profile indisponible : %s", exc)
            telemetry = {"available": False}

        _telemetry_cache    = telemetry
        _telemetry_cache_ts = time.time()
        return telemetry


# ── Handler HTTP ───────────────────────────────────────────────────────────

class NodeAPIHandler(BaseHTTPRequestHandler):

    def log_message(self, fmt: str, *args) -> None:
        log.debug(fmt, *args)

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin",  "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.end_headers()

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path   = parsed.path.rstrip("/")
        params = parse_qs(parsed.query)

        routes = {
            "/api/stats":        self._stats,
            "/api/peers":        self._peers,
            "/api/credits":      self._credits,
            "/api/health":       self._health,
            "/api/capabilities": self._capabilities,
            "/api/chunks":       self._chunk_list,
        }

        # Route dynamique : /api/chunk/{cid}
        if path.startswith("/api/chunk/"):
            cid = path[len("/api/chunk/"):]
            try:
                self._chunk_get(cid)
            except Exception as exc:
                log.error("Erreur GET /api/chunk/%s : %s", cid[:12], exc)
                _json_response(self, {"error": str(exc)}, 500)
            return

        fn = routes.get(path)
        if fn:
            try:
                fn(params)
            except Exception as exc:
                log.error("Erreur GET %s : %s", path, exc)
                _json_response(self, {"error": str(exc)}, 500)
        else:
            _json_response(self, {"error": "Not found", "path": path}, 404)

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        path   = parsed.path.rstrip("/")

        post_routes = {
            "/api/task":         self._submit_task,
            "/api/infer":        self._infer,
            "/api/chunk/store":  self._chunk_store,
        }
        fn = post_routes.get(path)
        if fn:
            try:
                fn()
            except Exception as exc:
                log.error("Erreur POST %s : %s", path, exc)
                _json_response(self, {"error": str(exc)}, 500)
        else:
            _json_response(self, {"error": "Not found", "path": path}, 404)

    # ── Handlers par route ─────────────────────────────────────────────────

    def _stats(self, params: dict) -> None:
        _json_response(self, _build_stats())

    @check_auth
    def _peers(self, params: dict) -> None:
        peers = _peer_manager.all_peers()
        _json_response(self, {
            "node_id": NODE_ID,
            "total":   len(peers),
            "online":  sum(1 for p in peers if p.status == "online"),
            "offline": sum(1 for p in peers if p.status == "offline"),
            "peers":   [p.to_dict() for p in peers],
            "ts":      time.time(),
        })

    @check_auth
    def _credits(self, params: dict) -> None:
        limit = int(params.get("limit", ["50"])[0])
        _json_response(self, {
            "node_id": NODE_ID,
            **_credit_manager.summary(),
            "history": _credit_manager.history(limit=limit),
            "ts":      time.time(),
        })

    def _health(self, params: dict) -> None:
        _json_response(self, {
            "status":          "ok",
            "node_id":         NODE_ID,
            "uptime_seconds":  int(time.time() - _start_time),
            "telemetry":       _build_telemetry(),
            "ts":              time.time(),
        })

    def _capabilities(self, params: dict) -> None:
        """Annonce les capacités du nœud — consulté par le GCP router."""
        infer_available = (
            _inference_engine is not None and _inference_engine.available
        )
        infer_stats = _inference_engine.stats() if _inference_engine else {}
        _json_response(self, {
            "node_id":     NODE_ID,
            "inference":   infer_available,
            "infer_stats": infer_stats,
            "task_types":  ["gui_grounding", "bandwidth", "inference", "transcription", "cpu"],
            "ts":          time.time(),
        })

    @check_auth
    def _infer(self) -> None:
        """POST /api/infer — Inférence Élise locale (loopback OU Bearer valide)."""
        ip = self.client_address[0]
        if _is_rate_limited(ip):
            _json_response(self, {"error": "Rate limit dépassé"}, 429)
            return

        if _inference_engine is None or not _inference_engine.available:
            _json_response(self, {"error": "Inférence locale non disponible sur ce nœud"}, 503)
            return

        body       = _read_body(self)
        messages   = body.get("messages", [])
        max_tokens = int(body.get("max_tokens", 512))

        if not messages:
            _json_response(self, {"error": "Champ 'messages' manquant"}, 400)
            return

        t0   = time.time()
        text = _inference_engine.infer(messages, max_tokens=max_tokens)
        if text is None:
            _json_response(self, {"error": "Échec d'inférence"}, 500)
            return

        # Créditer le nœud pour la durée d'inférence
        dur_sec = time.time() - t0
        if _credit_manager:
            _credit_manager.earn_for_cpu(dur_sec / 60)

        _json_response(self, {
            "text":       text,
            "node_id":    NODE_ID,
            "latency_ms": round((time.time() - t0) * 1000),
        })

    @check_auth
    def _submit_task(self) -> None:
        ip = self.client_address[0]
        if _is_rate_limited(ip):
            _json_response(self, {"error": "Rate limit dépassé"}, 429)
            return

        body      = _read_body(self)
        task_type = body.get("type", "generic")
        payload   = body.get("payload", {})

        task = _task_manager.submit(task_type=task_type, payload=payload)
        _json_response(self, {
            "task_id": task.task_id,
            "status":  task.status,
            "type":    task.type,
            "ts":      task.submitted_at,
        }, 202)

    # ── CDN Cycle 4 ────────────────────────────────────────────────────────

    def _chunk_list(self, params: dict) -> None:
        """GET /api/chunks — Liste les chunks stockés sur ce nœud."""
        from config import CHUNKS_DIR
        chunks = []
        total_size = 0
        for f in CHUNKS_DIR.glob("*.bin"):
            size = f.stat().st_size
            chunks.append({"cid": f.stem, "size": size})
            total_size += size
        _json_response(self, {
            "node_id":     NODE_ID,
            "chunk_count": len(chunks),
            "total_mb":    round(total_size / 1_048_576, 2),
            "chunks":      chunks,
        })

    def _chunk_get(self, cid: str) -> None:
        """GET /api/chunk/{cid} — Retourne les bytes d'un chunk (binaire ou JSON hex)."""
        import hashlib
        from config import CHUNKS_DIR

        if not cid or len(cid) != 64:
            _json_response(self, {"error": "CID invalide"}, 400)
            return

        chunk_path = CHUNKS_DIR / f"{cid}.bin"
        if not chunk_path.exists():
            _json_response(self, {"error": "Chunk introuvable"}, 404)
            return

        data = chunk_path.read_bytes()
        # Retourner en binaire si Accept: */* ou application/octet-stream
        accept = self.headers.get("Accept", "")
        if "application/octet-stream" in accept or "*/*" in accept:
            self.send_response(200)
            self.send_header("Content-Type",   "application/octet-stream")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("X-CID",          cid)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()
            self.wfile.write(data)
        else:
            # Fallback JSON avec hex-encoded data
            _json_response(self, {"cid": cid, "size": len(data), "data": data.hex()})

    @check_auth
    def _chunk_store(self) -> None:
        """POST /api/chunk/store — Stocke un chunk JSON {cid, data} (loopback OU Bearer valide)."""
        import hashlib
        from config import CHUNKS_DIR, MAX_CHUNK_STORAGE_MB

        body = _read_body(self)
        cid  = body.get("cid", "")
        hex_data = body.get("data", "")

        if not cid or len(cid) != 64 or not hex_data:
            _json_response(self, {"error": "cid ou data manquant"}, 400)
            return

        try:
            data = bytes.fromhex(hex_data)
        except ValueError:
            _json_response(self, {"error": "data hex invalide"}, 400)
            return

        # Vérifier l'intégrité
        actual_cid = hashlib.sha256(data).hexdigest()
        if actual_cid != cid:
            _json_response(self, {"error": "CID mismatch"}, 400)
            return

        # Vérifier le quota
        used_mb = sum(f.stat().st_size for f in CHUNKS_DIR.glob("*.bin")) / 1_048_576
        if used_mb > MAX_CHUNK_STORAGE_MB:
            _json_response(self, {"error": f"Quota CDN dépassé ({used_mb:.0f}/{MAX_CHUNK_STORAGE_MB} MB)"}, 507)
            return

        (CHUNKS_DIR / f"{cid}.bin").write_bytes(data)
        log.info("CDN chunk stocké via HTTP : %s (%d bytes)", cid[:12], len(data))
        _json_response(self, {"ok": True, "cid": cid, "size": len(data)}, 201)


# ── Démarrage du serveur ───────────────────────────────────────────────────

class NodeAPIServer:
    def __init__(self) -> None:
        self._server: HTTPServer | None = None
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        self._server = HTTPServer((API_HOST, API_PORT), NodeAPIHandler)
        self._thread = threading.Thread(
            target=self._server.serve_forever,
            daemon=True,
            name="api-server",
        )
        self._thread.start()
        log.info("API REST démarrée sur http://%s:%d", API_HOST, API_PORT)

    def stop(self) -> None:
        if self._server:
            self._server.shutdown()
            log.info("API REST arrêtée")
