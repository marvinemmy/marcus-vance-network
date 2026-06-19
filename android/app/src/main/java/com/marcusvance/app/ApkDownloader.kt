package com.marcusvance.app

import android.content.Context
import android.util.Log
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.util.concurrent.TimeUnit

/**
 * Télécharge l'APK dans le répertoire interne de l'app (filesDir/updates/).
 * Reprend jusqu'à 3 fois en cas d'erreur réseau.
 * Utilise filesDir (pas cacheDir) pour que l'OS ne supprime pas le fichier
 * avant que l'utilisateur n'ait eu le temps d'installer.
 */
object ApkDownloader {

    private const val TAG     = "MvnUpdate"
    private const val RETRIES = 3
    private const val APK_NAME = "marcus-update.apk"

    fun apkFile(context: Context): File {
        val dir = File(context.filesDir, "updates")
        dir.mkdirs()
        return File(dir, APK_NAME)
    }

    /**
     * @param progressCallback optionnel, reçoit [0..100]
     * @return le fichier téléchargé, ou null en cas d'échec définitif
     */
    fun download(
        context: Context,
        url: String,
        progressCallback: ((Int) -> Unit)? = null,
    ): File? {
        val dest = apkFile(context)

        val client = OkHttpClient.Builder()
            .connectTimeout(30, TimeUnit.SECONDS)
            .readTimeout(120, TimeUnit.SECONDS)
            .build()

        repeat(RETRIES) { attempt ->
            try {
                val req = Request.Builder().url(url).build()
                client.newCall(req).execute().use { resp ->
                    if (!resp.isSuccessful) {
                        Log.w(TAG, "HTTP ${resp.code} (tentative ${attempt + 1})")
                        return@use
                    }

                    val body          = resp.body ?: return@use
                    val contentLength = body.contentLength().takeIf { it > 0 } ?: -1L

                    dest.outputStream().buffered().use { out ->
                        body.byteStream().use { inp ->
                            val buf      = ByteArray(8 * 1024)
                            var written  = 0L
                            var read: Int
                            while (inp.read(buf).also { read = it } != -1) {
                                out.write(buf, 0, read)
                                written += read
                                if (contentLength > 0) {
                                    progressCallback?.invoke((written * 100 / contentLength).toInt())
                                }
                            }
                        }
                    }

                    Log.i(TAG, "APK téléchargé : ${dest.length() / 1024} Ko")
                    return dest
                }
            } catch (e: Exception) {
                Log.w(TAG, "Tentative ${attempt + 1} échouée : ${e.message}")
                dest.delete()  // fichier partiel → supprimé
            }
        }

        Log.e(TAG, "Téléchargement échoué après $RETRIES tentatives")
        return null
    }
}
