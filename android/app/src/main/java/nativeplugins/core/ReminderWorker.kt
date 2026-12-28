package com.smartsms.organizer.nativeplugins.core

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.Data
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

/**
 * WorkManager worker firing scheduled reminder notifications and enqueueing
 * the next occurrence for recurring reminders.
 */
class ReminderWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val reminderId = inputData.getString(KEY_REMINDER_ID) ?: return Result.failure()
        val title = inputData.getString(KEY_TITLE) ?: "Reminder"
        val body = inputData.getString(KEY_BODY) ?: ""
        val channelId = inputData.getString(KEY_CHANNEL_ID) ?: NotificationHelper.CHANNEL_REMINDERS
        val recurrence = inputData.getString(KEY_RECURRENCE)

        val notificationId = reminderId.hashCode() and 0x7FFFFFFF
        NotificationHelper.showReminderNotification(
            applicationContext,
            notificationId,
            title,
            body,
            channelId
        )

        val nextDelayMs = nextIntervalMs(recurrence)
        if (nextDelayMs != null) {
            schedule(
                context = applicationContext,
                reminderId = reminderId,
                title = title,
                body = body,
                channelId = channelId,
                delayMs = nextDelayMs,
                recurrence = recurrence
            )
        }

        return Result.success()
    }

    companion object {
        const val KEY_REMINDER_ID = "reminder_id"
        const val KEY_TITLE = "title"
        const val KEY_BODY = "body"
        const val KEY_CHANNEL_ID = "channel_id"
        const val KEY_RECURRENCE = "recurrence"

        fun uniqueWorkName(reminderId: String): String = "reminder_$reminderId"

        fun nextIntervalMs(recurrence: String?): Long? = when (recurrence) {
            "daily" -> TimeUnit.DAYS.toMillis(1)
            "weekly" -> TimeUnit.DAYS.toMillis(7)
            "monthly" -> TimeUnit.DAYS.toMillis(30)
            "yearly" -> TimeUnit.DAYS.toMillis(365)
            else -> null
        }

        fun schedule(
            context: Context,
            reminderId: String,
            title: String,
            body: String,
            channelId: String,
            delayMs: Long,
            recurrence: String?
        ) {
            val data = Data.Builder()
                .putString(KEY_REMINDER_ID, reminderId)
                .putString(KEY_TITLE, title)
                .putString(KEY_BODY, body)
                .putString(KEY_CHANNEL_ID, channelId)
                .putString(KEY_RECURRENCE, recurrence)
                .build()

            val request = OneTimeWorkRequestBuilder<ReminderWorker>()
                .setInitialDelay(delayMs.coerceAtLeast(0L), TimeUnit.MILLISECONDS)
                .setInputData(data)
                .build()

            WorkManager.getInstance(context).enqueueUniqueWork(
                uniqueWorkName(reminderId),
                ExistingWorkPolicy.REPLACE,
                request
            )
        }

        fun cancel(context: Context, reminderId: String) {
            WorkManager.getInstance(context).cancelUniqueWork(uniqueWorkName(reminderId))
        }
    }
}
