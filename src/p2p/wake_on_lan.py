"""
wake_on_lan.py — Réveil de nœuds P2P à la demande (Wake-on-LAN).

Vision : on ne délègue jamais de calcul à une machine réellement hors-tension, mais une
machine en S5 (soft-off) ou S3 (veille) avec courant de veille (+5VSB) garde sa carte
réseau partiellement alimentée et peut être réveillée par un « magic packet ».

WoL fonctionne sur un LAN (broadcast L2). Dans la flotte P2P, c'est donc un PAIR présent
sur le même réseau local qui réveille un nœud endormi, puis le laisse contribuer (et se
rendormir une fois la tâche finie). Côté serveur cloud (Render), on ne peut pas WoL un nœud
derrière un NAT domestique — d'où le réveil entre pairs LAN.

Self-test (sans réseau) :  python wake_on_lan.py AA:BB:CC:DD:EE:FF
"""

from __future__ import annotations

import re
import socket
import sys

_MAC_RE = re.compile(r"^[0-9A-Fa-f]{2}([:\-]?)(?:[0-9A-Fa-f]{2}\1){4}[0-9A-Fa-f]{2}$")


def normalize_mac(mac: str) -> str:
    """Normalise une MAC en 12 hex minuscules sans séparateur. Lève ValueError si invalide."""
    if not _MAC_RE.match(mac.strip()):
        raise ValueError(f"Adresse MAC invalide : {mac!r}")
    clean = re.sub(r"[:\-]", "", mac.strip()).lower()
    if len(clean) != 12:
        raise ValueError(f"Adresse MAC invalide : {mac!r}")
    return clean


def build_magic_packet(mac: str) -> bytes:
    """Construit le magic packet : 6 octets 0xFF puis 16 répétitions de la MAC (102 octets)."""
    clean = normalize_mac(mac)
    mac_bytes = bytes.fromhex(clean)
    return b"\xff" * 6 + mac_bytes * 16


def send_magic_packet(
    mac: str,
    broadcast: str = "255.255.255.255",
    port: int = 9,
) -> int:
    """
    Envoie le magic packet en broadcast UDP sur le LAN.

    `broadcast` : adresse de diffusion du sous-réseau (ex. 192.168.1.255 pour cibler un
    VLAN précis ; 255.255.255.255 par défaut). `port` : 7 ou 9 conventionnellement.
    Retourne le nombre d'octets envoyés.
    """
    packet = build_magic_packet(mac)
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        return sock.sendto(packet, (broadcast, port))


def wake(mac: str, broadcast: str = "255.255.255.255", port: int = 9, repeat: int = 3) -> bool:
    """
    Réveille un nœud par sa MAC. Envoie le paquet `repeat` fois (les paquets UDP se perdent).
    Retourne True si au moins un envoi a réussi.
    """
    ok = False
    for _ in range(max(1, repeat)):
        try:
            send_magic_packet(mac, broadcast, port)
            ok = True
        except OSError:
            continue
    return ok


if __name__ == "__main__":
    mac = sys.argv[1] if len(sys.argv) > 1 else "AA:BB:CC:DD:EE:FF"
    pkt = build_magic_packet(mac)
    assert len(pkt) == 102, f"taille magic packet inattendue: {len(pkt)}"
    assert pkt[:6] == b"\xff" * 6
    assert pkt[6:12] == bytes.fromhex(normalize_mac(mac))
    print(f"MAC {mac} -> magic packet OK ({len(pkt)} octets, en-tête FF×6 + MAC×16)")
    # Tests de validation
    for bad in ["", "ZZ:ZZ:ZZ:ZZ:ZZ:ZZ", "AA:BB:CC:DD:EE", "1234"]:
        try:
            normalize_mac(bad); print(f"  ÉCHEC: {bad!r} accepté à tort")
        except ValueError:
            print(f"  rejet correct: {bad!r}")
