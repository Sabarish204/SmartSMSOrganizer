package com.smartsms.organizer.nativeplugins.core

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

/**
 * WorkManager periodic scheduler for unattended daily/weekly backup triggers.
 * Enforces optional unmetered Wi-Fi-only and battery-not-low constraints.
 * Signals the app via a notification reminder when a scheduled backup window is due.
 */
class BackupWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val prefs = applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit().putLong(KEY_LAST_TRIGGER_MS, System.currentTimeMillis()).apply()

        NotificationHelper.showReminderNotification(
            context = applicationContext,
            notificationId = BACKUP_NOTIFICATION_ID,
            title = "Scheduled SMS backup ready",
            body = "Open SmartSMS Organizer to run your encrypted Google Drive backup.",
            channelId = NotificationHelper.CHANNEL_REMINDERS
        )
        return Result.success()
    }

    companion object {
        const val UNIQUE_WORK_NAME = "smartsms_periodic_backup"
        private const val PREFS_NAME = "smartsms_backup_scheduler"
        private const val KEY_LAST_TRIGGER_MS = "last_trigger_ms"
        private const val BACKUP_NOTIFICATION_ID = 99_401

        fun schedulePeriodic(context: Context, frequency: String, wifiOnly: Boolean) {
            val intervalDays = when (frequency) {
                "daily" -> 1L
                "weekly" -> 7L
                "monthly" -> 30L
                else -> {
                    cancel(context)
                    return
                }
            }

            val constraints = Constraints.Builder()
                .setRequiredNetworkType(if (wifiOnly) NetworkType.UNMETERED else NetworkType.CONNECTED)
                .setRequiresBatteryNotLow(true)
                .build()

            val request = PeriodicWorkRequestBuilder<BackupWorker>(intervalDays, TimeUnit.DAYS)
                .setConstraints(constraints)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .build()

            WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                UNIQUE_WORK_NAME,
                ExistingPeriodicWorkPolicy.UPDATE,
                request
            )
        }

        fun cancel(context: Context) {
            WorkManager.getInstance(context).cancelUniqueWork(UNIQUE_WORK_NAME)
        }
    }
}
