package com.marcusvance.app

import android.app.*
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.Log
import androidx.core.app.NotificationCompat
import okhttp3.*
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.TimeUnit

class NodeForegroundService : Service() {

    private var client: OkHttpClient? = null
    private var webSocket: WebSocket? = null
    private var nodeUuid: String? = null
    private var prefs: SharedPreferences? = null
    private val handler = Handler(Looper.getMainLooper())
    private var heartbeatRunnable: Runnable? = null
    private var reconnectRunnable: Runnable? = null

    // LLM local — initialisé lazily au premier heartbeat WiFi+charge
    private var llmManager: LlmNodeManager? = null

    companion object {
        const val ACTION_STOP   = "com.marcusvance.app.NODE_STOP"
        const val CHANNEL_ID    = "mvn_node_channel"
        const val NOTIF_ID      = 1002
        const val PREFS_NAME    = "mvn_node_prefs"
        const val KEY_UUID      = "node_uuid"
        const val WS_URL        = "wss://marcus-vance-api.onrender.com/node/connect"
        const val TAG           = "MvnNode"
        const val HEARTBEAT_MS  = 30_000L
        const val RECONNECT_MS  = 15_000L

        // Lisible depuis JS via NodeServiceModule
        @Volatile var currentStatus = "disconnected"
        @Volatile var tasksProcessed = 0
        @Volatile var nodeUuidStatic: String? = null
    }

    // ── Lifecycle ────────────────────────────────────────────────────────────

    override fun onCreate() {
        super.onCreate()
        prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        llmManager = LlmNodeManager(applicationContext)
        createChannel()
        startForeground(NOTIF_ID, buildNotif("Nœud P2P — connexion en cours…"))
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            disconnect()
            stopSelf()
            return START_NOT_STICKY
        }
        // Évite double-connexion si déjà actif
        if (webSocket == null) connect()
        return START_STICKY
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onDestroy() {
        disconnect()
        llmManager?.release()
        super.onDestroy()
    }

    // ── WebSocket ────────────────────────────────────────────────────────────

    private fun connect() {
        nodeUuid = prefs?.getString(KEY_UUID, null) ?: UUID.randomUUID().toString().also {
            prefs?.edit()?.putString(KEY_UUID, it)?.apply()
        }
        nodeUuidStatic = nodeUuid
        setStatus("connecting")

        client = OkHttpClient.Builder()
            .pingInterval(25, TimeUnit.SECONDS)
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(0, TimeUnit.SECONDS)
            .build()

        webSocket = client!!.newWebSocket(
            Request.Builder().url(WS_URL).build(),
            NodeWebSocketListener()
        )
    }

    private fun disconnect() {
        cancelTimers()
        webSocket?.close(1000, "service_stopped")
        webSocket = null
        client?.dispatcher?.executorService?.shutdown()
        client = null
        setStatus("disconnected")
    }

    private fun scheduleReconnect() {
        reconnectRunnable?.let { handler.removeCallbacks(it) }
        reconnectRunnable = Runnable { if (webSocket == null) connect() }
        handler.postDelayed(reconnectRunnable!!, RECONNECT_MS)
    }

    private fun startHeartbeat(ws: WebSocket) {
        heartbeatRunnable?.let { handler.removeCallbacks(it) }
        heartbeatRunnable = object : Runnable {
            override fun run() {
                val llm        = llmManager
                val hasLlm     = llm?.state == LlmNodeManager.ModelState.LOADED
                val dlProgress = llm?.downloadProgress ?: 0
                val heartbeat  = JSONObject().apply {
                    put("type",              "heartbeat")
                    put("wifi_connected",    llm?.isOnWifi() ?: true)
                    put("is_charging",       llm?.isCharging() ?: false)
                    put("free_ram_mb",       getFreeRamMb())
                    put("llm_ready",         hasLlm)
                    put("llm_dl_progress",   dlProgress)
                }
                if (ws.send(heartbeat.toString())) {
                    // Déclencher téléchargement LLM si WiFi+charge et pas encore fait
                    if (llm != null && llm.isOnWifi() && llm.isCharging() &&
                        llm.state == LlmNodeManager.ModelState.NOT_DOWNLOADED) {
                        Thread({ llm.ensureReady(true, true) }, "llm-init").apply { isDaemon = true }.start()
                    }
                    handler.postDelayed(this, HEARTBEAT_MS)
                }
            }
        }
        handler.postDelayed(heartbeatRunnable!!, HEARTBEAT_MS)
    }

