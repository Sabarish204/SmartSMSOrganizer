package com.smartsms.organizer.nativeplugins

import android.Manifest
import android.content.ContentValues
import android.net.Uri
import android.provider.ContactsContract
import android.provider.Telephony
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import com.smartsms.organizer.nativeplugins.core.SmsRoleHelper
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

@CapacitorPlugin(
    name = "SmsReader",
    permissions = [
        Permission(strings = [Manifest.permission.READ_SMS], alias = "readSms"),
        Permission(strings = [Manifest.permission.RECEIVE_SMS], alias = "receiveSms"),
        Permission(strings = [Manifest.permission.READ_CONTACTS], alias = "readContacts")
    ]
)
class SmsReaderPlugin : Plugin() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun handleOnDestroy() {
        scope.cancel()
        super.handleOnDestroy()
    }

    @PluginMethod
    override fun checkPermissions(call: PluginCall) {
        call.resolve(buildPermissionStatus())
    }

    @PluginMethod
    override fun requestPermissions(call: PluginCall) {
        requestAllPermissions(call, "permissionsCallback")
    }

    @PermissionCallback
    private fun permissionsCallback(call: PluginCall) {
        call.resolve(buildPermissionStatus())
    }

    private fun buildPermissionStatus(): JSObject = JSObject().apply {
        put("readSms", getPermissionState("readSms").toString().lowercase())
        put("receiveSms", getPermissionState("receiveSms").toString().lowercase())
        put("readContacts", getPermissionState("readContacts").toString().lowercase())
    }

    @PluginMethod
    fun getMessageCount(call: PluginCall) {
        if (getPermissionState("readSms") != PermissionState.GRANTED) {
            call.reject("READ_SMS permission is required", "PERMISSION_DENIED")
            return
        }
        scope.launch {
            try {
                val count = queryTotalCount(null, null)
                call.resolve(JSObject().apply { put("total", count) })
            } catch (e: SecurityException) {
                call.reject("READ_SMS permission denied", "PERMISSION_DENIED", e)
            } catch (e: Exception) {
                call.reject("Failed to count messages", "PLATFORM_ERROR", e)
            }
        }
    }

    @PluginMethod
    fun getMessages(call: PluginCall) {
        if (getPermissionState("readSms") != PermissionState.GRANTED) {
            call.reject("READ_SMS permission is required", "PERMISSION_DENIED")
            return
        }
        val limit = call.getInt("limit", 100)?.coerceIn(1, 500) ?: 100
        val offset = call.getInt("offset", 0)?.coerceAtLeast(0) ?: 0
        val sinceTs = call.getLong("sinceTimestampMs")
        val beforeTs = call.getLong("beforeTimestampMs")
        val beforeId = call.getLong("beforeSystemId")
        val includeTotal = call.getBoolean("includeTotal", true) ?: true
        val threadId = call.getLong("threadId")
        val useKeyset = beforeTs != null && beforeTs > 0L

        scope.launch {
            try {
                val selectionParts = mutableListOf<String>()
                val selectionArgs = mutableListOf<String>()
                if (sinceTs != null && sinceTs > 0L) {
                    selectionParts.add("${Telephony.Sms.DATE} > ?")
                    selectionArgs.add(sinceTs.toString())
                }
                if (useKeyset) {
                    if (beforeId != null && beforeId > 0L) {
                        selectionParts.add("(${Telephony.Sms.DATE} < ? OR (${Telephony.Sms.DATE} = ? AND ${Telephony.Sms._ID} < ?))")
                        selectionArgs.add(beforeTs.toString())
                        selectionArgs.add(beforeTs.toString())
                        selectionArgs.add(beforeId.toString())
                    } else {
                        selectionParts.add("${Telephony.Sms.DATE} < ?")
                        selectionArgs.add(beforeTs.toString())
                    }
                }
                if (threadId != null && threadId > 0L) {
                    selectionParts.add("${Telephony.Sms.THREAD_ID} = ?")
                    selectionArgs.add(threadId.toString())
                }
                val selection = selectionParts.joinToString(" AND ").ifEmpty { null }
                val args = selectionArgs.toTypedArray().ifEmpty { null }

                val projection = arrayOf(
                    Telephony.Sms._ID,
                    Telephony.Sms.THREAD_ID,
                    Telephony.Sms.ADDRESS,
                    Telephony.Sms.BODY,
                    Telephony.Sms.DATE,
                    Telephony.Sms.DATE_SENT,
                    Telephony.Sms.READ,
                    Telephony.Sms.SEEN,
                    Telephony.Sms.TYPE,
                    Telephony.Sms.STATUS,
                    Telephony.Sms.SUBSCRIPTION_ID
                )

                val messages = JSArray()
                var total = 0
                var hasMore = false
                var lastTs = 0L
                var lastId = 0L
                val effectiveOffset = if (useKeyset) 0 else offset
                // Avoid SQL LIMIT/OFFSET in sortOrder: Android 11+ / OxygenOS TelephonyProvider rejects it on some devices.
                context.contentResolver.query(
                    Telephony.Sms.CONTENT_URI,
                    projection,
                    selection,
                    args,
                    "${Telephony.Sms.DATE} DESC, ${Telephony.Sms._ID} DESC"
                )?.use { cursor ->
                    if (includeTotal && !useKeyset) {
                        total = cursor.count
                    }
                    val idIdx = cursor.getColumnIndex(Telephony.Sms._ID)
                    val threadIdx = cursor.getColumnIndex(Telephony.Sms.THREAD_ID)
                    val addrIdx = cursor.getColumnIndex(Telephony.Sms.ADDRESS)
                    val bodyIdx = cursor.getColumnIndex(Telephony.Sms.BODY)
                    val dateIdx = cursor.getColumnIndex(Telephony.Sms.DATE)
                    val sentIdx = cursor.getColumnIndex(Telephony.Sms.DATE_SENT)
                    val readIdx = cursor.getColumnIndex(Telephony.Sms.READ)
                    val seenIdx = cursor.getColumnIndex(Telephony.Sms.SEEN)
                    val typeIdx = cursor.getColumnIndex(Telephony.Sms.TYPE)
                    val subIdx = cursor.getColumnIndex(Telephony.Sms.SUBSCRIPTION_ID)

                    val moved = if (effectiveOffset == 0) cursor.moveToFirst() else cursor.moveToPosition(effectiveOffset)
                    if (moved) {
                        var readCount = 0
                        do {
                            val type = if (typeIdx >= 0 && !cursor.isNull(typeIdx)) cursor.getInt(typeIdx) else Telephony.Sms.MESSAGE_TYPE_INBOX
                            val isOutgoing = type == Telephony.Sms.MESSAGE_TYPE_SENT ||
                                type == Telephony.Sms.MESSAGE_TYPE_OUTBOX ||
                                type == Telephony.Sms.MESSAGE_TYPE_QUEUED
                            val msgId = if (idIdx >= 0 && !cursor.isNull(idIdx)) cursor.getLong(idIdx) else 0L
                            val msgTs = if (dateIdx >= 0 && !cursor.isNull(dateIdx)) cursor.getLong(dateIdx) else 0L
                            lastId = msgId
                            lastTs = msgTs
                            val item = JSObject().apply {
                                put("systemId", msgId)
                                put("threadId", if (threadIdx >= 0 && !cursor.isNull(threadIdx)) cursor.getLong(threadIdx) else 0L)
                                put("address", if (addrIdx >= 0 && !cursor.isNull(addrIdx)) cursor.getString(addrIdx) ?: "Unknown" else "Unknown")
                                put("body", if (bodyIdx >= 0 && !cursor.isNull(bodyIdx)) cursor.getString(bodyIdx) ?: "" else "")
                                put("direction", if (isOutgoing) "outgoing" else "incoming")
                                put("timestampMs", msgTs)
                                val sentMs = if (sentIdx >= 0 && !cursor.isNull(sentIdx)) cursor.getLong(sentIdx) else 0L
                                if (sentMs > 0) put("dateSentMs", sentMs)
                                put("isRead", readIdx >= 0 && !cursor.isNull(readIdx) && cursor.getInt(readIdx) == 1)
                                put("isSeen", seenIdx >= 0 && !cursor.isNull(seenIdx) && cursor.getInt(seenIdx) == 1)
                                if (subIdx >= 0 && !cursor.isNull(subIdx)) {
                                    put("subId", cursor.getInt(subIdx))
                                }
                                put(
                                    "status",
                                    when (type) {
                                        Telephony.Sms.MESSAGE_TYPE_SENT -> "sent"
                                        Telephony.Sms.MESSAGE_TYPE_FAILED -> "failed"
                                        Telephony.Sms.MESSAGE_TYPE_QUEUED -> "queued"
                                        else -> "received"
                                    }
                                )
                            }
                            messages.put(item)
                            readCount += 1
                            if (readCount >= limit) {
                                hasMore = cursor.moveToNext()
                                break
                            }
                        } while (cursor.moveToNext())
                    }
                }

                call.resolve(JSObject().apply {
                    put("messages", messages)
                    put("totalCount", total)
                    put("hasMore", hasMore)
                    if (lastTs > 0L) {
                        put("nextBeforeTimestampMs", lastTs)
                        if (lastId > 0L) put("nextBeforeSystemId", lastId)
                    }
                })
            } catch (e: SecurityException) {
                call.reject("READ_SMS permission denied", "PERMISSION_DENIED", e)
            } catch (e: Exception) {
                call.reject("Failed to read SMS provider", "PLATFORM_ERROR", e)
            }
        }
    }

    @PluginMethod
    fun resolveContacts(call: PluginCall) {
        if (getPermissionState("readContacts") != PermissionState.GRANTED) {
            call.resolve(JSObject().apply { put("contacts", JSObject()) })
            return
        }
        val numbers = call.getArray("phoneNumbers") ?: JSArray()
        scope.launch {
            val map = JSObject()
            for (i in 0 until numbers.length()) {
                val raw = numbers.optString(i).takeIf { it.isNotBlank() } ?: continue
                try {
                    val uri = Uri.withAppendedPath(
                        ContactsContract.PhoneLookup.CONTENT_FILTER_URI,
                        Uri.encode(raw)
                    )
                    context.contentResolver.query(
                        uri,
                        arrayOf(
                            ContactsContract.PhoneLookup.DISPLAY_NAME,
                            ContactsContract.PhoneLookup.PHOTO_THUMBNAIL_URI
                        ),
                        null,
                        null,
                        null
                    )?.use { cursor ->
                        if (cursor.moveToFirst()) {
                            val name = cursor.getString(0) ?: return@use
                            val photo = cursor.getString(1)
                            map.put(
                                raw,
                                JSObject().apply {
                                    put("displayName", name)
                                    if (!photo.isNullOrBlank()) put("photoUri", photo)
                                }
                            )
                        }
                    }
                } catch (_: Exception) {
                    // Ignore malformed alphanumeric sender headers during contact lookup.
                }
            }
            call.resolve(JSObject().apply { put("contacts", map) })
        }
    }

    @PluginMethod
    fun listContacts(call: PluginCall) {
        if (getPermissionState("readContacts") != PermissionState.GRANTED) {
            call.resolve(JSObject().apply {
                put("contacts", JSArray())
                put("permissionGranted", false)
            })
            return
        }
        val query = call.getString("query")?.trim()?.lowercase().orEmpty()
        val limit = call.getInt("limit", 500)?.coerceIn(1, 1500) ?: 500

        scope.launch {
            val results = JSArray()
            val seenKeys = HashSet<String>()
            try {
                val projection = arrayOf(
                    ContactsContract.CommonDataKinds.Phone._ID,
                    ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                    ContactsContract.CommonDataKinds.Phone.NUMBER,
                    ContactsContract.CommonDataKinds.Phone.TYPE,
                    ContactsContract.CommonDataKinds.Phone.LABEL,
                    ContactsContract.CommonDataKinds.Phone.PHOTO_THUMBNAIL_URI
                )
                context.contentResolver.query(
                    ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                    projection,
                    null,
                    null,
                    "${ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME} ASC"
                )?.use { cursor ->
                    val idIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone._ID)
                    val nameIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME)
                    val numIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER)
                    val typeIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.TYPE)
                    val labelIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.LABEL)
                    val photoIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.PHOTO_THUMBNAIL_URI)

                    while (cursor.moveToNext() && results.length() < limit) {
                        val name = if (nameIdx >= 0 && !cursor.isNull(nameIdx)) cursor.getString(nameIdx)?.trim().orEmpty() else ""
                        val number = if (numIdx >= 0 && !cursor.isNull(numIdx)) cursor.getString(numIdx)?.trim().orEmpty() else ""
                        if (number.isBlank()) continue

                        val digits = number.filter { it.isDigit() }
                        val dedupKey = if (digits.length >= 10) digits.takeLast(10) else digits
                        if (dedupKey.isBlank() || !seenKeys.add(dedupKey)) continue

                        if (query.isNotEmpty()) {
                            val nameMatch = name.lowercase().contains(query)
                            val numMatch = number.lowercase().contains(query) || digits.contains(query.filter { it.isDigit() }.ifEmpty { "__no__" })
                            if (!nameMatch && !numMatch) continue
                        }

                        val phoneType = if (typeIdx >= 0 && !cursor.isNull(typeIdx)) cursor.getInt(typeIdx) else ContactsContract.CommonDataKinds.Phone.TYPE_MOBILE
                        val customLabel = if (labelIdx >= 0 && !cursor.isNull(labelIdx)) cursor.getString(labelIdx) else null
                        val label = ContactsContract.CommonDataKinds.Phone.getTypeLabel(context.resources, phoneType, customLabel).toString()
                        val photoUri = if (photoIdx >= 0 && !cursor.isNull(photoIdx)) cursor.getString(photoIdx) else null

                        results.put(JSObject().apply {
                            put("id", if (idIdx >= 0 && !cursor.isNull(idIdx)) cursor.getLong(idIdx).toString() else dedupKey)
                            put("displayName", name.ifBlank { number })
                            put("phoneNumber", number)
                            put("label", label)
                            if (!photoUri.isNullOrBlank()) put("photoUri", photoUri)
                        })
                    }
                }
                call.resolve(JSObject().apply {
                    put("contacts", results)
                    put("permissionGranted", true)
                })
            } catch (e: SecurityException) {
                call.resolve(JSObject().apply {
                    put("contacts", JSArray())
                    put("permissionGranted", false)
                })
            } catch (e: Exception) {
                call.reject("Failed to list contacts", "PLATFORM_ERROR", e)
            }
        }
    }

    @PluginMethod
    fun markThreadRead(call: PluginCall) {
        if (!SmsRoleHelper.isDefaultSmsApp(context)) {
            call.reject("App must be Default SMS App to modify system SMS", "NOT_DEFAULT_SMS_APP")
            return
        }
        val threadId = call.getLong("threadId")
        val isRead = call.getBoolean("isRead", true) ?: true
        if (threadId == null || threadId <= 0) {
            call.reject("Valid threadId is required", "INVALID_ARGUMENT")
            return
        }
        scope.launch {
            try {
                val values = ContentValues().apply {
                    put(Telephony.Sms.READ, if (isRead) 1 else 0)
                    put(Telephony.Sms.SEEN, 1)
                }
                val updated = context.contentResolver.update(
                    Telephony.Sms.CONTENT_URI,
                    values,
                    "${Telephony.Sms.THREAD_ID} = ?",
                    arrayOf(threadId.toString())
                )
                call.resolve(JSObject().apply { put("updated", updated) })
            } catch (e: Exception) {
                call.reject("Failed to update thread read state", "PLATFORM_ERROR", e)
            }
        }
    }

    @PluginMethod
    fun deleteThread(call: PluginCall) {
        if (!SmsRoleHelper.isDefaultSmsApp(context)) {
            call.reject("App must be Default SMS App to delete system SMS", "NOT_DEFAULT_SMS_APP")
            return
        }
        val threadId = call.getLong("threadId") ?: return call.reject("threadId required", "INVALID_ARGUMENT")
        scope.launch {
            try {
                val deleted = context.contentResolver.delete(
                    Telephony.Sms.CONTENT_URI,
                    "${Telephony.Sms.THREAD_ID} = ?",
                    arrayOf(threadId.toString())
                )
                call.resolve(JSObject().apply { put("deleted", deleted) })
            } catch (e: Exception) {
                call.reject("Failed to delete thread", "PLATFORM_ERROR", e)
            }
        }
    }

    @PluginMethod
    fun deleteMessage(call: PluginCall) {
        if (!SmsRoleHelper.isDefaultSmsApp(context)) {
            call.reject("App must be Default SMS App to delete system SMS", "NOT_DEFAULT_SMS_APP")
            return
        }
        val systemId = call.getLong("systemId") ?: return call.reject("systemId required", "INVALID_ARGUMENT")
        scope.launch {
            try {
                val deleted = context.contentResolver.delete(
                    Telephony.Sms.CONTENT_URI,
                    "${Telephony.Sms._ID} = ?",
                    arrayOf(systemId.toString())
                )
                call.resolve(JSObject().apply { put("deleted", deleted > 0) })
            } catch (e: Exception) {
                call.reject("Failed to delete message", "PLATFORM_ERROR", e)
            }
        }
    }

    private fun queryTotalCount(selection: String?, args: Array<String>?): Int {
        context.contentResolver.query(
            Telephony.Sms.CONTENT_URI,
            arrayOf(Telephony.Sms._ID),
            selection,
            args,
            null
        )?.use { cursor ->
            return cursor.count
        }
        return 0
    }
}
