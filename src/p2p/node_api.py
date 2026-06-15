"""
node_api.py — Serveur HTTP REST local du nœud P2P (port 9000).

Améliorations v2 :
  - Cache des stats avec TTL de 10 s (évite de tout recalculer à chaque appel)
  - Limite de taille sur le corps des requêtes POST (64 KB)
  - Rate limiting par IP pour les soumissions de tâches (10 req/min)
"""

import json
import threading
import time
from collections import defaultdict
from http.server import BaseHTTPRequestHandler, HTTPServer
from typing import Any
from urllib.parse import urlparse, parse_qs

from config import API_HOST, API_PORT, NODE_ID, GEO_COUNTRY, GEO_FLAG, LOG_FILE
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
        }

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
            "/api/task":  self._submit_task,
            "/api/infer": self._infer,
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
            "task_types":  ["bandwidth", "inference", "transcription", "cpu"],
            "ts":          time.time(),
        })

    def _infer(self) -> None:
        """POST /api/infer — Inférence Élise locale."""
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
