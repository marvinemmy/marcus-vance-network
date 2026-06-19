package com.marcusvance.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import java.io.File

/**
 * Déclenché par l'action "Installer" dans la notification de mise à jour.
 * Vérifie une dernière fois la signature avant de lancer la session PackageInstaller.
 */
class InstallActionReceiver : BroadcastReceiver() {

    companion object {
        const val ACTION_INSTALL  = "com.marcusvance.app.UPDATE_INSTALL"
        const val EXTRA_APK_PATH  = "apk_path"
        private  const val TAG    = "MvnUpdate"
    }

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != ACTION_INSTALL) return

        val path = intent.getStringExtra(EXTRA_APK_PATH) ?: run {
            Log.e(TAG, "EXTRA_APK_PATH manquant")
            return
        }

        val apkFile = File(path)
        if (!apkFile.exists()) {
            Log.e(TAG, "APK introuvable : $path")
            UpdateNotifier.dismiss(context)
            return
        }

        if (!ApkSignatureVerifier.verify(context, apkFile)) {
            Log.e(TAG, "Signature invalide — installation annulée")
            UpdateNotifier.dismiss(context)
            apkFile.delete()
            return
        }

        Log.i(TAG, "Signature OK — lancement de l'installation")
        UpdateNotifier.dismiss(context)
        ApkInstaller.install(context, apkFile)
    }
}
