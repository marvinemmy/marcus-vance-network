package com.marcusvance.app

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.BatteryManager
import android.util.Log
import com.google.mediapipe.tasks.genai.llminference.LlmInference
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.locks.ReentrantLock

/**
 * LlmNodeManager — Téléchargement et inférence LLM locale pour les nœuds P2P.
 *
 * Modèle : Gemma 2B IT CPU int4 (~1.3GB) via MediaPipe.
 * Le téléchargement n'a lieu que sur WiFi + en charge pour protéger
 * la batterie et le forfait data de l'utilisateur.
 *
 * Cycle de vie :
 *   NOT_DOWNLOADED → (WiFi+charge) → DOWNLOADING → READY → LOADING → LOADED
 *                                                                   ↓
 *                                                             infer(prompt) → String
 */
class LlmNodeManager(private val context: Context) {

    enum class ModelState {
        NOT_DOWNLOADED, DOWNLOADING, READY, LOADING, LOADED, ERROR
    }

    companion object {
        const val TAG               = "LlmNodeManager"
        const val MODEL_FILENAME    = "elise_llm_model.bin"
        const val MODEL_INFO_URL    = "https://marcus-vance-api.onrender.com/node/model-info"
        const val MIN_FREE_SPACE_MB = 2_048L   // 2GB libres requis avant téléchargement
        const val MAX_TOKENS        = 512
    }

    @Volatile var state            = ModelState.NOT_DOWNLOADED
    @Volatile var downloadProgress = 0  // 0–100

    private var llm: LlmInference? = null
    private val inferLock          = ReentrantLock()
    private val modelFile          = File(context.filesDir, MODEL_FILENAME)

    // ── État ────────────────────────────────────────────────────────────────────

    fun isModelDownloaded(): Boolean =
        modelFile.exists() && modelFile.length() > 500_000_000L  // > 500MB = téléchargement valide

    fun getStatus(): JSONObject = JSONObject()
        .put("state",             state.name.lowercase())
        .put("download_progress", downloadProgress)
        .put("model_downloaded",  isModelDownloaded())
        .put("model_size_mb",     if (modelFile.exists()) modelFile.length() / 1_048_576L else 0)

    // ── Point d'entrée principal ─────────────────────────────────────────────

    /**
     * Appelé à chaque connexion WiFi + mise en charge.
     * Si le modèle n'est pas là → télécharge.
     * Si le modèle est là mais pas chargé → charge en mémoire.
     */
    fun ensureReady(wifi: Boolean, charging: Boolean) {
        when {
            state == ModelState.LOADED    -> return
            state == ModelState.LOADING   -> return
            state == ModelState.DOWNLOADING -> return

            isModelDownloaded() -> loadModelAsync()

            wifi && charging -> {
                val freeMb = modelFile.parentFile?.freeSpace?.div(1_048_576L) ?: 0L
                if (freeMb >= MIN_FREE_SPACE_MB) {
                    downloadModelAsync()
                } else {
                    Log.w(TAG, "Espace insuffisant pour le modèle : ${freeMb}MB libres")
                }
            }
        }
    }

    // ── Téléchargement ────────────────────────────────────────────────────────

    private fun downloadModelAsync() {
        if (state == ModelState.DOWNLOADING) return
        state = ModelState.DOWNLOADING
        downloadProgress = 0

        Thread(::downloadModel, "llm-download").apply { isDaemon = true }.start()
    }

    private fun downloadModel() {
        val tmpFile = File(context.filesDir, "$MODEL_FILENAME.tmp")
        try {
            // 1. Récupérer l'URL depuis le serveur
            val modelUrl = fetchModelUrl()
            Log.i(TAG, "Téléchargement modèle depuis : $modelUrl")

            // 2. Télécharger avec progression
            val conn = URL(modelUrl).openConnection() as HttpURLConnection
            conn.connectTimeout = 15_000
            conn.readTimeout    = 60_000
            conn.connect()

            val totalBytes = conn.contentLengthLong.takeIf { it > 0L } ?: 1_300_000_000L

            conn.inputStream.use { input ->
                FileOutputStream(tmpFile).use { output ->
                    val buf = ByteArray(65_536)
                    var downloaded = 0L
                    var bytes: Int
                    while (input.read(buf).also { bytes = it } != -1) {
                        output.write(buf, 0, bytes)
                        downloaded += bytes
                        downloadProgress = ((downloaded * 100L) / totalBytes).toInt().coerceIn(0, 99)
                    }
                }
            }

            // 3. Renommer atomiquement une fois complet
            tmpFile.renameTo(modelFile)
            downloadProgress = 100
            Log.i(TAG, "Modèle téléchargé : ${modelFile.length() / 1_048_576L}MB")

            state = ModelState.READY
            loadModelAsync()

        } catch (e: Exception) {
            Log.e(TAG, "Échec téléchargement : ${e.message}")
            tmpFile.delete()
            state = ModelState.ERROR
        }
    }

