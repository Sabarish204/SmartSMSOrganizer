package com.smartsms.organizer.nativeplugins

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Self-hosted in-app APK updater for public GitHub Releases.
 * Enforces HTTPS + GitHub host allowlist on every redirect, verifies SHA-256
 * when provided, and launches Android's system Package Installer via FileProvider.
 */
@CapacitorPlugin(name = "AppUpdater")
class AppUpdaterPlugin : Plugin() {
    companion object {
        private const val EVENT_PROGRESS = "downloadProgress"
        private const val MAX_REDIRECTS = 5
        private const val CONNECT_TIMEOUT_MS = 15_000
        private const val READ_TIMEOUT_MS = 30_000
        private const val BUFFER_BYTES = 16 * 1024
    }

    private val executor = Executors.newSingleThreadExecutor()
    private val activeDownload = AtomicBoolean(false)

    override fun handleOnDestroy() {
        executor.shutdownNow()
        super.handleOnDestroy()
    }

    @PluginMethod
    fun canInstallPackages(call: PluginCall) {
        val granted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.packageManager.canRequestPackageInstalls()
        } else {
            true
        }
        call.resolve(JSObject().apply { put("granted", granted) })
    }

    @PluginMethod
    fun openInstallPermissionSettings(call: PluginCall) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val intent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES).apply {
                    data = Uri.parse("package:${context.packageName}")
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK
                }
                context.startActivity(intent)
            }
            call.resolve(JSObject().apply { put("opened", true) })
        } catch (e: Exception) {
            call.reject("Unable to open Install unknown apps settings", "SETTINGS_ERROR", e)
        }
    }

    @PluginMethod
    fun clearCachedUpdates(call: PluginCall) {
        try {
            cleanUpdatesDir(getUpdatesDir())
            call.resolve(JSObject().apply { put("cleared", true) })
        } catch (e: Exception) {
            call.resolve(JSObject().apply { put("cleared", false) })
        }
    }

    @PluginMethod
    fun downloadAndInstall(call: PluginCall) {
        val apkUrl = call.getString("apkUrl")?.trim().orEmpty()
        val rawName = call.getString("fileName")?.trim().orEmpty()
        val expectedSha = call.getString("expectedSha256")?.trim()?.lowercase().orEmpty()

        if (!isAllowedGitHubUrl(apkUrl)) {
            call.reject("Download URL is not an allowed GitHub HTTPS link", "INVALID_URL")
            return
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            !context.packageManager.canRequestPackageInstalls()
        ) {
            call.reject(
                "Allow 'Install unknown apps' permission to update SmartSMS Organizer",
                "PERMISSION_REQUIRED"
            )
            return
        }

        if (!activeDownload.compareAndSet(false, true)) {
            call.reject("An update download is already in progress", "BUSY")
            return
        }

        val safeFileName = sanitizeApkFileName(rawName)
        executor.execute {
            var targetFile: File? = null
            try {
                val dir = getUpdatesDir()
                cleanUpdatesDir(dir)
                targetFile = File(dir, safeFileName)

                emitProgress(0, 0L, -1L, "downloading")
                val sha256 = downloadWithRedirects(apkUrl, targetFile)

                emitProgress(100, targetFile.length(), targetFile.length(), "verifying")
                if (expectedSha.isNotEmpty() && !sha256.equals(expectedSha, ignoreCase = true)) {
                    targetFile.delete()
                    call.reject(
                        "Downloaded APK failed SHA-256 verification and was discarded",
                        "CHECKSUM_MISMATCH"
                    )
                    return@execute
                }

                emitProgress(100, targetFile.length(), targetFile.length(), "installing")
                val apkUri = FileProvider.getUriForFile(
                    context,
                    "${context.packageName}.fileprovider",
                    targetFile
                )
                val installIntent = Intent(Intent.ACTION_VIEW).apply {
                    setDataAndType(apkUri, "application/vnd.android.package-archive")
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION
                }
                context.startActivity(installIntent)
                call.resolve(JSObject().apply {
                    put("started", true)
                    put("sha256", sha256)
                })
            } catch (e: Exception) {
                targetFile?.delete()
                call.reject(
                    e.localizedMessage ?: "Failed to download or install update",
                    "DOWNLOAD_FAILED",
                    e
                )
            } finally {
                activeDownload.set(false)
            }
        }
    }

    private fun downloadWithRedirects(startUrl: String, destFile: File): String {
        var currentUrl = startUrl
        var redirects = 0
        while (redirects <= MAX_REDIRECTS) {
            if (!isAllowedGitHubUrl(currentUrl)) {
                throw SecurityException("Blocked redirect to untrusted host")
            }
            val conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = false
                connectTimeout = CONNECT_TIMEOUT_MS
                readTimeout = READ_TIMEOUT_MS
                setRequestProperty("Accept", "application/octet-stream")
                setRequestProperty("User-Agent", "SmartSMS-Organizer-Updater")
            }
            try {
                val code = conn.responseCode
                if (code in listOf(
                        HttpURLConnection.HTTP_MOVED_PERM,
                        HttpURLConnection.HTTP_MOVED_TEMP,
                        HttpURLConnection.HTTP_SEE_OTHER,
                        307,
                        308
                    )
                ) {
                    val location = conn.getHeaderField("Location")
                        ?: throw IllegalStateException("Redirect missing Location header")
                    currentUrl = URL(URL(currentUrl), location).toString()
                    redirects++
                    continue
                }
                if (code !in 200..299) {
                    throw IllegalStateException("GitHub download returned HTTP $code")
                }

                val totalBytes = conn.contentLengthLong
                val digest = MessageDigest.getInstance("SHA-256")
                var downloaded = 0L
                var lastPct = -1
                conn.inputStream.use { input ->
                    FileOutputStream(destFile).use { output ->
                        val buffer = ByteArray(BUFFER_BYTES)
                        while (true) {
                            val read = input.read(buffer)
                            if (read <= 0) break
                            output.write(buffer, 0, read)
                            digest.update(buffer, 0, read)
                            downloaded += read
                            if (totalBytes > 0) {
                                val pct = ((downloaded * 100L) / totalBytes).toInt().coerceIn(0, 99)
                                if (pct != lastPct) {
                                    lastPct = pct
                                    emitProgress(pct, downloaded, totalBytes, "downloading")
                                }
                            }
                        }
                        output.flush()
                    }
                }
                return digest.digest().joinToString("") { "%02x".format(it) }
            } finally {
                conn.disconnect()
            }
        }
        throw IllegalStateException("Too many redirects while downloading update")
    }

    private fun emitProgress(progress: Int, downloadedBytes: Long, totalBytes: Long, phase: String) {
        notifyListeners(EVENT_PROGRESS, JSObject().apply {
            put("progress", progress)
            put("downloadedBytes", downloadedBytes)
            put("totalBytes", totalBytes)
            put("phase", phase)
        })
    }

    private fun getUpdatesDir(): File {
        val dir = File(context.cacheDir, "updates")
        if (!dir.exists()) dir.mkdirs()
        return dir
    }

    private fun cleanUpdatesDir(dir: File) {
        dir.listFiles()?.forEach { file ->
            if (file.isFile) file.delete()
        }
    }

    private fun sanitizeApkFileName(raw: String): String {
        val base = raw.substringAfterLast('/').substringAfterLast('\\')
            .replace(Regex("[^A-Za-z0-9._-]"), "_")
        return if (base.endsWith(".apk", ignoreCase = true) && base.length > 4) {
            base
        } else {
            "smartsms-update.apk"
        }
    }

    private fun isAllowedGitHubUrl(rawUrl: String): Boolean {
        return try {
            val uri = Uri.parse(rawUrl)
            val scheme = uri.scheme?.lowercase()
            val host = uri.host?.lowercase() ?: return false
            scheme == "https" && (
                host == "github.com" ||
                    host == "githubusercontent.com" ||
                    host.endsWith(".githubusercontent.com")
                )
        } catch (_: Exception) {
            false
        }
    }
}
