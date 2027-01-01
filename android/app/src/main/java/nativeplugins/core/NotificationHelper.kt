package com.smartsms.organizer.nativeplugins.core

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.Person
import androidx.core.app.RemoteInput
import androidx.core.content.ContextCompat
import com.smartsms.organizer.MainActivity

object NotificationHelper {
    const val CHANNEL_MESSAGES = "messages"
    const val CHANNEL_OTP = "otp"
    const val CHANNEL_TRANSACTIONS = "transactions"
    const val CHANNEL_REMINDERS = "reminders"
    const val CHANNEL_BILLS = "bills"
    const val CHANNEL_TRAVEL = "travel"
    const val CHANNEL_PROMOTIONS = "promotions"

    const val ACTION_COPY_OTP = "com.smartsms.organizer.ACTION_COPY_OTP"
    const val ACTION_COPY_MESSAGE = "com.smartsms.organizer.ACTION_COPY_MESSAGE"
    const val ACTION_MARK_READ = "com.smartsms.organizer.ACTION_MARK_READ"
    const val ACTION_DELETE_SMS = "com.smartsms.organizer.ACTION_DELETE_SMS"
    const val ACTION_REPLY = "com.smartsms.organizer.ACTION_REPLY"
    const val KEY_REMOTE_REPLY = "key_remote_reply"

    const val EXTRA_OTP_VALUE = "extra_otp_value"
    const val EXTRA_MESSAGE_BODY = "extra_message_body"
    const val EXTRA_SYSTEM_SMS_ID = "extra_system_sms_id"
    const val EXTRA_NOTIFICATION_ID = "extra_notification_id"
    const val EXTRA_CONVERSATION_ID = "extra_conversation_id"
    const val EXTRA_SENDER_ADDRESS = "extra_sender_address"
    const val EXTRA_TIMESTAMP_MS = "extra_timestamp_ms"

    fun safeNotificationId(raw: Long): Int {
        return ((raw and 0x7FFFFFFFL) % 100_000_000L).toInt()
    }

    fun ensureChannels(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        val channels = listOf(
            NotificationChannel(CHANNEL_MESSAGES, "Messages", NotificationManager.IMPORTANCE_HIGH),
            NotificationChannel(CHANNEL_OTP, "OTP Codes", NotificationManager.IMPORTANCE_HIGH),
            NotificationChannel(CHANNEL_TRANSACTIONS, "Transactions", NotificationManager.IMPORTANCE_DEFAULT),
            NotificationChannel(CHANNEL_REMINDERS, "Reminders", NotificationManager.IMPORTANCE_HIGH),
            NotificationChannel(CHANNEL_BILLS, "Bills & Payments", NotificationManager.IMPORTANCE_HIGH),
            NotificationChannel(CHANNEL_TRAVEL, "Travel Alerts", NotificationManager.IMPORTANCE_DEFAULT),
            NotificationChannel(CHANNEL_PROMOTIONS, "Promotions", NotificationManager.IMPORTANCE_LOW),
        )
        channels.forEach { manager.createNotificationChannel(it) }
    }

