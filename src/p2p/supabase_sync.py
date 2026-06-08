"""
supabase_sync.py — Synchronise le score P2P local vers Supabase.

Le nœud P2P accumule des crédits dans data/credits.json (sur le PC).
Ce script lit le solde, le normalise en score 0–100, et le pousse
dans Supabase profiles.contribution_score toutes les SYNC_INTERVAL secondes.

L'app mobile lit contribution_score depuis Supabase → le contenu se débloque.

Usage :
    python supabase_sync.py --login                  # sauvegarder les credentials une fois
    python supabase_sync.py                          # lancer le démon de sync
    python supabase_sync.py --once                   # sync unique (cron-friendly)
    python supabase_sync.py --status                 # afficher le statut actuel

Prérequis : pip install httpx
"""

import argparse
import json
import os
import sys
import time
import getpass
from pathlib import Path
from datetime import datetime, timezone

try:
    import httpx
except ImportError:
    print("ERROR: pip install httpx")
    sys.exit(1)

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

    r = httpx.post(
        f"{SUPABASE_URL}/auth/v1/token?grant_type=password",
        headers={"apikey": SUPABASE_ANON_KEY, "Content-Type": "application/json"},
        json={"email": email, "password": password},
        timeout=15,
    )
    if r.status_code != 200:
        print(f"Erreur auth : {r.status_code} — {r.text[:200]}")
        sys.exit(1)

    data = r.json()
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
        r = httpx.post(
            f"{SUPABASE_URL}/auth/v1/token?grant_type=refresh_token",
            headers={"apikey": SUPABASE_ANON_KEY, "Content-Type": "application/json"},
            json={"refresh_token": creds.get("refresh_token", "")},
            timeout=15,
        )
        if r.status_code == 200:
            data = r.json()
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
    """Lit le solde de crédits local depuis credits.json."""
    try:
        data = json.loads(CREDITS_FILE.read_text(encoding="utf-8"))
        return float(data.get("balance", 0))
    except Exception:
        return 0.0


def credits_to_score(balance: float) -> int:
    """Normalise les crédits en score 0–100."""
    return min(100, int((balance / MAX_CREDITS) * 100))


# ── Supabase update ────────────────────────────────────────────────────────────

def push_score(creds: dict, score: int, node_id: str) -> bool:
    """Met à jour contribution_score et node_id dans Supabase profiles."""
    headers = {
        "apikey":        SUPABASE_ANON_KEY,
        "Authorization": f"Bearer {creds['access_token']}",
        "Content-Type":  "application/json",
        "Prefer":        "return=minimal",
    }
    user_id = creds["user_id"]

    r = httpx.patch(
        f"{SUPABASE_URL}/rest/v1/profiles?id=eq.{user_id}",
        headers=headers,
        json={"contribution_score": score, "node_id": node_id},
        timeout=10,
    )

    if r.status_code in (200, 204):
        return True

    # Token expiré → essayer de rafraîchir
    if r.status_code == 401:
        new_creds = refresh_token(creds)
        if new_creds:
            creds.update(new_creds)
            return push_score(creds, score, node_id)

    print(f"[sync] Erreur Supabase {r.status_code} : {r.text[:200]}")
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


# ── Sync loop ──────────────────────────────────────────────────────────────────

def sync_once(creds: dict) -> bool:
    balance = get_local_balance()
    score   = credits_to_score(balance)
    node_id = get_node_id()

    ok = push_score(creds, score, node_id)
    write_status(score, balance, ok)

    now = datetime.now().strftime("%H:%M:%S")
    status = "✓" if ok else "✗"
    print(f"[{now}] {status}  balance={balance:.1f} crédits → score={score}%  node={node_id}")
    return ok


def run_daemon(creds: dict):
    print(f"[sync] Démon démarré — sync toutes les {SYNC_INTERVAL}s — {creds.get('email', '?')}")
    print(f"[sync] MAX_CREDITS={MAX_CREDITS} (100% = {MAX_CREDITS} crédits)")
    print(f"[sync] Ctrl+C pour arrêter\n")
    try:
        while True:
            sync_once(creds)
            time.sleep(SYNC_INTERVAL)
    except KeyboardInterrupt:
        print("\n[sync] Arrêté.")


def print_status():
    balance = get_local_balance()
    score   = credits_to_score(balance)
    node_id = get_node_id()
    creds   = load_creds()

    try:
        sync_status = json.loads(STATUS_FILE.read_text(encoding="utf-8"))
        last = sync_status.get("last_sync", "jamais")[:19]
        last_ok = "✓" if sync_status.get("ok") else "✗"
    except Exception:
        last, last_ok = "jamais", "—"

    print(f"\n{'='*48}")
    print(f"  P2P → Supabase Sync Status")
    print(f"{'='*48}")
    print(f"  Utilisateur    : {creds.get('email', 'non connecté')}")
    print(f"  Nœud           : {node_id}")
    print(f"  Crédits locaux : {balance:.1f} / {MAX_CREDITS}")
    print(f"  Score Supabase : {score}%")
    print(f"  Dernier sync   : {last} {last_ok}")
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
        print("ERROR: Aucun credential trouvé. Lancez d'abord : python supabase_sync.py --login")
        sys.exit(1)

    if args.once:
        ok = sync_once(creds)
        sys.exit(0 if ok else 1)

    run_daemon(creds)


if __name__ == "__main__":
    main()
