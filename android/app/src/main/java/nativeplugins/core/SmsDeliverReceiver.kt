package com.smartsms.organizer.nativeplugins.core

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony

/**
 * Mandatory Default SMS App broadcast receiver for android.provider.Telephony.SMS_DELIVER.
 * Responsible for persisting incoming SMS to the system SMS provider.
 */
class SmsDeliverReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Telephony.Sms.Intents.SMS_DELIVER_ACTION) return
        val pending = goAsync()
        Thread {
            try {
                SmsIncomingHelper.handleIncoming(context, intent, isDefaultHandler = true)
            } finally {
                pending.finish()
            }
        }.start()
    }
}