    private fun fetchModelUrl(): String {
        return try {
            val conn = URL(MODEL_INFO_URL).openConnection() as HttpURLConnection
            conn.connectTimeout = 8_000
            conn.readTimeout    = 8_000
            conn.connect()
            val body = conn.inputStream.bufferedReader().readText()
            JSONObject(body).getString("url")
        } catch (e: Exception) {
            // Fallback : URL par défaut si le serveur ne répond pas
            Log.w(TAG, "Impossible de récupérer l'URL du modèle, fallback utilisé : ${e.message}")
            "https://storage.googleapis.com/mediapipe-models/llm_inference/gemma-2b-it-cpu-int4.bin"
        }
    }

    // ── Chargement en mémoire ─────────────────────────────────────────────────

    private fun loadModelAsync() {
        if (state == ModelState.LOADED || state == ModelState.LOADING) return
        state = ModelState.LOADING

        Thread(::loadModel, "llm-load").apply { isDaemon = true }.start()
    }

    private fun loadModel() {
        try {
            Log.i(TAG, "Chargement du modèle en mémoire…")
            val options = LlmInference.LlmInferenceOptions.builder()
                .setModelPath(modelFile.absolutePath)
                .setMaxTokens(MAX_TOKENS)
                .setTopK(40)
                .setTemperature(0.7f)
                .setRandomSeed(42)
                .build()

            llm   = LlmInference.createFromOptions(context, options)
            state = ModelState.LOADED
            Log.i(TAG, "Modèle LLM chargé — prêt pour l'inférence P2P")

        } catch (e: Exception) {
            Log.e(TAG, "Échec chargement modèle : ${e.message}")
            state = ModelState.ERROR
            llm   = null
        }
    }

    // ── Inférence ─────────────────────────────────────────────────────────────

    /**
     * Exécute une inférence locale.
     * Thread-safe via ReentrantLock (une inférence à la fois).
     * Retourne null si le modèle n'est pas chargé.
     */
    fun infer(prompt: String): String? {
        if (state != ModelState.LOADED || llm == null) return null

        inferLock.lock()
        return try {
            // Format Gemma IT : <start_of_turn>user\n...<end_of_turn>\n<start_of_turn>model\n
            val formatted = buildString {
                append("<start_of_turn>user\n")
                append(prompt.take(1000))  // max 1000 chars en entrée
                append("<end_of_turn>\n<start_of_turn>model\n")
            }
            val result = llm!!.generateResponse(formatted)
            // Retirer les balises Gemma si présentes dans la sortie
            result?.replace("<end_of_turn>", "")?.trim()
        } catch (e: Exception) {
            Log.e(TAG, "Inference error: ${e.message}")
            null
        } finally {
            inferLock.unlock()
        }
    }

    // ── Utilitaires réseau / batterie ─────────────────────────────────────────

    fun isOnWifi(): Boolean {
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            ?: return false
        val net = cm.activeNetwork ?: return false
        val caps = cm.getNetworkCapabilities(net) ?: return false
        return caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
    }

    fun isCharging(): Boolean {
        val bm = context.getSystemService(Context.BATTERY_SERVICE) as? BatteryManager
            ?: return false
        return bm.isCharging
    }

    fun release() {
        try { llm?.close() } catch (_: Exception) {}
        llm   = null
        state = if (isModelDownloaded()) ModelState.READY else ModelState.NOT_DOWNLOADED
    }
}
