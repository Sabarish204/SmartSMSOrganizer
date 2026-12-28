package com.smartsms.organizer.nativeplugins.core

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/**
 * Thread-safe lightweight buffer for incoming SMS received while WebView is stopped.
 * Zero message content is ever logged.
 */
object SmsEventBuffer {
    private const val PREFS_NAME = "smartsms_headless_buffer"
    private const val KEY_EVENTS = "pending_events"
    private const val MAX_EVENTS = 200
    private val lock = Any()

    fun enqueue(context: Context, event: JSONObject) {
        synchronized(lock) {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val existing = runCatching {
                JSONArray(prefs.getString(KEY_EVENTS, "[]") ?: "[]")
            }.getOrDefault(JSONArray())

            val updated = JSONArray()
            val start = (existing.length() - (MAX_EVENTS - 1)).coerceAtLeast(0)
            for (i in start until existing.length()) {
                updated.put(existing.get(i))
            }
            updated.put(event)
            prefs.edit().putString(KEY_EVENTS, updated.toString()).apply()
        }
    }

    fun drainAll(context: Context): JSONArray {
        synchronized(lock) {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val raw = prefs.getString(KEY_EVENTS, "[]") ?: "[]"
            prefs.edit().remove(KEY_EVENTS).apply()
            return runCatching { JSONArray(raw) }.getOrDefault(JSONArray())
        }
    }
}
