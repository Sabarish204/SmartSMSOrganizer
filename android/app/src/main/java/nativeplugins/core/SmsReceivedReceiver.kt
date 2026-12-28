package com.smartsms.organizer.nativeplugins.core

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony

/**
 * Fallback listener for SMS_RECEIVED broadcasts when SmartSMS Organizer is NOT
 * the active Default SMS App. Avoids double-processing when we hold ROLE_SMS.
 */
class SmsReceivedReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return
        if (SmsRoleHelper.isDefaultSmsApp(context)) return

        val pending = goAsync()
        Thread {
            try {
                SmsIncomingHelper.handleIncoming(context, intent, isDefaultHandler = false)
            } finally {
                pending.finish()
            }
        }.start()
    }
}
