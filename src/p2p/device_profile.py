"""
device_profile.py — Profilage device + fenêtres d'usage pour le nœud P2P.

Objectif (vision jour/nuit) :
  - Identifier le device le plus précisément possible (modèle, CPU, RAM, OS, série best-effort).
  - Mesurer l'ACTIVITÉ UTILISATEUR réelle (temps d'inactivité depuis la dernière entrée
    clavier/souris) pour ne JAMAIS ralentir l'utilisateur quand il travaille.
  - Apprendre les habitudes : histogramme 7 jours × 24 h de l'activité, pour repérer les
    créneaux les plus propices (la nuit, ou les heures historiquement creuses).
  - En déduire une POLITIQUE de ressources : full / background / paused.

Aucune dépendance dure : psutil est utilisé s'il est présent (RAM/CPU réels), sinon
dégradation gracieuse. Détection d'inactivité native Windows (GetLastInputInfo),
repli Linux/X11 (xprintidle) et macOS (ioreg), sinon heuristique CPU.

Self-test :  python device_profile.py
"""

from __future__ import annotations

import json
import os
import platform
import socket
import subprocess
import time
import uuid
from pathlib import Path

try:
    import psutil  # optionnel
except Exception:  # pragma: no cover
    psutil = None

DATA_DIR = Path(os.environ.get("MVN_DATA_DIR", Path(__file__).parent / "data"))
DATA_DIR.mkdir(parents=True, exist_ok=True)
PROFILE_FILE = DATA_DIR / "usage_profile.json"

# Seuil : au-delà de cette inactivité (s), on considère l'utilisateur ABSENT.
IDLE_THRESHOLD_S = int(os.environ.get("MVN_IDLE_THRESHOLD_S", 300))  # 5 min
# Fenêtre nuit (heure locale) — ressources maximales par défaut.
NIGHT_START = int(os.environ.get("MVN_NIGHT_START", 0))   # 00:00
NIGHT_END   = int(os.environ.get("MVN_NIGHT_END", 6))     # 06:00


# ── Identité device ─────────────────────────────────────────────────────────

def _hw_fingerprint() -> str:
    mac = uuid.getnode()
    raw = f"{mac}-{socket.gethostname()}-{platform.machine()}"
    import hashlib
    return hashlib.sha256(raw.encode()).hexdigest()[:32]


def _best_effort_serial() -> str | None:
    """Numéro de série matériel — best-effort, souvent indisponible sans privilèges."""
    sysname = platform.system()
    try:
        if sysname == "Windows":
            out = subprocess.run(
                ["wmic", "bios", "get", "serialnumber"],
                capture_output=True, text=True, timeout=5,
            ).stdout.splitlines()
            vals = [l.strip() for l in out if l.strip() and "SerialNumber" not in l]
            return vals[0] if vals else None
        if sysname == "Linux":
            p = Path("/sys/class/dmi/id/product_serial")
            if p.exists():
                return p.read_text().strip() or None
        if sysname == "Darwin":
            out = subprocess.run(
                ["ioreg", "-l"], capture_output=True, text=True, timeout=5
            ).stdout
            for line in out.splitlines():
                if "IOPlatformSerialNumber" in line:
                    return line.split('"')[-2]
    except Exception:
        return None
    return None


def get_device_identity() -> dict:
    """Identité device la plus complète possible (pour le registre P2P)."""
    ram_total_mb = 0
    cpu_count = os.cpu_count() or 0
    if psutil:
        try:
            ram_total_mb = int(psutil.virtual_memory().total / (1024 * 1024))
            cpu_count = psutil.cpu_count(logical=True) or cpu_count
        except Exception:
            pass
    uname = platform.uname()
    return {
        "hw_fingerprint": _hw_fingerprint(),
        "hostname":       socket.gethostname(),
        "os":             uname.system,
        "os_release":     uname.release,
        "os_version":     uname.version,
        "arch":           uname.machine,
        "cpu_model":      platform.processor() or uname.processor or "unknown",
        "cpu_count":      cpu_count,
        "ram_total_mb":   ram_total_mb,
        "serial":         _best_effort_serial(),
        "device_class":   _device_class(ram_total_mb),
    }


def _device_class(ram_total_mb: int) -> str:
    """Classe grossière pour décider de la charge confiable d'un nœud."""
    if ram_total_mb == 0:
        return "unknown"
    if ram_total_mb < 2048:
        return "phone"        # téléphone / tablette modeste
    if ram_total_mb < 8192:
        return "laptop_light"
    return "workstation"


# ── Activité utilisateur (idle) ─────────────────────────────────────────────

def get_idle_seconds() -> float | None:
    """Secondes depuis la dernière entrée utilisateur. None si indéterminable."""
    sysname = platform.system()
    try:
        if sysname == "Windows":
            import ctypes

            class LASTINPUTINFO(ctypes.Structure):
                _fields_ = [("cbSize", ctypes.c_uint), ("dwTime", ctypes.c_uint)]

            info = LASTINPUTINFO()
            info.cbSize = ctypes.sizeof(info)
            if ctypes.windll.user32.GetLastInputInfo(ctypes.byref(info)):
                millis = ctypes.windll.kernel32.GetTickCount() - info.dwTime
                return max(0.0, millis / 1000.0)
        elif sysname == "Linux":
            out = subprocess.run(
                ["xprintidle"], capture_output=True, text=True, timeout=3
            ).stdout.strip()
            if out.isdigit():
                return int(out) / 1000.0
        elif sysname == "Darwin":
            out = subprocess.run(
                ["sh", "-c",
                 "ioreg -c IOHIDSystem | awk '/HIDIdleTime/ {print $NF; exit}'"],
                capture_output=True, text=True, timeout=3,
            ).stdout.strip()
            if out.isdigit():
                return int(out) / 1_000_000_000.0
    except Exception:
        return None
    return None


