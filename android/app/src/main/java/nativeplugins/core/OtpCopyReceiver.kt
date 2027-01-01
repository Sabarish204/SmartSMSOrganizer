package com.smartsms.organizer.nativeplugins.core

import android.content.BroadcastReceiver
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PersistableBundle
import android.provider.Telephony
import android.widget.Toast
import com.smartsms.organizer.nativeplugins.NotificationPlugin
import org.json.JSONObject

/**
 * Handles SMS notification actions (Mark read, Delete, Copy OTP, Copy message)
 * without logging any sensitive SMS content or OTP codes.
 * Always dispatches/buffers Mark read & Delete for local SQLite sync even when not Default SMS App.
 */
class OtpCopyReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val notificationId = intent.getIntExtra(NotificationHelper.EXTRA_NOTIFICATION_ID, -1)
        val systemSmsId = intent.getLongExtra(NotificationHelper.EXTRA_SYSTEM_SMS_ID, -1L)
        val sender = intent.getStringExtra(NotificationHelper.EXTRA_SENDER_ADDRESS)
        val timestampMs = intent.getLongExtra(NotificationHelper.EXTRA_TIMESTAMP_MS, 0L)
        val messageBody = intent.getStringExtra(NotificationHelper.EXTRA_MESSAGE_BODY)

        when (intent.action) {
            NotificationHelper.ACTION_COPY_OTP -> {
                val otp = intent.getStringExtra(NotificationHelper.EXTRA_OTP_VALUE)
                if (!otp.isNullOrBlank()) {
                    copyToClipboard(context, "OTP", otp, sensitive = true)
                    showToast(context, "OTP copied")
                }
            }

            NotificationHelper.ACTION_COPY_MESSAGE -> {
                if (!messageBody.isNullOrBlank()) {
                    copyToClipboard(context, "SMS", messageBody, sensitive = false)
                    showToast(context, "Message copied")
                }
            }

            NotificationHelper.ACTION_MARK_READ -> {
                if (systemSmsId > 0 && SmsRoleHelper.isDefaultSmsApp(context)) {
                    runCatching {
                        val values = ContentValues().apply {
                            put(Telephony.Sms.READ, 1)
                            put(Telephony.Sms.SEEN, 1)
                        }
                        context.contentResolver.update(
                            Telephony.Sms.CONTENT_URI,
                            values,
                            "${Telephony.Sms._ID} = ?",
                            arrayOf(systemSmsId.toString())
                        )
                    }
                }
                enqueueLocalAction(context, "mark_read", systemSmsId, sender, timestampMs, messageBody)
                showToast(context, "Marked as read")
            }

            NotificationHelper.ACTION_DELETE_SMS -> {
                if (systemSmsId > 0 && SmsRoleHelper.isDefaultSmsApp(context)) {
                    runCatching {
                        context.contentResolver.delete(
                            Telephony.Sms.CONTENT_URI,
                            "${Telephony.Sms._ID} = ?",
                            arrayOf(systemSmsId.toString())
                        )
                    }
                }
                enqueueLocalAction(context, "delete", systemSmsId, sender, timestampMs, messageBody)
                showToast(context, "Message deleted")
            }

            else -> return
        }

        if (notificationId >= 0) {
            NotificationHelper.cancel(context, notificationId)
        }
    }

    private fun enqueueLocalAction(
        context: Context,
        type: String,
        systemSmsId: Long,
        sender: String?,
        timestampMs: Long,
        body: String?
    ) {
        val action = JSONObject().apply {
            put("type", type)
            if (systemSmsId > 0L) put("systemSmsId", systemSmsId)
            if (!sender.isNullOrBlank()) put("sender", sender)
            if (timestampMs > 0L) put("timestampMs", timestampMs)
            if (!body.isNullOrBlank()) put("body", body)
            put("createdAtMs", System.currentTimeMillis())
        }
        NotificationPlugin.dispatchNotificationAction(context, action)
    }

    private fun copyToClipboard(context: Context, label: String, text: String, sensitive: Boolean) {
        runCatching {
            val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
            val clip = ClipData.newPlainText(label, text)
            if (sensitive && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                clip.description.extras = PersistableBundle().apply {
                    putBoolean("android.content.extra.IS_SENSITIVE", true)
                }
            }
            clipboard?.setPrimaryClip(clip)
        }
    }

    private fun showToast(context: Context, message: String) {
        Handler(Looper.getMainLooper()).post {
            runCatching {
                Toast.makeText(context.applicationContext, message, Toast.LENGTH_SHORT).show()
            }
        }
    }
}
