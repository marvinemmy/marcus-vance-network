"""
logger.py — Logging centralisé avec niveaux DEBUG/INFO/WARN/ERROR.
Écrit à la fois sur stdout (coloré) et dans node.log (fichier rotatif).
"""

import logging
import sys
from logging.handlers import RotatingFileHandler
from pathlib import Path

# ── Couleurs ANSI pour la console ──────────────────────────────────────────
RESET  = "\033[0m"
GREY   = "\033[90m"
CYAN   = "\033[96m"
YELLOW = "\033[93m"
RED    = "\033[91m"
BOLD   = "\033[1m"

LEVEL_COLORS = {
    logging.DEBUG:   GREY,
    logging.INFO:    CYAN,
    logging.WARNING: YELLOW,
    logging.ERROR:   RED,
    logging.CRITICAL: BOLD + RED,
}

class ColorFormatter(logging.Formatter):
    FMT = "%(asctime)s [%(levelname)-8s] %(name)-20s — %(message)s"
    DATEFMT = "%Y-%m-%d %H:%M:%S"

    def format(self, record: logging.LogRecord) -> str:
        color = LEVEL_COLORS.get(record.levelno, RESET)
        formatter = logging.Formatter(
            fmt=f"{color}{self.FMT}{RESET}",
            datefmt=self.DATEFMT,
        )
        return formatter.format(record)


def get_logger(name: str, log_file: Path | None = None, level: str = "INFO") -> logging.Logger:
    """
    Retourne un logger configuré avec handler console (coloré) et fichier rotatif.

    Args:
        name:     nom du logger (ex: "p2p.node", "p2p.api")
        log_file: chemin du fichier de log (optionnel)
        level:    niveau minimum ("DEBUG", "INFO", "WARNING", "ERROR")
    """
    logger = logging.getLogger(name)

    # Éviter la duplication si déjà configuré
    if logger.handlers:
        return logger

    logger.setLevel(getattr(logging, level.upper(), logging.INFO))

    # Handler console
    ch = logging.StreamHandler(sys.stdout)
    ch.setFormatter(ColorFormatter())
    logger.addHandler(ch)

    # Handler fichier (rotatif : 5 Mo × 3 fichiers)
    if log_file is not None:
        log_file.parent.mkdir(parents=True, exist_ok=True)
        fh = RotatingFileHandler(
            log_file,
            maxBytes=5 * 1024 * 1024,
            backupCount=3,
            encoding="utf-8",
        )
        fh.setFormatter(logging.Formatter(
            fmt="%(asctime)s [%(levelname)-8s] %(name)-20s — %(message)s",
            datefmt="%Y-%m-%d %H:%M:%S",
        ))
        logger.addHandler(fh)

    return logger
