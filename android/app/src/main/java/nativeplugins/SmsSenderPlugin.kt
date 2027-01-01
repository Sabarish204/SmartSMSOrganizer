package com.smartsms.organizer.nativeplugins

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import android.provider.Telephony
import android.telephony.SmsManager
import android.telephony.SubscriptionManager
import androidx.core.content.ContextCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.smartsms.organizer.nativeplugins.core.SmsRoleHelper

@CapacitorPlugin(
    name = "SmsSender",
    permissions = [
        Permission(strings = [Manifest.permission.SEND_SMS], alias = "sendSms"),
        Permission(strings = [Manifest.permission.READ_PHONE_STATE], alias = "phoneState")
    ]
)
class SmsSenderPlugin : Plugin() {
    private val actionSent = "com.smartsms.organizer.SMS_SENT"
    private val actionDelivered = "com.smartsms.organizer.SMS_DELIVERED"

    private val statusReceiver = object : BroadcastReceiver() {
        override fun onReceive(ctx: Context, intent: Intent) {
            val clientReqId = intent.getStringExtra("clientRequestId") ?: return
            val stage = when (intent.action) {
                actionSent -> if (resultCode == Activity.RESULT_OK) "sent" else "failed"
                actionDelivered -> if (resultCode == Activity.RESULT_OK) "delivered" else "failed"
                else -> return
            }
            notifyListeners(
                "smsSendStatus",
                JSObject().apply {
                    put("clientRequestId", clientReqId)
                    put("stage", stage)
                    if (stage == "failed") put("errorCode", "SMS_RESULT_$resultCode")
                }
            )
        }
    }

    override fun load() {
        super.load()
        val filter = IntentFilter().apply {
            addAction(actionSent)
            addAction(actionDelivered)
        }
        ContextCompat.registerReceiver(
            context,
            statusReceiver,
            filter,
            ContextCompat.RECEIVER_NOT_EXPORTED
        )
    }

    override fun handleOnDestroy() {
        runCatching { context.unregisterReceiver(statusReceiver) }
        super.handleOnDestroy()
    }

    @SuppressLint("MissingPermission")
    @PluginMethod
    fun getAvailableSims(call: PluginCall) {
        val sims = JSArray()
        if (getPermissionState("phoneState") != PermissionState.GRANTED) {
            call.resolve(JSObject().apply { put("sims", sims) })
            return
        }
        try {
            val subManager = context.getSystemService(SubscriptionManager::class.java)
            val defaultSmsSubId = SubscriptionManager.getDefaultSmsSubscriptionId()
            val list = subManager?.activeSubscriptionInfoList.orEmpty()
            for (info in list) {
                sims.put(JSObject().apply {
                    put("subscriptionId", info.subscriptionId)
                    put("simSlotIndex", info.simSlotIndex)
                    put("displayName", info.displayName?.toString() ?: "SIM ${info.simSlotIndex + 1}")
                    put("carrierName", info.carrierName?.toString() ?: "Carrier")
                    put("isDefaultSms", info.subscriptionId == defaultSmsSubId)
                })
            }
        } catch (_: Exception) {
            // Gracefully return empty list if subscription query blocked.
        }
        call.resolve(JSObject().apply { put("sims", sims) })
    }

