"""
backend_sync.py — Synchronise le score P2P local vers le backend distant.

NOTE : ce script vise une instance Supabase RÉELLE (API auth/REST `/auth/v1`,
`/rest/v1`), distincte du reste de l'app qui passe désormais par l'API maison
(api.marcusvance.com). Il est conservé tel quel ; seul son nom de fichier a
changé (anciennement supabase_sync.py) pour lever toute ambiguïté.

NON-FALSIFIABILITÉ (2026-07-08) : le score poussé est dérivé UNIQUEMENT du
LEDGER SERVEUR borné (profiles.p2p_credits, écrit seulement par earn_p2p_credits
côté serveur : règle 1 crédit/h, 10/j max), et JAMAIS du solde local credits.json.
Ce dernier est forgeable (sa clé HMAC dérive du NODE_ID lisible localement) → un
utilisateur qui l'édite pourrait sinon débloquer du contenu gratuitement. Si le
ledger serveur est injoignable, on NE pousse RIEN (aucun repli sur le local).

L'app mobile lit contribution_score → le contenu se débloque.

⚠️ Limite connue : ce script détient un JWT à écriture ; il ne PEUT donc pas être
l'ultime rempart (un porteur du JWT pourrait PATCH contribution_score directement).
Le rempart réel = une policy RLS / un trigger côté serveur qui recalcule le score
depuis le ledger et refuse toute écriture cliente. Ce correctif ferme le vecteur
credits.json (le plus accessible) ; il ne prétend pas fermer le vecteur JWT.

Usage :
    python backend_sync.py --login                  # sauvegarder les credentials une fois
    python backend_sync.py                          # lancer le démon de sync
    python backend_sync.py --once                   # sync unique (cron-friendly)
    python backend_sync.py --status                 # afficher le statut actuel

Optionnel : pip install httpx>=0.27.0  (fallback urllib si absent)
"""

import argparse
import json
import os
import sys
import time
import getpass
import urllib.request
import urllib.error
from pathlib import Path
from datetime import datetime, timezone

# Ajout au sys.path si backend_sync.py est lancé directement depuis src/p2p/
sys.path.insert(0, str(Path(__file__).parent))

try:
    import httpx
    _HTTPX_AVAILABLE = True
except ImportError:
    _HTTPX_AVAILABLE = False

try:
    from credit_manager import CreditManager as _CreditManager
    _CREDIT_MANAGER_AVAILABLE = True
except ImportError:
    _CREDIT_MANAGER_AVAILABLE = False


# ── Couche HTTP unifiée (httpx si dispo, sinon urllib stdlib) ──────────────

