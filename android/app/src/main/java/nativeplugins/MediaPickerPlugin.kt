package com.smartsms.organizer.nativeplugins

import android.app.Activity
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.util.Base64
import androidx.activity.result.ActivityResult
import androidx.core.content.FileProvider
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream

/**
 * Least-privilege native media picker for compose attachments (Camera, Gallery, GIF).
 * Uses Android's system camera intent, Photo Picker / ACTION_GET_CONTENT, and FileProvider
 * so no broad storage or camera runtime permissions are required.
 */
@CapacitorPlugin(name = "MediaPicker")
class MediaPickerPlugin : Plugin() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var pendingCameraFile: File? = null

    override fun handleOnDestroy() {
        scope.cancel()
        super.handleOnDestroy()
    }

    @PluginMethod
    fun capturePhoto(call: PluginCall) {
        try {
            val mediaDir = ensureMediaDir()
            cleanupOldFiles(mediaDir)
            val file = File(mediaDir, "cam_${System.currentTimeMillis()}.jpg")
            pendingCameraFile = file

            val photoUri = FileProvider.getUriForFile(
                context,
                "${context.packageName}.fileprovider",
                file
            )
            val intent = Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
                putExtra(MediaStore.EXTRA_OUTPUT, photoUri)
                addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            if (intent.resolveActivity(context.packageManager) == null) {
                call.reject("No camera app available on this device", "NO_CAMERA")
                return
            }
            startActivityForResult(call, intent, "onCameraResult")
        } catch (e: Exception) {
            call.reject("Unable to launch camera", "CAMERA_ERROR", e)
        }
    }

    @ActivityCallback
    private fun onCameraResult(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        val file = pendingCameraFile
        pendingCameraFile = null
        if (result.resultCode != Activity.RESULT_OK || file == null || !file.exists() || file.length() == 0L) {
            file?.delete()
            call.reject("Camera capture cancelled", "CANCELLED")
            return
        }
        scope.launch {
            try {
                val preview = buildScaledPreviewDataUrl(file.readBytes(), "image/jpeg")
                call.resolve(JSObject().apply {
                    put("fileName", file.name)
                    put("displayName", "Camera Photo")
                    put("mimeType", "image/jpeg")
                    put("sizeBytes", file.length())
                    if (preview != null) put("previewDataUrl", preview)
                })
            } catch (e: Exception) {
                call.reject("Failed to read captured photo", "READ_ERROR", e)
            }
        }
    }

    @PluginMethod
    fun pickFromGallery(call: PluginCall) {
        try {
            val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                Intent(MediaStore.ACTION_PICK_IMAGES).apply {
                    type = "image/*"
                }
            } else {
                Intent(Intent.ACTION_GET_CONTENT).apply {
                    type = "image/*"
                    addCategory(Intent.CATEGORY_OPENABLE)
                }
            }
            startActivityForResult(call, intent, "onMediaPicked")
        } catch (_: Exception) {
            try {
                val fallback = Intent(Intent.ACTION_GET_CONTENT).apply {
                    type = "image/*"
                    addCategory(Intent.CATEGORY_OPENABLE)
                }
                startActivityForResult(call, fallback, "onMediaPicked")
            } catch (e: Exception) {
                call.reject("Unable to open gallery", "GALLERY_ERROR", e)
            }
        }
    }

    @PluginMethod
    fun pickGif(call: PluginCall) {
        try {
            val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
                type = "image/gif"
                addCategory(Intent.CATEGORY_OPENABLE)
            }
            startActivityForResult(call, Intent.createChooser(intent, "Select GIF"), "onMediaPicked")
        } catch (e: Exception) {
            call.reject("Unable to open GIF picker", "GIF_ERROR", e)
        }
    }

    @ActivityCallback
    private fun onMediaPicked(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null) {
            call.reject("Media selection cancelled", "CANCELLED")
            return
        }
        scope.launch {
            try {
                val resolved = copyUriToCache(uri)
                call.resolve(resolved)
            } catch (e: Exception) {
                call.reject("Failed to load selected media", "READ_ERROR", e)
            }
        }
    }

    @PluginMethod
    fun shareWithSystem(call: PluginCall) {
        val text = call.getString("text") ?: ""
        val fileName = call.getString("fileName")
        val mimeType = call.getString("mimeType") ?: "image/*"
        val recipientsArr = call.getArray("recipients") ?: JSArray()
        val recipients = buildList {
            for (i in 0 until recipientsArr.length()) {
                val v = recipientsArr.optString(i)?.trim().orEmpty()
                if (v.isNotEmpty()) add(v)
            }
        }

        try {
            val sendIntent = Intent(Intent.ACTION_SEND).apply {
                type = if (!fileName.isNullOrBlank()) mimeType else "text/plain"
                if (text.isNotBlank()) {
                    putExtra(Intent.EXTRA_TEXT, text)
                    putExtra("sms_body", text)
                }
                if (recipients.isNotEmpty()) {
                    putExtra("address", recipients.joinToString(";"))
                }
                if (!fileName.isNullOrBlank()) {
                    val safeName = File(fileName).name
                    val file = File(ensureMediaDir(), safeName)
                    if (file.exists()) {
                        val contentUri = FileProvider.getUriForFile(
                            context,
                            "${context.packageName}.fileprovider",
                            file
                        )
                        putExtra(Intent.EXTRA_STREAM, contentUri)
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }
                }
            }
            val chooser = Intent.createChooser(sendIntent, "Send via MMS / Share")
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(chooser)
            call.resolve(JSObject().apply { put("opened", true) })
        } catch (e: Exception) {
            call.reject("Unable to open share sheet", "SHARE_ERROR", e)
        }
    }

    private fun copyUriToCache(uri: Uri): JSObject {
        val resolver = context.contentResolver
        val rawMime = resolver.getType(uri) ?: "image/jpeg"
        val displayName = queryDisplayName(uri) ?: if (rawMime == "image/gif") "animation.gif" else "attachment.jpg"
        val ext = when {
            rawMime.contains("gif") -> ".gif"
            rawMime.contains("png") -> ".png"
            rawMime.contains("webp") -> ".webp"
            else -> ".jpg"
        }
        val mediaDir = ensureMediaDir()
        cleanupOldFiles(mediaDir)
        val outFile = File(mediaDir, "pick_${System.currentTimeMillis()}$ext")

        var bytesRead = 0L
        val maxBytes = 12L * 1024L * 1024L
        resolver.openInputStream(uri)?.use { input ->
            FileOutputStream(outFile).use { output ->
                val buf = ByteArray(16 * 1024)
                while (true) {
                    val n = input.read(buf)
                    if (n <= 0) break
                    bytesRead += n
                    if (bytesRead > maxBytes) {
                        outFile.delete()
                        throw IllegalArgumentException("File exceeds 12 MB limit")
                    }
                    output.write(buf, 0, n)
                }
            }
        } ?: throw IllegalStateException("Cannot open selected file")

        val preview = buildScaledPreviewDataUrl(outFile.readBytes(), rawMime)
        return JSObject().apply {
            put("fileName", outFile.name)
            put("displayName", displayName)
            put("mimeType", rawMime)
            put("sizeBytes", outFile.length())
            if (preview != null) put("previewDataUrl", preview)
        }
    }

    private fun queryDisplayName(uri: Uri): String? {
        return runCatching {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                if (c.moveToFirst()) c.getString(0) else null
            }
        }.getOrNull()
    }

    private fun buildScaledPreviewDataUrl(bytes: ByteArray, mimeType: String): String? {
        return runCatching {
            // Preserve animation for reasonably sized GIFs.
            if (mimeType == "image/gif" && bytes.size <= 1_500_000) {
                val b64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
                return "data:image/gif;base64,$b64"
            }
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
            val maxDim = 480
            var sample = 1
            while (bounds.outWidth / sample > maxDim * 2 || bounds.outHeight / sample > maxDim * 2) {
                sample *= 2
            }
            val opts = BitmapFactory.Options().apply { inSampleSize = sample }
            val bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts) ?: return null
            val scale = minOf(1f, maxDim.toFloat() / maxOf(bmp.width, bmp.height).coerceAtLeast(1))
            val scaled = if (scale < 1f) {
                Bitmap.createScaledBitmap(
                    bmp,
                    (bmp.width * scale).toInt().coerceAtLeast(1),
                    (bmp.height * scale).toInt().coerceAtLeast(1),
                    true
                )
            } else {
                bmp
            }
            val out = ByteArrayOutputStream()
            scaled.compress(Bitmap.CompressFormat.JPEG, 76, out)
            if (scaled !== bmp) scaled.recycle()
            bmp.recycle()
            val b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
            "data:image/jpeg;base64,$b64"
        }.getOrNull()
    }

    private fun ensureMediaDir(): File {
        val dir = File(context.cacheDir, "compose_media")
        if (!dir.exists()) dir.mkdirs()
        return dir
    }

    private fun cleanupOldFiles(dir: File) {
        val cutoff = System.currentTimeMillis() - 24L * 60L * 60L * 1000L
        dir.listFiles()?.forEach { file ->
            if (file.lastModified() < cutoff) {
                runCatching { file.delete() }
            }
        }
    }
}
