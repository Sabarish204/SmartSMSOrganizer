package com.smartsms.organizer.nativeplugins.core

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/**
 * Thread-safe lightweight buffer for notification actions (Mark read, Delete)
 * tapped while WebView is stopped or backgrounded. Zero SMS content is logged.
 */
object NotificationActionBuffer {
    private const val PREFS_NAME = "smartsms_notif_action_buffer"
    private const val KEY_ACTIONS = "pending_actions"
    private const val MAX_ACTIONS = 200
    private val lock = Any()

    fun enqueue(context: Context, action: JSONObject) {
        synchronized(lock) {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val existing = runCatching {
                JSONArray(prefs.getString(KEY_ACTIONS, "[]") ?: "[]")
            }.getOrDefault(JSONArray())

            val updated = JSONArray()
            val start = (existing.length() - (MAX_ACTIONS - 1)).coerceAtLeast(0)
            for (i in start until existing.length()) {
                updated.put(existing.get(i))
            }
            updated.put(action)
            prefs.edit().putString(KEY_ACTIONS, updated.toString()).apply()
        }
    }

    fun drainAll(context: Context): JSONArray {
        synchronized(lock) {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val raw = prefs.getString(KEY_ACTIONS, "[]") ?: "[]"
            prefs.edit().remove(KEY_ACTIONS).apply()
            return runCatching { JSONArray(raw) }.getOrDefault(JSONArray())
        }
    }
}
