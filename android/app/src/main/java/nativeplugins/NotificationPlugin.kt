package com.smartsms.organizer.nativeplugins

import android.Manifest
import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.Settings
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import com.smartsms.organizer.nativeplugins.core.NotificationActionBuffer
import com.smartsms.organizer.nativeplugins.core.NotificationHelper
import com.smartsms.organizer.nativeplugins.core.ReminderWorker
import org.json.JSONObject

@CapacitorPlugin(
    name = "NotificationPlugin",
    permissions = [
        Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = "notifications")
    ]
)
class NotificationPlugin : Plugin() {

    companion object {
        @Volatile
        private var activeInstance: NotificationPlugin? = null

        @Volatile
        private var pendingOpenTarget: JSObject? = null

        @JvmStatic
        fun dispatchNotificationOpen(sender: String?, conversationId: Int) {
            val cleanSender = sender?.trim().orEmpty()
            if (cleanSender.isEmpty() && conversationId <= 0) return

            val payload = JSObject().apply {
                if (cleanSender.isNotEmpty()) put("sender", cleanSender)
                if (conversationId > 0) put("conversationId", conversationId)
            }
            val instance = activeInstance
            if (instance != null && instance.hasListeners("notificationOpened")) {
                instance.notifyListeners("notificationOpened", payload)
            } else {
                pendingOpenTarget = payload
            }
        }

        @JvmStatic
        fun dispatchNotificationAction(context: Context, action: JSONObject) {
            val instance = activeInstance
            if (instance != null && instance.hasListeners("notificationAction")) {
                val payload = runCatching { JSObject(action.toString()) }.getOrNull()
                if (payload != null) {
                    instance.notifyListeners("notificationAction", payload)
                    return
                }
            }
            NotificationActionBuffer.enqueue(context.applicationContext, action)
        }
    }

    override fun load() {
        super.load()
        activeInstance = this
    }

    override fun handleOnDestroy() {
        if (activeInstance === this) activeInstance = null
        super.handleOnDestroy()
    }

    @PluginMethod
    fun consumePendingOpen(call: PluginCall) {
        val target = pendingOpenTarget
        pendingOpenTarget = null
        call.resolve(JSObject().apply {
            if (target != null) put("target", target)
        })
    }

    @PluginMethod
    fun drainPendingActions(call: PluginCall) {
        val drained = NotificationActionBuffer.drainAll(context)
        val out = JSArray()
        for (i in 0 until drained.length()) {
            val obj = drained.optJSONObject(i) ?: continue
            runCatching { JSObject(obj.toString()) }.getOrNull()?.let { out.put(it) }
        }
        call.resolve(JSObject().apply { put("actions", out) })
    }

    @PluginMethod
    fun checkPermission(call: PluginCall) {
        call.resolve(JSObject().apply {
            put("granted", NotificationHelper.hasNotificationPermission(context))
        })
    }

    @PluginMethod
    fun requestPermission(call: PluginCall) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            getPermissionState("notifications") == PermissionState.GRANTED
        ) {
            call.resolve(JSObject().apply {
                put("granted", NotificationHelper.hasNotificationPermission(context))
            })
            return
        }
        requestPermissionForAlias("notifications", call, "notificationPermissionCallback")
    }

    @PermissionCallback
    private fun notificationPermissionCallback(call: PluginCall) {
        call.resolve(JSObject().apply {
            put("granted", NotificationHelper.hasNotificationPermission(context))
        })
    }

    @PluginMethod
    fun ensureChannels(call: PluginCall) {
        NotificationHelper.ensureChannels(context)
        call.resolve()
    }

    @PluginMethod
    fun showSmsNotification(call: PluginCall) {
        val rawId = call.getInt("notificationId")?.toLong() ?: System.currentTimeMillis()
        val notificationId = NotificationHelper.safeNotificationId(rawId)
        val conversationId = call.getInt("conversationId", 0) ?: 0
        val sender = call.getString("sender") ?: "Message"
        val preview = call.getString("preview") ?: ""
        val categoryId = call.getString("categoryId") ?: "messages"
        val otpCode = call.getString("otpCode")
        val fullBody = call.getString("fullBody")
        val systemSmsId = call.getLong("systemSmsId") ?: -1L
        val timestampMs = call.getLong("timestampMs") ?: 0L

        NotificationHelper.showSmsNotification(
            context = context,
            notificationId = notificationId,
            conversationId = conversationId,
            sender = sender,
            preview = preview,
            categoryId = categoryId,
            otpCode = otpCode,
            fullBody = fullBody,
            systemSmsId = systemSmsId,
            timestampMs = timestampMs
        )
        call.resolve()
    }

    @PluginMethod
    fun cancelNotification(call: PluginCall) {
        val id = call.getInt("notificationId") ?: return call.reject("notificationId required", "INVALID_ARGUMENT")
        NotificationHelper.cancel(context, id)
        call.resolve()
    }

    @PluginMethod
    fun scheduleReminder(call: PluginCall) {
        val reminderId = call.getString("reminderId") ?: return call.reject("reminderId required", "INVALID_ARGUMENT")
        val title = call.getString("title") ?: "Reminder"
        val body = call.getString("body") ?: ""
        val triggerAtMs = call.getLong("triggerAtMs") ?: return call.reject("triggerAtMs required", "INVALID_ARGUMENT")
        val channelId = call.getString("channelId") ?: NotificationHelper.CHANNEL_REMINDERS
        val recurrence = call.getString("recurrence")

        val delayMs = (triggerAtMs - System.currentTimeMillis()).coerceAtLeast(0L)
        ReminderWorker.schedule(
            context = context,
            reminderId = reminderId,
            title = title,
            body = body,
            channelId = channelId,
            delayMs = delayMs,
            recurrence = recurrence
        )
        call.resolve(JSObject().apply { put("scheduled", true) })
    }

    @PluginMethod
    fun cancelReminder(call: PluginCall) {
        val reminderId = call.getString("reminderId") ?: return call.reject("reminderId required", "INVALID_ARGUMENT")
        ReminderWorker.cancel(context, reminderId)
        call.resolve()
    }

    @PluginMethod
    fun openNotificationSettings(call: PluginCall) {
        try {
            val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
                flags = Intent.FLAG_ACTIVITY_NEW_TASK
            }
            context.startActivity(intent)
            call.resolve()
        } catch (e: Exception) {
            call.reject("Failed to open notification settings", "PLATFORM_ERROR", e)
        }
    }
}