    private fun cancelTimers() {
        heartbeatRunnable?.let { handler.removeCallbacks(it) }
        reconnectRunnable?.let { handler.removeCallbacks(it) }
        heartbeatRunnable = null
        reconnectRunnable = null
    }

    // ── WebSocket listener ───────────────────────────────────────────────────

    private inner class NodeWebSocketListener : WebSocketListener() {
        override fun onOpen(ws: WebSocket, response: Response) {
            val ram    = getRamGb()
            val info   = "${Build.MANUFACTURER} ${Build.MODEL}"
            val llm    = llmManager
            val hasLlm = llm?.state == LlmNodeManager.ModelState.LOADED
            ws.send(JSONObject().apply {
                put("type", "handshake")
                put("node_uuid", nodeUuid)
                put("metadata", JSONObject().apply {
                    put("cpu_model", info)
                    put("ram_gb", ram)
                    put("country", "FR")
                    put("capabilities", org.json.JSONArray().apply {
                        put("chunk_text"); put("ngram_index"); put("extractive_summary")
                        if (hasLlm) put("local_infer")
                    })
                })
            }.toString())
            setStatus("connected")
            val llmLabel = if (hasLlm) " · IA locale active" else ""
            updateNotif("Nœud P2P — connecté · contribue au réseau$llmLabel")
            startHeartbeat(ws)

            // Démarrer le téléchargement du modèle si WiFi + charge
            llm?.let { mgr ->
                val wifi     = mgr.isOnWifi()
                val charging = mgr.isCharging()
                if (wifi && charging) {
                    Thread({ mgr.ensureReady(wifi, charging) }, "llm-init").apply { isDaemon = true }.start()
                }
            }
        }

        override fun onMessage(ws: WebSocket, text: String) {
            try {
                val msg = JSONObject(text)
                when (msg.optString("type")) {
                    "task"       -> handleTask(ws, msg)
                    "heartbeat_ack" -> {
                        // Vérifier si le modèle vient de se charger → mettre à jour la notif
                        val llm = llmManager
                        if (llm?.state == LlmNodeManager.ModelState.LOADED) {
                            updateNotif("Nœud P2P — connecté · IA locale active")
                        } else if (llm?.state == LlmNodeManager.ModelState.DOWNLOADING) {
                            updateNotif("Nœud P2P — téléchargement modèle IA : ${llm.downloadProgress}%")
                        }
                    }
                }
            } catch (e: Exception) {
                Log.w(TAG, "onMessage: ${e.message}")
            }
        }

        override fun onClosed(ws: WebSocket, code: Int, reason: String) {
            webSocket = null
            cancelTimers()
            setStatus("connecting")
            scheduleReconnect()
        }

        override fun onFailure(ws: WebSocket, t: Throwable, response: Response?) {
            Log.w(TAG, "WS failure: ${t.message}")
            webSocket = null
            cancelTimers()
            setStatus("error")
            updateNotif("Nœud P2P — reconnexion dans 15s…")
            scheduleReconnect()
        }
    }

    // ── Traitement des tâches ────────────────────────────────────────────────