def _http_post(url: str, headers: dict, data: dict) -> dict:
    """POST JSON — utilise httpx si disponible, sinon urllib."""
    if _HTTPX_AVAILABLE:
        r = httpx.post(url, headers=headers, json=data, timeout=15)
        return {"status_code": r.status_code, "text": r.text, "json": _safe_json(r.text)}
    # Fallback urllib
    body = json.dumps(data).encode("utf-8")
    req  = urllib.request.Request(url, data=body, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            text = resp.read().decode("utf-8")
            return {"status_code": resp.status, "text": text, "json": _safe_json(text)}
    except urllib.error.HTTPError as e:
        text = e.read().decode("utf-8", errors="replace")
        return {"status_code": e.code, "text": text, "json": {}}


def _http_patch(url: str, headers: dict, data: dict) -> dict:
    """PATCH JSON — utilise httpx si disponible, sinon urllib."""
    if _HTTPX_AVAILABLE:
        r = httpx.patch(url, headers=headers, json=data, timeout=10)
        return {"status_code": r.status_code, "text": r.text, "json": _safe_json(r.text)}
    # Fallback urllib
    body = json.dumps(data).encode("utf-8")
    req  = urllib.request.Request(url, data=body, headers=headers, method="PATCH")
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            text = resp.read().decode("utf-8")
            return {"status_code": resp.status, "text": text, "json": _safe_json(text)}
    except urllib.error.HTTPError as e:
        text = e.read().decode("utf-8", errors="replace")
        return {"status_code": e.code, "text": text, "json": {}}


def _http_get(url: str, headers: dict) -> dict:
    """GET — utilise httpx si disponible, sinon urllib."""
    if _HTTPX_AVAILABLE:
        r = httpx.get(url, headers=headers, timeout=10)
        return {"status_code": r.status_code, "text": r.text, "json": _safe_json(r.text)}
    # Fallback urllib
    req = urllib.request.Request(url, headers=headers, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            text = resp.read().decode("utf-8")
            return {"status_code": resp.status, "text": text, "json": _safe_json(text)}
    except urllib.error.HTTPError as e:
        text = e.read().decode("utf-8", errors="replace")
        return {"status_code": e.code, "text": text, "json": {}}


def _safe_json(text: str) -> dict:
    try:
        return json.loads(text)
    except Exception:
        return {}

# ── Config ─────────────────────────────────────────────────────────────────────

HERE          = Path(__file__).parent
CREDITS_FILE  = HERE / "data" / "credits.json"
CREDS_FILE    = HERE / "data" / "supabase_creds.json"
STATUS_FILE   = HERE / "data" / "sync_status.json"

# Charge .env depuis le dossier MarcusVanceNetwork (racine projet)
_ENV = HERE.parent.parent / ".env"
if _ENV.exists():
    for line in _ENV.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            k, _, v = line.partition("=")
            os.environ.setdefault(k.strip(), v.strip())

SUPABASE_URL      = os.getenv("EXPO_PUBLIC_SUPABASE_URL", "").rstrip("/")
SUPABASE_ANON_KEY = os.getenv("EXPO_PUBLIC_SUPABASE_ANON_KEY", "")
SYNC_INTERVAL     = int(os.getenv("MVN_SYNC_INTERVAL_SEC", "60"))  # secondes
MAX_CREDITS       = float(os.getenv("MVN_MAX_CREDITS", "500"))      # 100% = 500 crédits

SYNC_BACKOFF_BASE = float(os.getenv("MVN_SYNC_BACKOFF_BASE", "5"))   # secondes, délai initial
SYNC_BACKOFF_MAX  = float(os.getenv("MVN_SYNC_BACKOFF_MAX",  "300")) # plafond du backoff (garde-fou)


def sync_backoff(attempt: int) -> float:
    """
    Délai de backoff exponentiel avant une nouvelle tentative de sync.

    Renvoie ``SYNC_BACKOFF_BASE * 2**(attempt - 1)``, borné à
    ``SYNC_BACKOFF_MAX`` (garde-fou : une longue série d'échecs ne doit pas
    produire une attente déraisonnable). Pour ``attempt <= 0`` (cas dégénéré),
    renvoie le délai de base ``SYNC_BACKOFF_BASE``.

    Fonction PURE : aucun effet de bord, testable isolément.
    MÊME PATTERN que ``task_manager.retry_delay``.
    """
    if attempt <= 0:
        return SYNC_BACKOFF_BASE
    return min(SYNC_BACKOFF_BASE * (2 ** (attempt - 1)), SYNC_BACKOFF_MAX)


# ── Credentials ────────────────────────────────────────────────────────────────

def load_creds() -> dict:
    try:
        return json.loads(CREDS_FILE.read_text(encoding="utf-8"))
    except Exception:
        return {}


def save_creds(data: dict):
    CREDS_FILE.write_text(json.dumps(data, indent=2), encoding="utf-8")


def login_interactive():
    """Authentifie l'utilisateur Supabase et sauvegarde le token JWT."""
    if not SUPABASE_URL or not SUPABASE_ANON_KEY:
        print("ERROR: EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY non définis dans .env")
        sys.exit(1)

    email    = input("Email Supabase : ").strip()
    password = getpass.getpass("Mot de passe : ")

    r = _http_post(
        f"{SUPABASE_URL}/auth/v1/token?grant_type=password",
        headers={"apikey": SUPABASE_ANON_KEY, "Content-Type": "application/json"},
        data={"email": email, "password": password},
    )
    if r["status_code"] != 200:
        print(f"Erreur auth : {r['status_code']} — {r['text'][:200]}")
        sys.exit(1)

    data = r["json"]
    creds = {
        "access_token":  data["access_token"],
        "refresh_token": data["refresh_token"],
        "user_id":       data["user"]["id"],
        "email":         email,
        "saved_at":      datetime.now(timezone.utc).isoformat(),
    }
    save_creds(creds)
    print(f"Credentials sauvegardés pour {email}")


def refresh_token(creds: dict) -> dict | None:
    """Renouvelle le JWT via le refresh_token."""
    try:
        r = _http_post(
            f"{SUPABASE_URL}/auth/v1/token?grant_type=refresh_token",
            headers={"apikey": SUPABASE_ANON_KEY, "Content-Type": "application/json"},
            data={"refresh_token": creds.get("refresh_token", "")},
        )
        if r["status_code"] == 200:
            data = r["json"]
            creds["access_token"]  = data["access_token"]
            creds["refresh_token"] = data.get("refresh_token", creds["refresh_token"])
            creds["saved_at"]      = datetime.now(timezone.utc).isoformat()
            save_creds(creds)
            return creds
    except Exception as e:
        print(f"[sync] Refresh token échoué : {e}")
    return None


# ── Score calculation ──────────────────────────────────────────────────────────

def get_local_balance() -> float:
    """Lit le solde de crédits local depuis credits.json.

    ⚠️ CACHE D'AFFICHAGE UNIQUEMENT — forgeable, NON autoritatif. NE JAMAIS s'en
    servir pour dériver le score poussé (cf. get_server_ledger_balance). Conservé
    seulement pour l'affichage indicatif dans print_status().
    """
    try:
        data = json.loads(CREDITS_FILE.read_text(encoding="utf-8"))
        return float(data.get("balance", 0))
    except Exception:
        return 0.0


def get_server_ledger_balance(creds: dict, _retried: bool = False) -> "float | None":
    """Lit le solde de crédits P2P depuis le LEDGER SERVEUR borné
    (profiles.p2p_credits) — l'UNIQUE source d'autorité du score.

    Le ledger serveur n'est écrit que par earn_p2p_credits() (règle 1 crédit/h,
    10/j max, verrou anti-double-crédit) : un utilisateur ne peut pas le gonfler en
    éditant un fichier local. Retourne None si le serveur est injoignable/en erreur
    — l'appelant NE DOIT alors PAS retomber sur le solde local credits.json.

    Sur 401, tente UN refresh de token + UN SEUL re-essai (`_retried`, param interne),
    comme push_score : si le 401 persiste, on abandonne (None) sans boucler.
    """
    if not SUPABASE_URL or not SUPABASE_ANON_KEY:
        return None
    user_id = creds.get("user_id", "")
    if not user_id:
        return None

    headers = {
        "apikey":        SUPABASE_ANON_KEY,
        "Authorization": f"Bearer {creds.get('access_token', '')}",
        "Accept":        "application/json",
    }
    r = _http_get(
        f"{SUPABASE_URL}/rest/v1/profiles?id=eq.{user_id}&select=p2p_credits",
        headers=headers,
    )

    if r["status_code"] == 401:
        if _retried:
            print("[sync] 401 persistant sur lecture ledger — abandon (relogin requis ?)")
            return None
        new_creds = refresh_token(creds)
        if new_creds:
            creds.update(new_creds)
            return get_server_ledger_balance(creds, _retried=True)
        return None

    if r["status_code"] not in (200, 206):
        print(f"[sync] Lecture ledger serveur échouée {r['status_code']} : {r['text'][:200]}")
        return None

    data = r["json"]
    # REST Supabase renvoie un tableau de lignes ; profil absent = tableau vide.
    if isinstance(data, list) and data:
        try:
            return max(0.0, float(data[0].get("p2p_credits", 0) or 0))
        except (TypeError, ValueError):
            return None
    if isinstance(data, list):
        # Aucune ligne : profil non provisionné → 0 crédit borné (pas None : le
        # serveur a répondu, il n'y a simplement rien encore).
        return 0.0
    return None


def credits_to_score(balance: float) -> int:
    """Normalise les crédits en score 0–100.

    À N'appliquer QU'au solde du ledger serveur borné (get_server_ledger_balance),
    jamais au solde local forgeable.
    """
    return min(100, int((balance / MAX_CREDITS) * 100))


# ── Supabase update ────────────────────────────────────────────────────────────

def _push_hw_fingerprint(creds: dict) -> None:
    """Tente d'enregistrer l'empreinte matérielle dans Supabase (non-bloquant).

    Si la colonne hw_fingerprint n'existe pas encore dans Supabase, l'échec est ignoré
    silencieusement — la sync principale n'est pas affectée.
    Migration Supabase requise : ALTER TABLE profiles ADD COLUMN hw_fingerprint TEXT;
    """
    hw_fp = get_hw_fingerprint()
    if hw_fp == "UNKNOWN":
        return
    try:
        headers = {
            "apikey":        SUPABASE_ANON_KEY,
            "Authorization": f"Bearer {creds['access_token']}",
            "Content-Type":  "application/json",
            "Prefer":        "return=minimal",
        }
        _http_patch(
            f"{SUPABASE_URL}/rest/v1/profiles?id=eq.{creds['user_id']}",
            headers=headers,
            data={"hw_fingerprint": hw_fp},
        )
    except Exception:
        pass  # silencieux — colonne peut ne pas exister encore


def push_score(creds: dict, score: int, node_id: str, _retried: bool = False) -> bool:
    """Met à jour contribution_score et node_id dans Supabase profiles.

    Sur 401, on tente UN refresh de token + UN SEUL re-essai (`_retried` est un
    paramètre interne, pas une API publique). Si le 401 PERSISTE après ce
    re-essai (token définitivement invalide), on ABANDONNE proprement plutôt
    que de boucler indéfiniment (refresh → retry → 401 → refresh …). Aucun
    crédit n'est perdu : le PATCH pousse un SNAPSHOT absolu du solde, jamais muté
    par un échec → la prochaine sync repoussera simplement le solde courant.
    """
    headers = {
        "apikey":        SUPABASE_ANON_KEY,
        "Authorization": f"Bearer {creds['access_token']}",
        "Content-Type":  "application/json",
        "Prefer":        "return=minimal",
    }
    user_id = creds["user_id"]

    r = _http_patch(
        f"{SUPABASE_URL}/rest/v1/profiles?id=eq.{user_id}",
        headers=headers,
        data={"contribution_score": score, "node_id": node_id},
    )

    if r["status_code"] in (200, 204):
        return True

    # Token expiré → tenter UN refresh + UN re-essai (jamais davantage).
    if r["status_code"] == 401:
        if _retried:
            # On a déjà rafraîchi+rejoué une fois et c'est toujours 401 :
            # token définitivement invalide → on abandonne sans boucler.
            print("[sync] 401 persistant après refresh — abandon (relogin requis ?)")
            return False
        new_creds = refresh_token(creds)
        if new_creds:
            creds.update(new_creds)
            return push_score(creds, score, node_id, _retried=True)

    print(f"[sync] Erreur Supabase {r['status_code']} : {r['text'][:200]}")
    return False


def write_status(score: int, balance: float, ok: bool):
    try:
        STATUS_FILE.write_text(json.dumps({
            "score":      score,
            "balance":    balance,
            "last_sync":  datetime.now(timezone.utc).isoformat(),
            "ok":         ok,
        }, indent=2), encoding="utf-8")
    except Exception:
        pass


def get_node_id() -> str:
    node_id_file = HERE / "data" / "node_id.txt"
    if node_id_file.exists():
        return node_id_file.read_text().strip()
    return "unknown"


def get_hw_fingerprint() -> str:
    """Lit l'empreinte matérielle générée par config.py (MAC + hostname hashé)."""
    fp_file = HERE / "data" / "hw_fingerprint.txt"
    if fp_file.exists():
        return fp_file.read_text().strip()
    return "UNKNOWN"


# ── Sync loop ──────────────────────────────────────────────────────────────────

def sync_once(creds: dict) -> bool:
    node_id = get_node_id()

    # SOURCE UNIQUE DU SCORE = ledger serveur borné (profiles.p2p_credits, écrit
    # seulement par earn_p2p_credits). On ne dérive PLUS le score du solde local
    # credits.json (forgeable). Le streak bonus (dérivé de l'historique local, lui
    # aussi forgeable) est également retiré du calcul du score poussé.
    balance = get_server_ledger_balance(creds)
    if balance is None:
        # Serveur injoignable / erreur → on NE pousse RIEN. Aucun repli sur le
        # solde local : mieux vaut ne pas synchroniser que pousser un score forgeable.
        write_status(None, None, False)
        now = datetime.now().strftime("%H:%M:%S")
        print(f"[{now}] ✗  ledger serveur injoignable — sync ignorée (aucun repli local)  node={node_id}")
        return False

    score = credits_to_score(balance)

    ok = push_score(creds, score, node_id)
    if ok:
        _push_hw_fingerprint(creds)  # non-bloquant, ignoré si colonne absente
    write_status(score, balance, ok)

    now    = datetime.now().strftime("%H:%M:%S")
    status = "✓" if ok else "✗"
    hw_fp  = get_hw_fingerprint()
    print(f"[{now}] {status}  ledger_serveur={balance:.1f} → score={score}%  node={node_id}  hw={hw_fp[:8]}")
    return ok


def sync_once_with_retry(creds: dict, max_retries: int = 3) -> bool:
    """Tente sync_once avec backoff exponentiel borné en cas d'échec réseau.

    Le délai d'attente est calculé par la fonction pure ``sync_backoff`` (même
    pattern que ``task_manager.retry_delay``). Aucun crédit n'est jamais perdu :
    la sync pousse un SNAPSHOT absolu du score dérivé du LEDGER SERVEUR borné
    (PATCH contribution_score), elle ne transfère pas de crédits. Un échec ne mute
    rien ; la prochaine tentative relit le ledger serveur et repousse le score
    courant (idempotent → ni perte ni double-comptage).
    """
    for attempt in range(1, max_retries + 1):
        try:
            ok = sync_once(creds)
            if ok:
                return True
            # Échec Supabase (non réseau) — pas la peine de retenter immédiatement
            if attempt < max_retries:
                delay = sync_backoff(attempt)
                print(f"[sync] Tentative {attempt}/{max_retries} échouée — retry dans {delay}s")
                time.sleep(delay)
        except Exception as exc:
            if attempt < max_retries:
                delay = sync_backoff(attempt)
                print(f"[sync] Erreur réseau ({exc}) — retry dans {delay}s")
                time.sleep(delay)
            else:
                print(f"[sync] Erreur réseau après {max_retries} tentatives : {exc}")
    return False


def run_daemon(creds: dict):
    print(f"[sync] Démon démarré — sync toutes les {SYNC_INTERVAL}s — {creds.get('email', '?')}")
    print(f"[sync] MAX_CREDITS={MAX_CREDITS} (100% = {MAX_CREDITS} crédits)")
    print(f"[sync] Ctrl+C pour arrêter\n")
    consecutive_failures = 0
    try:
        while True:
            ok = sync_once_with_retry(creds)
            if ok:
                consecutive_failures = 0
            else:
                consecutive_failures += 1
                if consecutive_failures >= 5:
                    print(f"[sync] ALERTE : {consecutive_failures} syncs consécutifs échoués — crédits non synchronisés")
            time.sleep(SYNC_INTERVAL)
    except KeyboardInterrupt:
        print("\n[sync] Arrêté.")


def print_status():
    local_balance = get_local_balance()  # cache d'affichage, NON autoritatif
    node_id = get_node_id()
    creds   = load_creds()

    try:
        sync_status = json.loads(STATUS_FILE.read_text(encoding="utf-8"))
        last = (sync_status.get("last_sync") or "jamais")[:19]
        last_ok = "✓" if sync_status.get("ok") else "✗"
        synced_score = sync_status.get("score")
        synced_balance = sync_status.get("balance")
    except Exception:
        last, last_ok = "jamais", "—"
        synced_score, synced_balance = None, None

    print(f"\n{'='*48}")
    print(f"  P2P → Supabase Sync Status")
    print(f"{'='*48}")
    print(f"  Utilisateur          : {creds.get('email', 'non connecté')}")
    print(f"  Nœud                 : {node_id}")
    print(f"  Cache local (indic.) : {local_balance:.1f}  (non autoritatif)")
    if synced_balance is not None:
        print(f"  Ledger serveur       : {synced_balance:.1f} / {MAX_CREDITS}")
    print(f"  Score poussé         : {synced_score if synced_score is not None else '—'}%")
    print(f"  Dernier sync         : {last} {last_ok}")
    print(f"{'='*48}\n")


# ── Entry point ────────────────────────────────────────────────────────────────

def main():
    parser = argparse.ArgumentParser(description="Sync P2P credits → Supabase contribution_score")
    parser.add_argument("--login",  action="store_true", help="Sauvegarder les credentials Supabase")
    parser.add_argument("--once",   action="store_true", help="Sync unique puis quitter")
    parser.add_argument("--status", action="store_true", help="Afficher le statut")
    args = parser.parse_args()

    if args.login:
        login_interactive()
        return

    if args.status:
        print_status()
        return

    creds = load_creds()
    if not creds.get("access_token"):
        print("ERROR: Aucun credential trouvé. Lancez d'abord : python backend_sync.py --login")
        sys.exit(1)

    if args.once:
        ok = sync_once(creds)
        sys.exit(0 if ok else 1)

    run_daemon(creds)


if __name__ == "__main__":
    main()