    @PluginMethod
    fun sendSms(call: PluginCall) {
        if (getPermissionState("sendSms") != PermissionState.GRANTED) {
            call.reject("SEND_SMS permission is required", "PERMISSION_DENIED")
            return
        }
        val clientRequestId = call.getString("clientRequestId") ?: return call.reject("clientRequestId required", "INVALID_ARGUMENT")
        val address = call.getString("address")?.trim()
        val body = call.getString("body")
        val subId = call.getInt("subscriptionId")

        if (address.isNullOrBlank() || body.isNullOrBlank()) {
            call.reject("Recipient address and message body are required", "INVALID_ARGUMENT")
            return
        }

        try {
            val smsManager = resolveSmsManager(subId)
            val parts = smsManager.divideMessage(body)
            val reqCode = clientRequestId.hashCode() and 0x7FFFFFFF

            val sentIntent = PendingIntent.getBroadcast(
                context,
                reqCode,
                Intent(actionSent).setPackage(context.packageName).putExtra("clientRequestId", clientRequestId),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            val deliveredIntent = PendingIntent.getBroadcast(
                context,
                reqCode + 1,
                Intent(actionDelivered).setPackage(context.packageName).putExtra("clientRequestId", clientRequestId),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )

            if (parts.size > 1) {
                val sentList = ArrayList(parts.indices.map { sentIntent })
                val delList = ArrayList(parts.indices.map { deliveredIntent })
                smsManager.sendMultipartTextMessage(address, null, parts, sentList, delList)
            } else {
                smsManager.sendTextMessage(address, null, body, sentIntent, deliveredIntent)
            }

            var systemId: Long? = null
            var threadId: Long? = null
            if (SmsRoleHelper.isDefaultSmsApp(context)) {
                val values = ContentValues().apply {
                    put(Telephony.Sms.ADDRESS, address)
                    put(Telephony.Sms.BODY, body)
                    put(Telephony.Sms.DATE, System.currentTimeMillis())
                    put(Telephony.Sms.READ, 1)
                    put(Telephony.Sms.SEEN, 1)
                    put(Telephony.Sms.TYPE, Telephony.Sms.MESSAGE_TYPE_SENT)
                    if (subId != null && subId >= 0) put(Telephony.Sms.SUBSCRIPTION_ID, subId)
                }
                val uri = context.contentResolver.insert(Telephony.Sms.Sent.CONTENT_URI, values)
                if (uri != null) {
                    systemId = runCatching { ContentUris.parseId(uri) }.getOrNull()
                    threadId = runCatching { Telephony.Threads.getOrCreateThreadId(context, address) }.getOrNull()
                }
            }

            call.resolve(JSObject().apply {
                put("accepted", true)
                put("partsCount", parts.size)
                if (systemId != null) put("systemId", systemId)
                if (threadId != null) put("threadId", threadId)
            })
        } catch (e: Exception) {
            call.reject("Failed to send SMS", "SIM_UNAVAILABLE", e)
        }
    }

    @PluginMethod
    fun scheduleSms(call: PluginCall) {
        if (getPermissionState("sendSms") != PermissionState.GRANTED) {
            call.reject("SEND_SMS permission is required", "PERMISSION_DENIED")
            return
        }
        val scheduledId = call.getString("scheduledId")
            ?: return call.reject("scheduledId required", "INVALID_ARGUMENT")
        val address = call.getString("address")?.trim()
        val body = call.getString("body")
        val triggerAtMs = call.getLong("triggerAtMs")
            ?: return call.reject("triggerAtMs required", "INVALID_ARGUMENT")
        val subId = call.getInt("subscriptionId")

        if (address.isNullOrBlank() || body.isNullOrBlank()) {
            call.reject("Recipient address and message body are required", "INVALID_ARGUMENT")
            return
        }
        if (triggerAtMs <= System.currentTimeMillis() + 5_000L) {
            call.reject("Schedule time must be in the future", "INVALID_ARGUMENT")
            return
        }

        com.smartsms.organizer.nativeplugins.core.ScheduledSmsWorker.schedule(
            context = context,
            scheduledId = scheduledId,
            address = address,
            body = body,
            triggerAtMs = triggerAtMs,
            subscriptionId = subId
        )
        call.resolve(JSObject().apply { put("scheduled", true) })
    }

    @PluginMethod
    fun cancelScheduledSms(call: PluginCall) {
        val scheduledId = call.getString("scheduledId")
            ?: return call.reject("scheduledId required", "INVALID_ARGUMENT")
        com.smartsms.organizer.nativeplugins.core.ScheduledSmsWorker.cancel(context, scheduledId)
        call.resolve()
    }

    private fun resolveSmsManager(subscriptionId: Int?): SmsManager {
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