    private fun handleTask(ws: WebSocket, msg: JSONObject) {
        val type     = msg.optString("task_type", "")
        val payload  = msg.optJSONObject("payload") ?: JSONObject()
        val taskUuid = msg.optString("task_uuid", "")
        val t0       = System.currentTimeMillis()

        val result = try { processTask(type, payload) }
                     catch (e: Exception) { JSONObject().put("error", e.message ?: "erreur") }

        ws.send(JSONObject().apply {
            put("type", "task_result")
            put("task_uuid", taskUuid)
            put("result", result)
            put("elapsed_ms", System.currentTimeMillis() - t0)
        }.toString())

        tasksProcessed++
        NodeServiceModule.emit(applicationContext, "NodeTaskDone", tasksProcessed)
    }

    private fun processTask(type: String, payload: JSONObject): JSONObject = when (type) {
        "echo" -> JSONObject().put("echo", payload)

        "hash" -> {
            val text = payload.optString("text", "")
            var h = 5381L
            for (c in text) h = (h * 31L + c.code) and 0xFFFFFFFFL
            JSONObject().put("hash", h.toString(16).padStart(8, '0'))
        }

        "tokenize" -> {
            val tokens = payload.optString("text", "").trim()
                .split(Regex("\\s+")).filter { it.isNotEmpty() }
            JSONObject().put("count", tokens.size)
        }

        "embedding_preprocess" -> {
            val cleaned = payload.optString("text", "")
                .lowercase().replace(Regex("[^\\w\\s]"), " ")
                .replace(Regex("\\s+"), " ").trim()
            JSONObject().put("text", cleaned)
        }

        "text_analysis" -> {
            val text  = payload.optString("text", "")
            val words = text.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }
            val sents = text.split(Regex("[.!?]+")).filter { it.trim().isNotEmpty() }
            JSONObject().put("word_count", words.size)
                .put("sentence_count", sents.size)
                .put("char_count", text.length)
        }

        "summarize" -> {
            val text  = payload.optString("text", "")
            val sents = text.split(Regex("[.!?]+")).filter { it.trim().isNotEmpty() }
            val summary = if (sents.size <= 2) text
                          else "${sents.first().trim()}. ${sents.last().trim()}."
            JSONObject().put("summary", summary)
        }

        // Découpe un texte long en chunks avec overlap — alimente le RAG d'ELISE
        "chunk_text" -> {
            val text     = payload.optString("text", "")
            val maxChars = payload.optInt("max_chars", 400)
            val overlap  = payload.optInt("overlap_chars", 50)
            val chunks   = chunkText(text, maxChars, overlap)
            val arr      = org.json.JSONArray()
            chunks.forEach { arr.put(it) }
            JSONObject().put("ok", true).put("chunks", arr).put("count", chunks.size)
        }

        // Extrait les n-grams (bi/trigrams) pour l'index de recherche
        "ngram_index" -> {
            val text = payload.optString("text", "")
            val n    = payload.optInt("n", 2)
            val words = text.lowercase()
                .replace(Regex("[^\\w\\s]"), " ")
                .split(Regex("\\s+"))
                .filter { it.length > 2 }
            val ngrams = org.json.JSONArray()
            for (i in 0..words.size - n) {
                ngrams.put(words.subList(i, i + n).joinToString(" "))
            }
            JSONObject().put("ok", true).put("ngrams", ngrams).put("count", ngrams.length())
        }

        // Résumé extractif basé sur TF-IDF simplifié (sans LLM)
        "extractive_summary" -> {
            val text     = payload.optString("text", "")
            val maxSents = payload.optInt("max_sentences", 3)
            JSONObject().put("ok", true).put("summary", extractiveSummary(text, maxSents))
        }

        // Inférence LLM locale via Gemma 2B MediaPipe
        "local_infer" -> {
            val prompt = payload.optString("prompt", "")
            val llm    = llmManager
            when {
                prompt.isBlank() ->
                    JSONObject().put("ok", false).put("error", "prompt_vide")

                llm == null || llm.state != LlmNodeManager.ModelState.LOADED ->
                    JSONObject()
                        .put("ok",           false)
                        .put("not_capable",  true)
                        .put("llm_state",    llm?.state?.name?.lowercase() ?: "not_init")
                        .put("dl_progress",  llm?.downloadProgress ?: 0)

                else -> {
                    val result = llm.infer(prompt)
                    if (result != null) {
                        JSONObject().put("ok", true).put("result", result)
                    } else {
                        JSONObject().put("ok", false).put("error", "inference_failed")
                    }
                }
            }
        }

