package com.marcusvance.app

import android.content.Context
import android.content.Intent
import android.os.Build
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule

class NodeServiceModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    init { instance = this }

    override fun getName() = "NodeService"

    // Démarrer le nœud (foreground service Android)
    @ReactMethod
    fun start(promise: Promise) {
        try {
            val intent = Intent(reactContext, NodeForegroundService::class.java)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O)
                reactContext.startForegroundService(intent)
            else
                reactContext.startService(intent)
            promise.resolve("ok")
        } catch (e: Exception) {
            promise.reject("START_ERROR", e.message)
        }
    }

    // Arrêter proprement le nœud
    @ReactMethod
    fun stop(promise: Promise) {
        try {
            val intent = Intent(reactContext, NodeForegroundService::class.java).apply {
                action = NodeForegroundService.ACTION_STOP
            }
            reactContext.startService(intent)
            promise.resolve("ok")
        } catch (e: Exception) {
            promise.reject("STOP_ERROR", e.message)
        }
    }

    // Lire le statut courant sans event
    @ReactMethod
    fun getStatus(promise: Promise) {
        val map = Arguments.createMap().apply {
            putString("status", NodeForegroundService.currentStatus)
            putString("nodeUuid", NodeForegroundService.nodeUuidStatic)
            putInt("tasksProcessed", NodeForegroundService.tasksProcessed)
        }
        promise.resolve(map)
    }

    // Requis pour NativeEventEmitter côté JS
    @ReactMethod fun addListener(eventName: String) {}
    @ReactMethod fun removeListeners(count: Int) {}

    // ── Emit vers JS ────────────────────────────────────────────────────────

    companion object {
        private var instance: NodeServiceModule? = null

        fun emit(context: Context, event: String, data: Any) {
            instance?.let { mod ->
                try {
                    if (mod.reactContext.hasActiveReactInstance()) {
                        mod.reactContext
                            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                            .emit(event, data)
                    }
                } catch (_: Exception) {}
            }
        }
    }
}
