package com.smartsms.organizer.nativeplugins

import android.content.ContentValues
import android.provider.Telephony
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.smartsms.organizer.nativeplugins.core.SmsRoleHelper
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

@CapacitorPlugin(name = "SmsRestore")
class SmsRestorePlugin : Plugin() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun handleOnDestroy() {
        scope.cancel()
        super.handleOnDestroy()
    }

    @PluginMethod
    fun canRestoreToSystem(call: PluginCall) {
        val isDefault = SmsRoleHelper.isDefaultSmsApp(context)
        call.resolve(JSObject().apply {
            put("allowed", isDefault)
            if (!isDefault) {
                put("reason", "SmartSMS Organizer must be set as the Default SMS App to restore into the system SMS provider.")
            }
        })
    }

    @PluginMethod
    fun restoreBatch(call: PluginCall) {
        if (!SmsRoleHelper.isDefaultSmsApp(context)) {
            call.reject("Default SMS App role is required to restore system SMS", "NOT_DEFAULT_SMS_APP")
            return
        }
        val messages = call.getArray("messages") ?: JSArray()
        val skipDuplicates = call.getBoolean("skipDuplicates", true) ?: true

        scope.launch {
            var inserted = 0
            var skipped = 0
            var failed = 0

            for (i in 0 until messages.length()) {
                val obj = messages.optJSONObject(i) ?: continue
                try {
                    val address = obj.optString("address").trim()
                    val body = obj.optString("body")
                    val direction = obj.optString("direction", "incoming")
                    val timestampMs = obj.optLong("timestampMs", 0L)
                    val dateSentMs = obj.optLong("dateSentMs", timestampMs)
                    val isRead = obj.optBoolean("isRead", true)
                    val type = if (direction == "outgoing") {
                        Telephony.Sms.MESSAGE_TYPE_SENT
                    } else {
                        Telephony.Sms.MESSAGE_TYPE_INBOX
                    }

                    if (address.isEmpty() || timestampMs <= 0L) {
                        failed++
                        continue
                    }

                    if (skipDuplicates && existsInSystem(address, timestampMs, body, type)) {
                        skipped++
                        continue
                    }

                    val values = ContentValues().apply {
                        put(Telephony.Sms.ADDRESS, address)
                        put(Telephony.Sms.BODY, body)
                        put(Telephony.Sms.DATE, timestampMs)
                        put(Telephony.Sms.DATE_SENT, dateSentMs)
                        put(Telephony.Sms.READ, if (isRead) 1 else 0)
                        put(Telephony.Sms.SEEN, 1)
                        put(Telephony.Sms.TYPE, type)
                        if (obj.has("subId") && !obj.isNull("subId")) {
                            put(Telephony.Sms.SUBSCRIPTION_ID, obj.optInt("subId"))
                        }
                    }

                    val uri = context.contentResolver.insert(Telephony.Sms.CONTENT_URI, values)
                    if (uri != null) inserted++ else failed++
                } catch (_: Exception) {
                    failed++
                }
            }

            call.resolve(JSObject().apply {
                put("inserted", inserted)
                put("skipped", skipped)
                put("failed", failed)
            })
        }
    }

    @PluginMethod
    fun getExistingSignatures(call: PluginCall) {
        val sinceTs = call.getLong("sinceTimestampMs")
        scope.launch {
            try {
                val selection = if (sinceTs != null && sinceTs > 0) "${Telephony.Sms.DATE} > ?" else null
                val args = if (sinceTs != null && sinceTs > 0) arrayOf(sinceTs.toString()) else null
                var count = 0
                context.contentResolver.query(
                    Telephony.Sms.CONTENT_URI,
                    arrayOf(Telephony.Sms._ID),
                    selection,
                    args,
                    null
                )?.use { cursor -> count = cursor.count }
                call.resolve(JSObject().apply { put("count", count) })
            } catch (e: Exception) {
                call.reject("Failed to inspect system SMS count", "PLATFORM_ERROR", e)
            }
        }
    }

    private fun existsInSystem(address: String, timestampMs: Long, body: String, type: Int): Boolean {
        val windowStart = timestampMs - 1_000L
        val windowEnd = timestampMs + 1_000L
        context.contentResolver.query(
            Telephony.Sms.CONTENT_URI,
            arrayOf(Telephony.Sms._ID),
            "${Telephony.Sms.ADDRESS} = ? AND ${Telephony.Sms.TYPE} = ? AND ${Telephony.Sms.DATE} BETWEEN ? AND ? AND ${Telephony.Sms.BODY} = ?",
            arrayOf(address, type.toString(), windowStart.toString(), windowEnd.toString(), body),
            null
        )?.use { cursor ->
            return cursor.moveToFirst()
        }
        return false
    }
}