def get_user_activity() -> dict:
    """État d'activité live : utilisateur présent ?, charge CPU, RAM libre."""
    idle = get_idle_seconds()
    cpu_load = None
    free_ram_mb = None
    if psutil:
        try:
            cpu_load = psutil.cpu_percent(interval=0.3)
            free_ram_mb = int(psutil.virtual_memory().available / (1024 * 1024))
        except Exception:
            pass
    # Si l'idle est inconnu, on retombe sur une heuristique CPU (charge basse ≈ idle).
    if idle is not None:
        is_user_active = idle < IDLE_THRESHOLD_S
    elif cpu_load is not None:
        is_user_active = cpu_load > 35.0
    else:
        is_user_active = True  # par prudence : on suppose l'utilisateur présent
    return {
        "idle_seconds":   idle,
        "is_user_active": is_user_active,
        "cpu_load":       cpu_load,
        "free_ram_mb":    free_ram_mb,
    }


# ── Historique d'usage : 7 jours × 24 h ─────────────────────────────────────

class UsageProfile:
    """Histogramme glissant (EMA) de l'activité utilisateur par (jour, heure)."""

    ALPHA = 0.2  # poids du nouveau point (réactivité de l'EMA)

    def __init__(self, path: Path = PROFILE_FILE):
        self.path = path
        # grid[weekday][hour] = ratio d'activité ∈ [0,1] (1 = utilisateur très présent)
        self.grid = [[0.0] * 24 for _ in range(7)]
        self._load()

    def _load(self) -> None:
        try:
            data = json.loads(self.path.read_text())
            g = data.get("grid")
            if isinstance(g, list) and len(g) == 7:
                self.grid = [[float(x) for x in row] for row in g]
        except Exception:
            pass

    def save(self) -> None:
        try:
            self.path.write_text(json.dumps({"grid": self.grid, "updated": time.time()}))
        except Exception:
            pass

    def record(self, is_active: bool, when: time.struct_time | None = None) -> None:
        t = when or time.localtime()
        wd, hr = t.tm_wday, t.tm_hour
        old = self.grid[wd][hr]
        self.grid[wd][hr] = (1 - self.ALPHA) * old + self.ALPHA * (1.0 if is_active else 0.0)

    def activity_ratio(self, weekday: int, hour: int) -> float:
        return self.grid[weekday][hour]

    def best_slots(self, n: int = 5) -> list[dict]:
        """Les n créneaux (jour, heure) historiquement les plus CREUX = propices pour nous."""
        cells = [
            {"weekday": wd, "hour": hr, "activity": self.grid[wd][hr]}
            for wd in range(7) for hr in range(24)
        ]
        cells.sort(key=lambda c: c["activity"])
        return cells[:n]


# ── Politique de ressources ─────────────────────────────────────────────────

def _is_night(hour: int) -> bool:
    if NIGHT_START <= NIGHT_END:
        return NIGHT_START <= hour < NIGHT_END
    return hour >= NIGHT_START or hour < NIGHT_END  # fenêtre à cheval sur minuit


def resource_policy(activity: dict | None = None,
                    profile: UsageProfile | None = None,
                    is_charging: bool = True) -> dict:
    """
    Décide combien de ressources le nœud peut prendre MAINTENANT.

    Retour : {policy, ram_cap_pct, cpu_cap_pct, reason}
      - 'paused'     : utilisateur actif → on ne touche presque rien.
      - 'background' : journée, utilisateur absent mais créneau historiquement chargé
                       → on prend une part modeste, en arrière-plan, on cède la priorité.
      - 'full'       : nuit ou créneau creux → on maximise (surtout si branché).
    """
    activity = activity or get_user_activity()
    profile = profile or UsageProfile()
    now = time.localtime()
    hour = now.tm_hour
    hist = profile.activity_ratio(now.tm_wday, hour)

    if activity.get("is_user_active"):
        return {"policy": "paused", "ram_cap_pct": 5, "cpu_cap_pct": 5,
                "reason": "utilisateur actif — priorité absolue à l'usage humain"}

    if _is_night(hour) or hist < 0.15:
        cpu = 90 if is_charging else 60
        return {"policy": "full", "ram_cap_pct": 70, "cpu_cap_pct": cpu,
                "reason": f"créneau propice (nuit={_is_night(hour)}, activité_hist={hist:.2f})"}

    return {"policy": "background", "ram_cap_pct": 30, "cpu_cap_pct": 25,
            "reason": f"journée, utilisateur absent mais créneau chargé (hist={hist:.2f})"}


def snapshot() -> dict:
    """Capture complète pour le heartbeat P2P + apprentissage du profil."""
    activity = get_user_activity()
    profile = UsageProfile()
    profile.record(bool(activity["is_user_active"]))
    profile.save()
    pol = resource_policy(activity, profile, is_charging=True)
    return {
        "identity": get_device_identity(),
        "activity": activity,
        "policy":   pol,
        "best_slots": profile.best_slots(5),
    }


if __name__ == "__main__":
    snap = snapshot()
    print(json.dumps(snap, indent=2, default=str))
