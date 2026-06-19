package com.marcusvance.app

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build
import android.util.Log
import java.io.File

/**
 * Installe un APK via l'API PackageInstaller session-based (API 21+).
 *
 * Ne nécessite pas FileProvider : les bytes sont écrits directement dans
 * la session, sans exposer l'URI du fichier à une autre app.
 *
 * Avec REQUEST_INSTALL_PACKAGES + UPDATE_PACKAGES_WITHOUT_USER_ACTION (API 31+),
 * si l'app a déjà obtenu le rôle installateur via une précédente session,
 * les mises à jour ultérieures seront silencieuses (même certificat).
 */
object ApkInstaller {

    private const val TAG        = "MvnUpdate"
    private const val SESSION_NAME = "marcus-update.apk"

    fun install(context: Context, apkFile: File) {
        val installer = context.packageManager.packageInstaller
        val params    = buildSessionParams(context)

        val sessionId = installer.createSession(params)
        val session   = installer.openSession(sessionId)

        try {
            // Écriture des bytes APK dans la session (pas d'URI, pas de FileProvider)
            session.openWrite(SESSION_NAME, 0, apkFile.length()).use { out ->
                apkFile.inputStream().buffered().use { it.copyTo(out) }
                session.fsync(out)
            }

            // L'intent de résultat est envoyé à InstallResultReceiver
            val resultIntent = Intent(context, InstallResultReceiver::class.java).apply {
                action = InstallResultReceiver.ACTION_INSTALL_RESULT
                putExtra("session_id", sessionId)
            }
            val pi = PendingIntent.getBroadcast(
                context, sessionId, resultIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE,
            )

            session.commit(pi.intentSender)
            Log.i(TAG, "Session PackageInstaller $sessionId commitée")

        } catch (e: Exception) {
            Log.e(TAG, "install() error: ${e.message}")
            session.abandon()
        } finally {
            session.close()
        }
    }

    private fun buildSessionParams(context: Context): PackageInstaller.SessionParams {
        return PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(context.packageName)

            // Réduit l'interaction utilisateur pour les mises à jour
            // (actif uniquement si l'app est reconnue comme installateur de confiance)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                setRequestUpdateOwnership(true)
            }

            // Installation silencieuse sans interaction (API 33+, soumis aux permissions système)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
            }
        }
    }
}
