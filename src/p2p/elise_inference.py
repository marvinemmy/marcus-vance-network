"""
elise_inference.py — Moteur d'inférence local Élise pour les nœuds P2P.

Charge le modèle GGUF d'Élise via llama-cpp-python et expose une interface
d'inférence synchrone. Si le modèle n'est pas disponible localement, le nœud
annonce capability=False et refuse les requêtes d'inférence (elles remontent
automatiquement au serveur GCP).

Format du modèle : GGUF Q4_K_M (~4.5 GB)
  Obtenu via : bash EliseFinetune/convert_to_gguf.sh
  Déposer dans le dossier data/ du nœud ou définir MVN_ELISE_MODEL_PATH.
"""

import time
from pathlib import Path
from typing import Optional

from config import ELISE_MODEL_PATH, LOG_FILE
from logger import get_logger

log = get_logger("p2p.inference", LOG_FILE)

MAX_TOKENS   = 512
TEMPERATURE  = 0.72
TOP_P        = 0.90
N_CTX        = 4096   # fenêtre de contexte
N_GPU_LAYERS = -1     # -1 = charger sur GPU si dispo (CUDA/Metal), 0 = CPU uniquement


class EliseInferenceEngine:
    """
    Wrapper llama-cpp-python pour le modèle GGUF d'Élise.
    Thread-safe via un verrou sur chaque appel d'inférence.
    """

    def __init__(self) -> None:
        self._llm          = None
        self._model_path   = None
        self._load_ts      = None
        self._infer_count  = 0
        self._infer_errors = 0
        import threading
        self._lock = threading.Lock()
        self._load_model()

    # ── Chargement ────────────────────────────────────────────────────────────

    def _load_model(self) -> None:
        model_path = Path(ELISE_MODEL_PATH)
        if not model_path.exists():
            log.info(
                "Modèle Élise absent — inférence locale désactivée | path=%s", model_path
            )
            return

        try:
            from llama_cpp import Llama
        except ImportError:
            log.warning(
                "llama-cpp-python non installé — inférence locale désactivée. "
                "Installer : pip install llama-cpp-python"
            )
            return

        log.info("Chargement modèle Élise | path=%s", model_path)
        t0 = time.time()
        try:
            self._llm = Llama(
                model_path   = str(model_path),
                n_ctx        = N_CTX,
                n_gpu_layers = N_GPU_LAYERS,
                verbose      = False,
            )
            self._model_path = str(model_path)
            self._load_ts    = time.time()
            log.info(
                "Modèle chargé — inférence locale activée | elapsed=%.1fs gpu_layers=%d",
                time.time() - t0, N_GPU_LAYERS,
            )
        except Exception as exc:
            log.error("Échec chargement modèle | error=%s", exc)
            self._llm = None

    # ── Propriétés ───────────────────────────────────────────────────────────

    @property
    def available(self) -> bool:
        return self._llm is not None

    def stats(self) -> dict:
        return {
            "available":     self.available,
            "model_path":    self._model_path,
            "loaded_at":     self._load_ts,
            "infer_count":   self._infer_count,
            "infer_errors":  self._infer_errors,
        }

    # ── Inférence ─────────────────────────────────────────────────────────────

    def infer(
        self,
        messages:   list,
        max_tokens: int   = MAX_TOKENS,
        temperature: float = TEMPERATURE,
        top_p:       float = TOP_P,
    ) -> Optional[str]:
        """
        Génère une réponse d'Élise.

        messages : liste de {"role": "system"|"user"|"assistant", "content": "..."}
        Retourne le texte de la réponse, ou None si erreur / modèle indisponible.
        """
        if not self._llm:
            return None

        with self._lock:
            try:
                prompt = self._format_llama3(messages)
                t0     = time.time()
                result = self._llm(
                    prompt,
                    max_tokens  = max_tokens,
                    temperature = temperature,
                    top_p       = top_p,
                    stop        = ["<|eot_id|>", "<|end_of_text|>"],
                )
                elapsed = time.time() - t0
                text    = result["choices"][0]["text"].strip()
                tokens  = result["usage"]["completion_tokens"]

                self._infer_count += 1
                log.debug(
                    "infer_ok | tokens=%d elapsed=%.2fs tok/s=%.1f",
                    tokens, elapsed, tokens / elapsed if elapsed > 0 else 0,
                )
                return text

            except Exception as exc:
                self._infer_errors += 1
                log.error("infer_error | error=%s", exc)
                return None

    # ── Formatage Llama 3 Instruct ────────────────────────────────────────────

    @staticmethod
    def _format_llama3(messages: list) -> str:
        parts = ["<|begin_of_text|>"]
        for msg in messages:
            role    = msg.get("role", "user")
            content = msg.get("content", "")
            parts.append(
                f"<|start_header_id|>{role}<|end_header_id|>\n\n{content}<|eot_id|>"
            )
        parts.append("<|start_header_id|>assistant<|end_header_id|>\n\n")
        return "".join(parts)


# ── Singleton ─────────────────────────────────────────────────────────────────

_engine: Optional[EliseInferenceEngine] = None


def get_engine() -> EliseInferenceEngine:
    global _engine
    if _engine is None:
        _engine = EliseInferenceEngine()
    return _engine
