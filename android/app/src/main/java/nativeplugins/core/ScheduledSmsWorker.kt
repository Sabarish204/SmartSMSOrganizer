package com.smartsms.organizer.nativeplugins.core

import android.Manifest
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Telephony
import android.telephony.SmsManager
import androidx.core.content.ContextCompat
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import com.smartsms.organizer.nativeplugins.NotificationPlugin
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/**
 * WorkManager worker that sends a user-scheduled outgoing SMS at the chosen time.
 * Dispatches/buffers result to JS so local SQLite updates reliably even when closed.
 */
class ScheduledSmsWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val scheduledId = inputData.getString(KEY_ID) ?: return Result.failure()
        val address = inputData.getString(KEY_ADDRESS)?.trim() ?: return Result.failure()
        val body = inputData.getString(KEY_BODY) ?: return Result.failure()
        val subId = inputData.getInt(KEY_SUB_ID, -1)

        if (ContextCompat.checkSelfPermission(
                applicationContext,
                Manifest.permission.SEND_SMS
            ) != PackageManager.PERMISSION_GRANTED
        ) {
            emitResult(scheduledId, address, body, subId, -1L, "failed")
            notifyUser(scheduledId, "Scheduled SMS failed", "SEND_SMS permission is required.")
            return Result.failure()
        }

        val sentAtMs = System.currentTimeMillis()
        var systemId = -1L
        val sentOk = runCatching {
            val smsManager = resolveSmsManager(applicationContext, subId.takeIf { it >= 0 })
            val parts = smsManager.divideMessage(body)
            if (parts.size > 1) {
                smsManager.sendMultipartTextMessage(address, null, parts, null, null)
            } else {
                smsManager.sendTextMessage(address, null, body, null, null)
            }
            if (SmsRoleHelper.isDefaultSmsApp(applicationContext)) {
                val values = ContentValues().apply {
                    put(Telephony.Sms.ADDRESS, address)
                    put(Telephony.Sms.BODY, body)
                    put(Telephony.Sms.DATE, sentAtMs)
                    put(Telephony.Sms.READ, 1)
                    put(Telephony.Sms.SEEN, 1)
                    put(Telephony.Sms.TYPE, Telephony.Sms.MESSAGE_TYPE_SENT)
                    if (subId >= 0) put(Telephony.Sms.SUBSCRIPTION_ID, subId)
                }
                val uri = applicationContext.contentResolver.insert(Telephony.Sms.Sent.CONTENT_URI, values)
                if (uri != null) {
                    systemId = runCatching { ContentUris.parseId(uri) }.getOrDefault(-1L)
                }
            }
        }.isSuccess

        emitResult(
            scheduledId,
            address,
            body,
            subId,
            systemId,
            if (sentOk) "sent" else "failed",
            sentAtMs
        )
        if (sentOk) {
            notifyUser(scheduledId, "Scheduled SMS sent", "To $address")
            return Result.success()
        }
        notifyUser(scheduledId, "Scheduled SMS failed", "Could not send message to $address.")
        return Result.failure()
    }

    private fun emitResult(
        scheduledId: String,
        address: String,
        body: String,
        subId: Int,
        systemId: Long,
        status: String,
        timestampMs: Long = System.currentTimeMillis()
    ) {
        val action = JSONObject().apply {
            put("type", "scheduled_sent")
            put("scheduledId", scheduledId)
            put("sender", address)
            put("body", body)
            if (subId >= 0) put("subId", subId)
            if (systemId > 0L) put("systemSmsId", systemId)
            put("timestampMs", timestampMs)
            put("status", status)
            put("createdAtMs", System.currentTimeMillis())
        }
        NotificationPlugin.dispatchNotificationAction(applicationContext, action)
    }

    private fun notifyUser(scheduledId: String, title: String, body: String) {
        val notifId = NotificationHelper.safeNotificationId((scheduledId.hashCode().toLong() and 0x7FFFFFFFL) + 50_000_000L)
        NotificationHelper.showReminderNotification(
            context = applicationContext,
            notificationId = notifId,
            title = title,
            body = body,
            channelId = NotificationHelper.CHANNEL_MESSAGES
        )
    }

    companion object {
        private const val KEY_ID = "scheduled_id"
        private const val KEY_ADDRESS = "address"
        private const val KEY_BODY = "body"
        private const val KEY_SUB_ID = "sub_id"

        fun workName(scheduledId: String): String = "smartsms_scheduled_$scheduledId"

        fun schedule(
            context: Context,
            scheduledId: String,
            address: String,
            body: String,
            triggerAtMs: Long,
            subscriptionId: Int?
        ) {
            val delayMs = (triggerAtMs - System.currentTimeMillis()).coerceAtLeast(0L)
            val data = workDataOf(
                KEY_ID to scheduledId,
                KEY_ADDRESS to address,
                KEY_BODY to body,
                KEY_SUB_ID to (subscriptionId ?: -1)
            )
            val request = OneTimeWorkRequestBuilder<ScheduledSmsWorker>()
                .setInitialDelay(delayMs, TimeUnit.MILLISECONDS)
                .setInputData(data)
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork(
                workName(scheduledId),
                ExistingWorkPolicy.REPLACE,
                request
            )
        }

        fun cancel(context: Context, scheduledId: String) {
            WorkManager.getInstance(context).cancelUniqueWork(workName(scheduledId))
        }

        fun resolveSmsManager(context: Context, subscriptionId: Int?): SmsManager {
            return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val base = context.getSystemService(SmsManager::class.java)
                if (subscriptionId != null && subscriptionId >= 0) {
                    base.createForSubscriptionId(subscriptionId)
                } else {
                    base
                }
            } else {
                @Suppress("DEPRECATION")
                if (subscriptionId != null && subscriptionId >= 0) {
                    SmsManager.getSmsManagerForSubscriptionId(subscriptionId)
                } else {
                    SmsManager.getDefault()
                }
            }
        }
    }
}
