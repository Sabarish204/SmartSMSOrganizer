package com.smartsms.organizer.nativeplugins.core

import android.content.BroadcastReceiver
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.PersistableBundle
import android.provider.Telephony

/**
 * Handles SMS notification actions (Mark read, Delete, Copy OTP, Copy message)
 * without logging any sensitive SMS content or OTP codes.
 */
class OtpCopyReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val notificationId = intent.getIntExtra(NotificationHelper.EXTRA_NOTIFICATION_ID, -1)
        val systemSmsId = intent.getLongExtra(NotificationHelper.EXTRA_SYSTEM_SMS_ID, -1L)

        when (intent.action) {
            NotificationHelper.ACTION_COPY_OTP -> {
                val otp = intent.getStringExtra(NotificationHelper.EXTRA_OTP_VALUE) ?: return
                copyToClipboard(context, "OTP", otp, sensitive = true)
            }

            NotificationHelper.ACTION_COPY_MESSAGE -> {
                val body = intent.getStringExtra(NotificationHelper.EXTRA_MESSAGE_BODY) ?: return
                copyToClipboard(context, "SMS", body, sensitive = false)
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
            }

            else -> return
        }

        if (notificationId >= 0) {
            NotificationHelper.cancel(context, notificationId)
        }
    }

    private fun copyToClipboard(context: Context, label: String, text: String, sensitive: Boolean) {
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
