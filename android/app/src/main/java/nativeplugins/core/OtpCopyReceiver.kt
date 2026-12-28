package com.smartsms.organizer.nativeplugins.core

import android.content.BroadcastReceiver
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.PersistableBundle

/**
 * Copies an OTP from a notification action button without logging the OTP value.
 * Marks the clipboard entry as sensitive on Android 13+ so it is hidden from keyboard previews.
 */
class OtpCopyReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != NotificationHelper.ACTION_COPY_OTP) return
        val otp = intent.getStringExtra(NotificationHelper.EXTRA_OTP_VALUE) ?: return
        val notificationId = intent.getIntExtra(NotificationHelper.EXTRA_NOTIFICATION_ID, -1)

        val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
        val clip = ClipData.newPlainText("OTP", otp)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            clip.description.extras = PersistableBundle().apply {
                putBoolean("android.content.extra.IS_SENSITIVE", true)
            }
        }
        clipboard?.setPrimaryClip(clip)

        if (notificationId >= 0) {
            NotificationHelper.cancel(context, notificationId)
        }
    }
}
