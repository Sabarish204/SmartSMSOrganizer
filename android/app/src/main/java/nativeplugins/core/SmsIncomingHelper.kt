package com.smartsms.organizer.nativeplugins.core

import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.provider.Telephony
import android.telephony.SubscriptionManager
import com.smartsms.organizer.nativeplugins.SmsReceiverPlugin
import org.json.JSONObject

object SmsIncomingHelper {
    private val OTP_PATTERN = Regex("\\b(?:otp|code|pin|passcode)\\D{0,16}(\\d{4,8})\\b", RegexOption.IGNORE_CASE)
    private val OTP_LEADING_PATTERN = Regex("\\b(\\d{4,8})\\b(?=[^.]{0,36}(?:is your|one[- ]time|otp|verification code))", RegexOption.IGNORE_CASE)

    fun extractOtpHint(body: String): String? {
        return OTP_PATTERN.find(body)?.groupValues?.getOrNull(1)
            ?: OTP_LEADING_PATTERN.find(body)?.groupValues?.getOrNull(1)
    }

    fun handleIncoming(context: Context, intent: Intent, isDefaultHandler: Boolean) {
        val messages = Telephony.Sms.Intents.getMessagesFromIntent(intent) ?: return
        if (messages.isEmpty()) return

        val address = messages.firstOrNull()?.displayOriginatingAddress ?: return
        val body = messages.joinToString(separator = "") { it.displayMessageBody ?: "" }
        val timestampMs = messages.firstOrNull()?.timestampMillis ?: System.currentTimeMillis()
        val subId = intent.getIntExtra(SubscriptionManager.EXTRA_SUBSCRIPTION_INDEX, -1)
            .takeIf { it >= 0 }
            ?: intent.getIntExtra("subscription", -1).takeIf { it >= 0 }

        var systemId: Long? = null
        var threadId: Long? = null

        if (isDefaultHandler) {
            try {
                val values = ContentValues().apply {
                    put(Telephony.Sms.ADDRESS, address)
                    put(Telephony.Sms.BODY, body)
                    put(Telephony.Sms.DATE, timestampMs)
                    put(Telephony.Sms.DATE_SENT, timestampMs)
                    put(Telephony.Sms.READ, 0)
                    put(Telephony.Sms.SEEN, 0)
                    put(Telephony.Sms.TYPE, Telephony.Sms.MESSAGE_TYPE_INBOX)
                    if (subId != null) {
                        put(Telephony.Sms.SUBSCRIPTION_ID, subId)
                    }
                }
                val uri = context.contentResolver.insert(Telephony.Sms.Inbox.CONTENT_URI, values)
                if (uri != null) {
                    systemId = runCatching { ContentUris.parseId(uri) }.getOrNull()
                    threadId = runCatching {
                        Telephony.Threads.getOrCreateThreadId(context, address)
                    }.getOrNull()
                }
            } catch (_: Exception) {
                // Provider write failure must never crash the receiver.
            }
        }

        val otpHint = extractOtpHint(body)
        val notifId = NotificationHelper.safeNotificationId(systemId ?: timestampMs)
        val convId = NotificationHelper.safeNotificationId(threadId ?: address.hashCode().toLong())
        val categoryId = if (otpHint != null) "otp" else "personal"
        val preview = if (body.length > 140) body.take(140) + "…" else body

        val event = JSONObject().apply {
            if (systemId != null) put("systemId", systemId)
            if (threadId != null) put("threadId", threadId)
            put("notificationId", notifId)
            put("address", address)
            put("body", body)
            put("timestampMs", timestampMs)
            if (subId != null) put("subId", subId)
            put("isDefaultHandler", isDefaultHandler)
        }

        NotificationHelper.showSmsNotification(
            context = context,
            notificationId = notifId,
            conversationId = convId,
            sender = address,
            preview = preview,
            categoryId = categoryId,
            otpCode = otpHint,
            fullBody = body,
            systemSmsId = systemId ?: -1L,
            timestampMs = timestampMs
        )

        val deliveredLive = SmsReceiverPlugin.dispatchIncoming(event)
        if (!deliveredLive) {
            SmsEventBuffer.enqueue(context, event)
        }
    }
}