        else -> JSONObject().put("error", "type_inconnu:$type")
    }

    // ── Chunking avec overlap ────────────────────────────────────────────────

    private fun chunkText(text: String, maxChars: Int, overlapChars: Int): List<String> {
        if (text.length <= maxChars) return listOf(text)
        val chunks = mutableListOf<String>()
        var start = 0
        while (start < text.length) {
            val end = minOf(start + maxChars, text.length)
            // Cherche une coupure propre (espace) proche de la fin
            var cut = end
            if (end < text.length) {
                val spaceIdx = text.lastIndexOf(' ', end)
                if (spaceIdx > start + maxChars / 2) cut = spaceIdx
            }
            chunks.add(text.substring(start, cut).trim())
            start = maxOf(start + 1, cut - overlapChars)
        }
        return chunks.filter { it.isNotEmpty() }
    }

    // ── Résumé extractif TF-IDF simplifié ───────────────────────────────────

    private fun extractiveSummary(text: String, maxSentences: Int): String {
        val sentences = text.split(Regex("[.!?]+")).map { it.trim() }.filter { it.length > 20 }
        if (sentences.size <= maxSentences) return text

        // Fréquence des mots (TF)
        val wordFreq = mutableMapOf<String, Int>()
        text.lowercase().split(Regex("\\W+")).filter { it.length > 3 }.forEach {
            wordFreq[it] = (wordFreq[it] ?: 0) + 1
        }

        // Score chaque phrase par la somme de fréquences de ses mots
        val scored = sentences.map { sent ->
            val score = sent.lowercase().split(Regex("\\W+"))
                .filter { it.length > 3 }
                .sumOf { wordFreq[it] ?: 0 }
            Pair(score, sent)
        }

        return scored.sortedByDescending { it.first }
            .take(maxSentences)
            .sortedBy { sentences.indexOf(it.second) }
            .joinToString(". ") { it.second } + "."
    }

    // ── Status + notification ────────────────────────────────────────────────

    private fun setStatus(status: String) {
        currentStatus = status
        NodeServiceModule.emit(applicationContext, "NodeStatusChange", status)
    }

    private fun getRamGb(): Double = try {
        val mi = ActivityManager.MemoryInfo()
        (getSystemService(ACTIVITY_SERVICE) as ActivityManager).getMemoryInfo(mi)
        Math.round(mi.totalMem.toDouble() / 1_073_741_824 * 10) / 10.0
    } catch (_: Exception) { 4.0 }

    private fun getFreeRamMb(): Long = try {
        val mi = ActivityManager.MemoryInfo()
        (getSystemService(ACTIVITY_SERVICE) as ActivityManager).getMemoryInfo(mi)
        mi.availMem / 1_048_576L
    } catch (_: Exception) { 0L }

    private fun createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val ch = NotificationChannel(
                CHANNEL_ID, "Nœud P2P Marcus Vance",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Maintient la connexion au réseau distribué"
                setShowBadge(false)
                enableVibration(false)
                setSound(null, null)
            }
            (getSystemService(NOTIFICATION_SERVICE) as NotificationManager).createNotificationChannel(ch)
        }
    }

    private fun buildNotif(text: String): Notification {
        val stopIntent = PendingIntent.getService(
            this, 0,
            Intent(this, NodeForegroundService::class.java).apply { action = ACTION_STOP },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("Marcus Vance Network")
            .setContentText(text)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setOngoing(true)
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .addAction(0, "Arrêter le nœud", stopIntent)
            .build()
    }

    private fun updateNotif(text: String) {
        (getSystemService(NOTIFICATION_SERVICE) as NotificationManager)
            .notify(NOTIF_ID, buildNotif(text))
    }
}