    fun hasNotificationPermission(context: Context): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            NotificationManagerCompat.from(context).areNotificationsEnabled()
        }
    }

    fun channelForCategory(categoryId: String): String = when (categoryId) {
        "otp" -> CHANNEL_OTP
        "transactions", "banking" -> CHANNEL_TRANSACTIONS
        "bills" -> CHANNEL_BILLS
        "travel" -> CHANNEL_TRAVEL
        "promotions", "offers" -> CHANNEL_PROMOTIONS
        "reminders" -> CHANNEL_REMINDERS
        else -> CHANNEL_MESSAGES
    }

    fun showSmsNotification(
        context: Context,
        notificationId: Int,
        conversationId: Int,
        sender: String,
        preview: String,
        categoryId: String,
        otpCode: String? = null,
        fullBody: String? = null,
        systemSmsId: Long = -1L,
        timestampMs: Long = 0L
    ) {
        if (!hasNotificationPermission(context)) return
        ensureChannels(context)

        val safeId = safeNotificationId(notificationId.toLong())
        val textForActions = (fullBody ?: preview).takeIf { it.isNotBlank() }

        val openIntent = Intent(context, MainActivity::class.java).apply {
            action = "com.smartsms.organizer.OPEN_SMS_$safeId"
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_CLEAR_TOP or
                Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(EXTRA_CONVERSATION_ID, conversationId)
            putExtra(EXTRA_SENDER_ADDRESS, sender)
            putExtra(EXTRA_NOTIFICATION_ID, safeId)
        }
        val contentPending = PendingIntent.getActivity(
            context,
            safeId,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val selfPerson = Person.Builder().setName("You").build()
        val senderPerson = Person.Builder().setName(sender).build()
        val msgTime = if (timestampMs > 0L) timestampMs else System.currentTimeMillis()
        val messagingStyle = NotificationCompat.MessagingStyle(selfPerson)
            .addMessage(preview, msgTime, senderPerson)

        val safeConvId = safeNotificationId(conversationId.toLong())
        val builder = NotificationCompat.Builder(context, channelForCategory(categoryId))
            .setSmallIcon(android.R.drawable.sym_action_chat)
            .setContentTitle(sender)
            .setContentText(preview)
            .setStyle(messagingStyle)
            .setGroup("com.smartsms.organizer.CONV_$safeConvId")
            .setPriority(
                if (categoryId == "otp" || categoryId == "reminders") {
                    NotificationCompat.PRIORITY_HIGH
                } else {
                    NotificationCompat.PRIORITY_DEFAULT
                }
            )
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setAutoCancel(true)
            .setContentIntent(contentPending)

        val isPersonalNumber = sender.count { it.isDigit() } >= 7
        val canReply = isPersonalNumber &&
            otpCode.isNullOrBlank() &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.SEND_SMS) == PackageManager.PERMISSION_GRANTED

        if (canReply) {
            val remoteInput = RemoteInput.Builder(KEY_REMOTE_REPLY)
                .setLabel("Reply")
                .build()
            val replyIntent = Intent(context, OtpCopyReceiver::class.java).apply {
                action = ACTION_REPLY
                putExtra(EXTRA_SYSTEM_SMS_ID, systemSmsId)
                putExtra(EXTRA_NOTIFICATION_ID, safeId)
                putExtra(EXTRA_SENDER_ADDRESS, sender)
                putExtra(EXTRA_TIMESTAMP_MS, timestampMs)
            }
            val replyPending = PendingIntent.getBroadcast(
                context,
                safeId + 400_000_000,
                replyIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
            )
            val replyAction = NotificationCompat.Action.Builder(0, "Reply", replyPending)
                .addRemoteInput(remoteInput)
                .setAllowGeneratedReplies(true)
                .build()
            builder.addAction(replyAction)
        }

        // Action: Mark as read
        val markReadIntent = Intent(context, OtpCopyReceiver::class.java).apply {
            action = ACTION_MARK_READ
            putExtra(EXTRA_SYSTEM_SMS_ID, systemSmsId)
            putExtra(EXTRA_NOTIFICATION_ID, safeId)
            putExtra(EXTRA_SENDER_ADDRESS, sender)
            putExtra(EXTRA_TIMESTAMP_MS, timestampMs)
            if (textForActions != null) putExtra(EXTRA_MESSAGE_BODY, textForActions)
        }
        val markReadPending = PendingIntent.getBroadcast(
            context,
            safeId + 200_000_000,
            markReadIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        builder.addAction(0, "Mark read", markReadPending)

        // Action: Delete
        val deleteIntent = Intent(context, OtpCopyReceiver::class.java).apply {
            action = ACTION_DELETE_SMS
            putExtra(EXTRA_SYSTEM_SMS_ID, systemSmsId)
            putExtra(EXTRA_NOTIFICATION_ID, safeId)
            putExtra(EXTRA_SENDER_ADDRESS, sender)
            putExtra(EXTRA_TIMESTAMP_MS, timestampMs)
            if (textForActions != null) putExtra(EXTRA_MESSAGE_BODY, textForActions)
        }
        val deletePending = PendingIntent.getBroadcast(
            context,
            safeId + 300_000_000,
            deleteIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        builder.addAction(0, "Delete", deletePending)

        // Action 3 (when Reply is not shown): Copy OTP or Copy full message
        if (!canReply) {
            if (!otpCode.isNullOrBlank()) {
                val copyIntent = Intent(context, OtpCopyReceiver::class.java).apply {
                    action = ACTION_COPY_OTP
                    putExtra(EXTRA_OTP_VALUE, otpCode)
                    putExtra(EXTRA_NOTIFICATION_ID, safeId)
                }
                val copyPending = PendingIntent.getBroadcast(
                    context,
                    safeId + 100_000_000,
                    copyIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
                builder.addAction(0, "Copy OTP", copyPending)
            } else if (textForActions != null) {
                val copyMsgIntent = Intent(context, OtpCopyReceiver::class.java).apply {
                    action = ACTION_COPY_MESSAGE
                    putExtra(EXTRA_MESSAGE_BODY, textForActions)
                    putExtra(EXTRA_NOTIFICATION_ID, safeId)
                }
                val copyMsgPending = PendingIntent.getBroadcast(
                    context,
                    safeId + 100_000_000,
                    copyMsgIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
                builder.addAction(0, "Copy", copyMsgPending)
            }
        }

        try {
            NotificationManagerCompat.from(context).notify(safeId, builder.build())
        } catch (_: SecurityException) {
            // Permission revoked mid-flight.
        }
    }

    fun showReminderNotification(
        context: Context,
        notificationId: Int,
        title: String,
        body: String,
        channelId: String
    ) {
        if (!hasNotificationPermission(context)) return
        ensureChannels(context)

        val openIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pending = PendingIntent.getActivity(
            context,
            notificationId,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notification = NotificationCompat.Builder(context, channelId)
            .setSmallIcon(android.R.drawable.ic_popup_reminder)
            .setContentTitle(title)
            .setContentText(body)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setAutoCancel(true)
            .setContentIntent(pending)
            .build()

        try {
            NotificationManagerCompat.from(context).notify(notificationId, notification)
        } catch (_: SecurityException) {
            // Permission revoked mid-flight.
        }
    }

    fun cancel(context: Context, notificationId: Int) {
        NotificationManagerCompat.from(context).cancel(safeNotificationId(notificationId.toLong()))
    }
}
