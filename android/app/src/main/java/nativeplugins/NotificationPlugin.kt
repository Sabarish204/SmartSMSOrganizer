package com.smartsms.organizer.nativeplugins

import android.Manifest
import android.content.Intent
import android.os.Build
import android.provider.Settings
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import com.smartsms.organizer.nativeplugins.core.NotificationHelper
import com.smartsms.organizer.nativeplugins.core.ReminderWorker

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
        val notificationId = call.getInt("notificationId") ?: (System.currentTimeMillis() and 0x7FFFFFFFL).toInt()
        val conversationId = call.getInt("conversationId", 0) ?: 0
        val sender = call.getString("sender") ?: "Message"
        val preview = call.getString("preview") ?: ""
        val categoryId = call.getString("categoryId") ?: "messages"
        val otpCode = call.getString("otpCode")

        NotificationHelper.showSmsNotification(
            context = context,
            notificationId = notificationId,
            conversationId = conversationId,
            sender = sender,
            preview = preview,
            categoryId = categoryId,
            otpCode = otpCode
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
