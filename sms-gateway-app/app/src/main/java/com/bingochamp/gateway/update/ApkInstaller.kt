package com.bingochamp.gateway.update

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.util.concurrent.TimeUnit

data class ApkInstallResult(
    val success: Boolean,
    val message: String,
    val needsUnknownSources: Boolean = false,
    val apkPath: String? = null,
)

object ApkInstaller {
    private val client = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(120, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .build()

    fun canRequestInstall(context: Context): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.packageManager.canRequestPackageInstalls()
        } else {
            true
        }
    }

    fun openUnknownSourcesSettings(context: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.startActivity(
                Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES).apply {
                    data = Uri.parse("package:${context.packageName}")
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
            )
        }
    }

    fun downloadApk(context: Context, downloadUrl: String): ApkInstallResult {
        val url = downloadUrl.trim()
        if (!url.startsWith("http")) {
            return ApkInstallResult(false, "Invalid download URL")
        }
        if (!canRequestInstall(context)) {
            return ApkInstallResult(
                success = false,
                message = "Allow installing apps from this source, then tap Update again",
                needsUnknownSources = true,
            )
        }

        val dir = File(context.cacheDir, "apk").apply { mkdirs() }
        val outFile = File(dir, "bingo-champ-gateway-update.apk")
        if (outFile.exists()) outFile.delete()

        val request = Request.Builder().url(url).get().build()
        client.newCall(request).execute().use { response ->
            if (!response.isSuccessful) {
                return ApkInstallResult(false, "Download failed (HTTP ${response.code})")
            }
            val body = response.body ?: return ApkInstallResult(false, "Empty APK download")
            outFile.outputStream().use { output ->
                body.byteStream().use { input -> input.copyTo(output) }
            }
        }
        if (!outFile.exists() || outFile.length() < 100_000) {
            return ApkInstallResult(false, "Downloaded APK looks incomplete")
        }

        return ApkInstallResult(
            success = true,
            message = "Download complete — opening installer",
            apkPath = outFile.absolutePath,
        )
    }

    fun launchInstaller(context: Context, apkPath: String): ApkInstallResult {
        val file = File(apkPath)
        if (!file.exists()) return ApkInstallResult(false, "Downloaded APK file not found")
        val uri = FileProvider.getUriForFile(
            context,
            "${context.packageName}.fileprovider",
            file,
        )
        val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
        return ApkInstallResult(true, "Install prompt opened — confirm to update")
    }
}
