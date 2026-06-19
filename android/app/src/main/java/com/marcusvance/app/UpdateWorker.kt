package com.marcusvance.app

import android.content.Context
import android.util.Log
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * Worker WorkManager — s'exécute en arrière-plan toutes les 24h.
 * Pipeline :
 *   1. Vérifier la version sur GitHub
 *   2. Télécharger l'APK si mise à jour disponible
 *   3. Vérifier la signature
 *   4. Afficher la notification "Prêt à installer"
 *
 * Si une étape échoue : Result.retry() (WorkManager réessaie avec back-off exponentiel).
 */
class UpdateWorker(
    private val ctx: Context,
    params: WorkerParameters,
) : CoroutineWorker(ctx, params) {

    companion object {
        const val TAG = "MvnUpdate"
    }

    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        try {
            // 1 — Vérification de version
            Log.d(TAG, "Vérification de mise à jour…")
            val info = UpdateChecker.check(ctx) ?: return@withContext Result.success()

            // 2 — Téléchargement
            Log.i(TAG, "Téléchargement ${info.version}…")
            val apkFile = ApkDownloader.download(ctx, info.apkUrl)
                ?: return@withContext Result.retry()

            // 3 — Vérification de signature
            if (!ApkSignatureVerifier.verify(ctx, apkFile)) {
                Log.e(TAG, "Signature invalide — APK supprimé")
                apkFile.delete()
                return@withContext Result.failure()
            }

            // 4 — Notification
            Log.i(TAG, "APK validé — notification envoyée")
            UpdateNotifier.showReady(ctx, apkFile.absolutePath, info.version)

            Result.success()

        } catch (e: Exception) {
            Log.e(TAG, "UpdateWorker error: ${e.message}")
            Result.retry()
        }
    }
}
