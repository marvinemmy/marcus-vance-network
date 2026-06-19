package com.marcusvance.app

import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.util.Log
import java.io.File
import java.security.MessageDigest

/**
 * Vérifie que l'APK téléchargé est signé avec le même certificat que l'app installée.
 *
 * Sécurité : empêche l'installation d'un APK malveillant téléchargé depuis
 * un miroir compromis ou via un MITM. La comparaison porte sur le SHA-256
 * du certificat de signature, pas le contenu du fichier.
 */
object ApkSignatureVerifier {

    private const val TAG = "MvnUpdate"

    fun verify(context: Context, apkFile: File): Boolean {
        return try {
            val pm = context.packageManager

            val installedCerts = getInstalledCerts(context, pm) ?: return false
            val apkCerts       = getApkCerts(pm, apkFile)       ?: return false

            // Un seul certificat commun suffit (chaîne de rotation possible)
            val match = installedCerts.any { inst ->
                apkCerts.any { apk -> inst.contentEquals(apk) }
            }

            if (!match) Log.e(TAG, "Signature APK invalide — installation refusée")
            match

        } catch (e: Exception) {
            Log.e(TAG, "verify() error: ${e.message}")
            false
        }
    }

    @Suppress("DEPRECATION")
    private fun getInstalledCerts(context: Context, pm: PackageManager): List<ByteArray>? {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            val info = pm.getPackageInfo(context.packageName, PackageManager.GET_SIGNING_CERTIFICATES)
            info.signingInfo?.apkContentsSigners?.map { sha256(it.toByteArray()) }
        } else {
            val info = pm.getPackageInfo(context.packageName, PackageManager.GET_SIGNATURES)
            info.signatures?.map { sha256(it.toByteArray()) }
        }
    }

    @Suppress("DEPRECATION")
    private fun getApkCerts(pm: PackageManager, apkFile: File): List<ByteArray>? {
        val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P)
            PackageManager.GET_SIGNING_CERTIFICATES
        else
            PackageManager.GET_SIGNATURES

        val info = pm.getPackageArchiveInfo(apkFile.absolutePath, flags) ?: return null

        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            info.signingInfo?.apkContentsSigners?.map { sha256(it.toByteArray()) }
        } else {
            info.signatures?.map { sha256(it.toByteArray()) }
        }
    }

    private fun sha256(bytes: ByteArray): ByteArray =
        MessageDigest.getInstance("SHA-256").digest(bytes)
}
