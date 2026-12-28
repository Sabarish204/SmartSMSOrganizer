package com.smartsms.organizer.nativeplugins.core

import android.app.Service
import android.content.ContentValues
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.IBinder
import android.provider.Telephony
import android.telephony.SmsManager
import android.telephony.TelephonyManager

/**
 * Mandatory Default SMS App service handling "respond via message" quick replies
 * triggered from incoming phone calls.
 */
class HeadlessSmsSendService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == TelephonyManager.ACTION_RESPOND_VIA_MESSAGE) {
            val recipient = extractRecipient(intent.data)
            val messageText = intent.getStringExtra(Intent.EXTRA_TEXT)
            if (!recipient.isNullOrBlank() && !messageText.isNullOrBlank()) {
                sendQuickReply(recipient, messageText)
            }
        }
        stopSelf(startId)
        return START_NOT_STICKY
    }

    private fun extractRecipient(uri: Uri?): String? {
        val raw = uri?.schemeSpecificPart ?: return null
        return raw.substringBefore('?').trim().takeIf { it.isNotEmpty() }
    }

    private fun sendQuickReply(address: String, body: String) {
        try {
            val smsManager = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                getSystemService(SmsManager::class.java)
            } else {
                @Suppress("DEPRECATION")
                SmsManager.getDefault()
            }
            val parts = smsManager.divideMessage(body)
            if (parts.size > 1) {
                smsManager.sendMultipartTextMessage(address, null, parts, null, null)
            } else {
                smsManager.sendTextMessage(address, null, body, null, null)
            }

            if (SmsRoleHelper.isDefaultSmsApp(this)) {
                val values = ContentValues().apply {
                    put(Telephony.Sms.ADDRESS, address)
                    put(Telephony.Sms.BODY, body)
                    put(Telephony.Sms.DATE, System.currentTimeMillis())
                    put(Telephony.Sms.READ, 1)
                    put(Telephony.Sms.TYPE, Telephony.Sms.MESSAGE_TYPE_SENT)
                }
                contentResolver.insert(Telephony.Sms.Sent.CONTENT_URI, values)
            }
        } catch (_: Exception) {
            // Silently fail if permission or SIM unavailable.
        }
    }
}
