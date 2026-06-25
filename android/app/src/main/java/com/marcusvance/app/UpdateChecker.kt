package com.marcusvance.app

import android.content.Context
import android.util.Log
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/**
 * Interroge le backend MVN (api.marcusvance.com) pour détecter une nouvelle version.
 * (Avant : API GitHub — abandonné car le repo est privé, donc l'API publique 404.)
 * Le backend renvoie un JSON compatible : { tag_name, assets:[{name, browser_download_url}] }.
 * Retourne UpdateInfo si une version plus récente existe, null sinon.
 */
object UpdateChecker {

    private const val TAG     = "MvnUpdate"
    private const val API_URL = "https://api.marcusvance.com/api/app/latest"

    data class UpdateInfo(
        val tagName: String,   // ex: "v1.8.0"
        val version: String,   // ex: "1.8.0" (sans "v")
        val apkUrl:  String,   // browser_download_url de l'asset .apk
    )

    fun check(context: Context): UpdateInfo? {
        return try {
            val client = OkHttpClient.Builder()
                .connectTimeout(15, TimeUnit.SECONDS)
                .readTimeout(20, TimeUnit.SECONDS)
                .build()

            val req = Request.Builder()
                .url(API_URL)
                .header("Accept", "application/vnd.github+json")
                .header("X-GitHub-Api-Version", "2022-11-28")
                .build()

            val body = client.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) { Log.w(TAG, "GitHub API ${resp.code}"); return null }
                resp.body?.string() ?: return null
            }

            val json    = JSONObject(body)
            val tagName = json.getString("tag_name")             // "v1.8.0"
            val remote  = tagName.trimStart('v')                 // "1.8.0"

            val local = context.packageManager
                .getPackageInfo(context.packageName, 0).versionName ?: return null

            if (!isNewer(remote, local)) {
                Log.d(TAG, "Déjà à jour ($local)")
                return null
            }

            // Chercher l'asset .apk dans la release
            val assets = json.optJSONArray("assets") ?: JSONArray()
            val apkUrl = (0 until assets.length())
                .map { assets.getJSONObject(it) }
                .firstOrNull { it.getString("name").endsWith(".apk") }
                ?.getString("browser_download_url")
                ?: return null.also { Log.w(TAG, "Aucun asset .apk dans la release $tagName") }

            Log.i(TAG, "Mise à jour disponible : $local → $remote")
            UpdateInfo(tagName = tagName, version = remote, apkUrl = apkUrl)

        } catch (e: Exception) {
            Log.e(TAG, "check() error: ${e.message}")
            null
        }
    }

    // Comparaison sémantique : retourne true si remote > local
    fun isNewer(remote: String, local: String): Boolean {
        fun parse(v: String) = v.trimStart('v').split('.').map { it.toIntOrNull() ?: 0 }
        val r = parse(remote)
        val l = parse(local)
        for (i in 0 until maxOf(r.size, l.size)) {
            val rv = r.getOrElse(i) { 0 }
            val lv = l.getOrElse(i) { 0 }
            if (rv > lv) return true
            if (rv < lv) return false
        }
        return false
    }
}
