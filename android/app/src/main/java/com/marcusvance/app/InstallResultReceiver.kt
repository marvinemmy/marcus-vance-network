package com.marcusvance.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.util.Log

/**
 * Reçoit le résultat de la session PackageInstaller.
 * Nettoie l'APK téléchargé après installation (succès ou échec).
 */
class InstallResultReceiver : BroadcastReceiver() {

    companion object {
        const val ACTION_INSTALL_RESULT = "com.marcusvance.app.INSTALL_RESULT"
        private  const val TAG          = "MvnUpdate"
    }

    override fun onReceive(context: Context, intent: Intent) {
        val status  = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, -1)
        val message = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: ""

        when (status) {
            PackageInstaller.STATUS_SUCCESS -> {
                Log.i(TAG, "Installation réussie")
                ApkDownloader.apkFile(context).delete()
            }

            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                // L'utilisateur doit confirmer manuellement (autoriser sources inconnues, etc.)
                // Android fournit l'intent de confirmation dans l'extra Intent.EXTRA_INTENT
                val confirmIntent = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
                if (confirmIntent != null) {
                    context.startActivity(confirmIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                }
            }

            else -> {
                Log.e(TAG, "Installation échouée (status=$status): $message")
                // Conserver l'APK pour permettre une nouvelle tentative via notification
            }
        }
    }
}
