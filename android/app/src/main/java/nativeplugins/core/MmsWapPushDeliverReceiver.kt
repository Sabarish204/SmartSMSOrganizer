package com.smartsms.organizer.nativeplugins.core

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony

/**
 * Mandatory Default SMS App receiver for MMS WAP_PUSH_DELIVER intents.
 * MMS media download/rendering is out of scope for v1; handled safely without crashing.
 */
class MmsWapPushDeliverReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Telephony.Sms.Intents.WAP_PUSH_DELIVER_ACTION) return
        NotificationHelper.showSmsNotification(
            context = context,
            notificationId = (System.currentTimeMillis() and 0x7FFFFFFFL).toInt(),
            conversationId = 0,
            sender = "MMS Message",
            preview = "An MMS message was received (media attachments are not yet supported).",
            categoryId = "unknown"
        )
    }
}
