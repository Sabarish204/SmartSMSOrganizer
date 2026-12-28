package com.smartsms.organizer.nativeplugins.core

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Ensures notification channels are recreated after device reboot or app update.
 * WorkManager persists scheduled ReminderWorker jobs automatically across reboots.
 */
class BootRescheduleReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action ?: return
        if (action == Intent.ACTION_BOOT_COMPLETED || action == Intent.ACTION_MY_PACKAGE_REPLACED) {
            NotificationHelper.ensureChannels(context)
        }
    }
}
