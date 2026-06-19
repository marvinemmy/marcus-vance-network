package com.marcusvance.app

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

/**
 * Affiche une notification "Marcus — Mise à jour prête".
 * L'action "Installer" déclenche InstallActionReceiver, qui appelle ApkInstaller.
 */
object UpdateNotifier {

    const val CHANNEL_ID = "mvn_update_channel"
    const val NOTIF_ID   = 1003

    fun showReady(context: Context, apkPath: String, version: String) {
        ensureChannel(context)

        val installIntent = Intent(context, InstallActionReceiver::class.java).apply {
            action = InstallActionReceiver.ACTION_INSTALL
            putExtra(InstallActionReceiver.EXTRA_APK_PATH, apkPath)
        }
        val installPi = PendingIntent.getBroadcast(
            context, 0, installIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val notif = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_sys_download_done)
            .setContentTitle("Marcus $version — Mise à jour prête")
            .setContentText("Nouvelle version disponible. Appuyez pour installer.")
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .addAction(
                android.R.drawable.ic_menu_upload,
                "Installer",
                installPi,
            )
            .build()

        NotificationManagerCompat.from(context).notify(NOTIF_ID, notif)
    }

    fun dismiss(context: Context) {
        NotificationManagerCompat.from(context).cancel(NOTIF_ID)
    }

    private fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val mgr = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (mgr.getNotificationChannel(CHANNEL_ID) != null) return
        mgr.createNotificationChannel(
            NotificationChannel(
                CHANNEL_ID,
                "Mises à jour Marcus",
                NotificationManager.IMPORTANCE_HIGH,
            ).apply { description = "Notifications de mise à jour automatique" }
        )
    }
}
