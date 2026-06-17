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
                if (ws.send("""{"type":"heartbeat"}""")) {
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
            val ram  = getRamGb()
            val info = "${Build.MANUFACTURER} ${Build.MODEL}"
            ws.send(JSONObject().apply {
                put("type", "handshake")
                put("node_uuid", nodeUuid)
                put("metadata", JSONObject().apply {
                    put("cpu_model", info)
                    put("ram_gb", ram)
                    put("country", "FR")
                })
            }.toString())
            setStatus("connected")
            updateNotif("Nœud P2P — connecté · contribue au réseau")
            startHeartbeat(ws)
        }

        override fun onMessage(ws: WebSocket, text: String) {
            try {
                val msg = JSONObject(text)
                if (msg.getString("type") == "task") handleTask(ws, msg)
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

        else -> JSONObject().put("error", "type_inconnu:$type")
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
